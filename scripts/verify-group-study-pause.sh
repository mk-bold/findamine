#!/usr/bin/env bash
# Verify the pause on groups for people in a running study (migrations 105, 107
# and 108 together) against a throwaway local Postgres holding every migration,
# then run the weekly XP SQL tests (106) on the same database.
# Never touches a shared database: it creates and deletes its own cluster.
#
# Needs Postgres 17+ binaries with PostGIS, and node_modules.
#   PG_BIN="/c/Program Files/PostgreSQL/18/bin" ./scripts/verify-group-study-pause.sh
set -euo pipefail
export LC_ALL=C
unset DATABASE_URL PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS
PG=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
PORT=${PG_PORT:-55610}
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR=$(mktemp -d)
cleanup() {
  "$PG/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true
  rm -rf "$DIR"
}
trap cleanup EXIT

"$PG/initdb" -D "$DIR/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
"$PG/pg_ctl" -D "$DIR/data" -o "-p $PORT -c listen_addresses=127.0.0.1 -c max_connections=120" \
  -l "$DIR/pg.log" -w start >/dev/null 2>&1 || { cat "$DIR/pg.log"; exit 1; }

sql() { "$PG/psql" -X -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -qtA "$@" | tr -d '\r'; }
# Like sql, but prints the error instead of stopping.
try() { "$PG/psql" -X -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -qtA "$@" 2>&1 | tr -d '\r' || true; }
fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1 (got '$2', want '$3')"; fail=1; fi; }
has() { if grep -q "$3" <<<"$2"; then echo "PASS $1"; else echo "FAIL $1 (got '$2', want '$3')"; fail=1; fi; }

# ── Supabase stand-ins, then every migration ───────────────────
sql >/dev/null 2>&1 <<'SQL'
create role anon nologin; create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth; create schema storage; create schema extensions;
grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;
-- Supabase grants every new object in public to the API roles.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable
  as $$ select string_to_array(name, '/') $$;
create extension "uuid-ossp";
create publication supabase_realtime;
SQL

# 015 is superseded by 018. 017, 021 and 023 fill in hunts that 018 seeds.
replay() { try --single-transaction -f "$ROOT/supabase/migrations/$1" | grep -E 'ERROR' | sed "s/^/$1: /" >>"$DIR/errors" || true; }
touch "$DIR/errors"
for f in "$ROOT"/supabase/migrations/*.sql; do
  name=$(basename "$f")
  case "$name" in
    015_*|017_*) ;;
    018_*) replay "$name"; replay "$(basename "$ROOT"/supabase/migrations/017_*.sql)" ;;
    *) replay "$name" ;;
  esac
done
for f in "$ROOT"/supabase/migrations/10[5-8]_*.sql; do replay "$(basename "$f")"; done
cat "$DIR/errors"
check "every migration replays, and 105 to 108 a second time" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0

# ── Fixtures ───────────────────────────────────────────────────
# user <label> <role> [date of birth] [status] -> id (auth_id = id)
user() {
  sql -c "with a as (insert into auth.users(email) values ('$1@example.test') returning id)
    insert into public.users(id, auth_id, email, display_name, role, date_of_birth, status)
    select id, id, '$1@example.test', '$1', '$2', nullif('${3:-}','')::date, '${4:-active}' from a returning id"
}
# Service-role call, as the API makes it.
svc() { try -c "set role service_role; $1"; }
# A signed-in client talking to the database directly.
as_user() { try -c "set request.jwt.claim.sub = '$1'; set role authenticated" -c "$2"; }

role_of() { sql -c "select role || ',' || status from public.group_members where group_id='$1' and user_id='$2' order by joined_at desc limit 1"; }
# The members of $G whom the API lets a viewer see, read as it reads them
# (src/lib/groups/audience.ts): nothing unless the viewer is an active member
# and not paused, and never anyone paused. What it then sends is tested in
# src/__tests__/integration/group-privacy.int.test.ts.
seen_by() { echo "from public.group_members m where m.group_id='$G' and m.status='active'
  and m.user_id not in (select user_id from public.users_in_running_study(array(select user_id from public.group_members where group_id='$G')))
  and exists (select 1 from public.group_members v where v.group_id='$G' and v.user_id='$1' and v.status='active')
  and not exists (select 1 from public.users_in_running_study(array['$1']::uuid[]))"; }
sees() { svc "select count(*) $(seen_by "$1")"; }
sees_him() { svc "select count(*) $(seen_by "$1") and m.user_id='$2'"; }
invite() { local c; c=$(sql -c "select replace(gen_random_uuid()::text, '-', '')"); svc "select code from public.create_group_invite('$1','$2','$c',7)"; }
preview() { svc "select * from public.preview_group_invite('$1',$2)"; }
join() { svc "select name from public.join_group_with_invite_agreed('$1','$2','v1')"; }
STUDY=$(sql -c "insert into public.treatment_studies(study_code, name, status) values ('pause-test', 'Pause test', 'active') returning id")
study() { sql -c "update public.treatment_studies set status='$1' where id='$STUDY'"; }
enroll() { sql -c "insert into public.study_enrollments(study_id, user_id) values ('$STUDY','$1')"; }
paused() { svc "select count(*) from public.users_in_running_study(array['$1']::uuid[])"; }

OWNER=$(user owner adult); MOD=$(user mod adult); MEM=$(user mem adult); OUT=$(user out adult); SUB=$(user sub adult)
G=$(svc "select id from public.create_group_agreed('$OWNER','Trail Crew','v1')")
C1=$(invite "$G" "$OWNER")
for u in "$MOD" "$MEM"; do join "$C1" "$u" >/dev/null; done
svc "select public.set_group_member_role('$G','$OWNER','$MOD','moderator')" >/dev/null
CM=$(invite "$G" "$MOD")
# Everything the pause must leave alone.
kept() { sql -c "select md5(string_agg(t, '|' order by t)) from (
  select m::text t from public.group_members m union all select g::text from public.groups g
  union all select i::text from public.group_invites i union all select a::text from public.group_sharing_agreements a) x"; }

# ── Who counts as being in a running study ─────────────────────
enroll "$SUB"
for s in draft active paused completed archived; do
  study "$s"
  case "$s" in active|paused) want=1 ;; *) want=0 ;; esac
  check "study $s" "$(paused "$SUB")" "$want"
done
study active
sql -c "update public.study_enrollments set withdrawn_at=now() where user_id='$SUB'"
check "withdrawn" "$(paused "$SUB")" 0
sql -c "update public.study_enrollments set withdrawn_at=null where user_id='$SUB'"
check "never enrolled" "$(paused "$OUT")" 0
check "many at once, each once" "$(svc "select count(*) from public.users_in_running_study(array['$SUB','$SUB','$OUT','$MEM']::uuid[])")" 1

# ── Someone in a study who is not in a group ───────────────────
has "cannot create" "$(svc "select public.create_group_agreed('$SUB','Nope','v1')")" group_paused_for_study
check "an invite tells them only that, for a real code and an unknown one" "$(preview "$C1" "'$SUB'"),$(preview "ffffffffffffffffffffffffffffffff" "'$SUB'")" "in_study|||,in_study|||"
has "cannot join by link" "$(join "$C1" "$SUB")" group_invite_in_study
has "cannot join otherwise" "$(svc "select public.join_group('$G','$SUB')")" group_paused_for_study
has "cannot be inserted directly" "$(svc "insert into public.group_members(group_id,user_id) values ('$G','$SUB')")" group_paused_for_study
sql -c "update public.users set role='teen' where id='$SUB'"
has "a teen hears only the adult rule" "$(svc "select public.create_group('$SUB','Nope')")" group_not_eligible
check "on an invite too" "$(preview "$C1" "'$SUB'")" "not_eligible|||"
sql -c "update public.users set role='adult' where id='$SUB'"

# ── A member is enrolled ───────────────────────────────────────
BEFORE=$(kept)
check "before: everyone is seen" "$(sees "$OWNER"),$(sees "$MEM")" 3,3
enroll "$MEM"
check "enrolling changes no group data" "$(kept)" "$BEFORE"
check "they read nothing" "$(sees "$MEM")" 0
check "nobody reads them, the owner included" "$(sees_him "$OWNER" "$MEM"),$(sees_him "$MOD" "$MEM"),$(sees "$OWNER")" 0,0,2
check "nor are they counted for a visitor" "$(preview "$C1" "'$OUT'")" "open|Trail Crew|2|$OWNER"
for f in "leave_group('$G','$MEM')" "set_group_board_visibility('$G','$MEM','hidden')" "agree_to_group_sharing('$G','$MEM','v1')"; do
  has "they cannot call ${f%%(*}" "$(svc "select public.$f")" group_paused_for_study
done
# The answer must be the one given for someone who is not in the group at all.
for call in "public.transfer_group_ownership('$G','$OWNER','%s')" "public.remove_group_member('$G','$OWNER','%s')" "public.set_group_member_role('$G','$OWNER','%s','moderator')"; do
  answer="$(svc "select ${call/\%s/$MEM}")"
  has "acting on them finds nobody: ${call%%(*}" "$answer" group_member_not_found
  # First line only: the API passes on the message, never the line number under it.
  check "exactly as for a stranger: ${call%%(*}" "$(head -1 <<<"$answer")" "$(svc "select ${call/\%s/$OUT}" | head -1)"
done
check "and changes nothing" "$(kept)" "$BEFORE"
has "a member cannot ask who is in a study" "$(as_user "$MOD" "select private.in_running_study('$MEM')")" "permission denied"
has "nor through the API's function" "$(as_user "$MOD" "select * from public.users_in_running_study(array['$MEM']::uuid[])")" "permission denied"
# Before 105 closed these tables, a missing row said that someone was blocked or in a study.
for t in groups group_members group_sharing_agreements group_board_settings; do
  for who in OWNER MOD MEM OUT; do
    has "nor $who by comparing with $t directly" "$(as_user "${!who}" "select * from public.$t")" "permission denied"
  done
done

# ── A moderator, then the owner ────────────────────────────────
enroll "$MOD"
check "a paused moderator's link stops working" "$(preview "$CM" "'$OUT'")" "cancelled|||"
has "and they cannot make another" "$(invite "$G" "$MOD")" group_paused_for_study
sql -c "update public.study_enrollments set withdrawn_at=now() where user_id='$MOD'"
check "after withdrawing it works again" "$(preview "$CM" "'$OUT'")" "open|Trail Crew|2|$MOD"
check "and they are seen again" "$(sees_him "$OWNER" "$MOD"),$(sees "$MOD")" 1,2
enroll "$OWNER"
check "a paused owner stays the owner; nobody takes over" "$(role_of "$G" "$OWNER"),$(role_of "$G" "$MOD"),$(kept)" "owner,active,moderator,active,$BEFORE"
has "but cannot act" "$(svc "select public.rename_group('$G','$OWNER','X')")" group_paused_for_study
check "their link stops working" "$(preview "$C1" "'$OUT'")" "cancelled|||"
check "the group goes on without them" "$(sees "$MOD"),$(join "$CM" "$OUT")" "1,Trail Crew"

# ── The study ends ─────────────────────────────────────────────
study completed
check "everyone is back, with the roles and agreements they had" "$(sees "$MEM"),$(sees "$OWNER"),$(role_of "$G" "$OWNER"),$(sql -c "select count(*) from public.group_sharing_agreements")" "4,4,owner,active,4"
check "the owner's link works again" "$(preview "$C1" "'$SUB'")" "open|Trail Crew|4|$OWNER"

# ── Enrolled while a join is under way ─────────────────────────
study active
LATE=$(user late adult)
sql -c "begin; set local role service_role; select public.join_group_with_invite_agreed('$CM','$LATE','v1'); reset role; select pg_sleep(3); commit;" >/dev/null &
sleep 1; enroll "$LATE"; wait $!
check "they end up a paused member that nobody sees" "$(role_of "$G" "$LATE"),$(sees_him "$MOD" "$LATE"),$(sees "$LATE")" "member,active,0,0"

# ── The account of an owner goes while others are paused ───────
H=$(user h-owner adult); G3=$(svc "select id from public.create_group('$H','Heirs')")
P=$(user h-paused adult); A=$(user h-active adult)
for u in "$P" "$A"; do svc "select public.join_group('$G3','$u')" >/dev/null; done
svc "select public.set_group_member_role('$G3','$H','$P','moderator')" >/dev/null
enroll "$P"
svc "select public.delete_user_account('$H')" >/dev/null
check "someone who can act inherits first" "$(role_of "$G3" "$A"),$(role_of "$G3" "$P")" "owner,active,moderator,active"
svc "select public.delete_user_account('$A')" >/dev/null
check "with only a paused member left, the group waits for them" "$(role_of "$G3" "$P"),$(sql -c "select status from public.groups where id='$G3'")" "owner,active,active"

# Five links of a paused maker do not use up the group's five.
L=$(user l-owner adult); LM=$(user l-mod adult); G4=$(svc "select id from public.create_group('$L','Links')")
svc "select public.join_group('$G4','$LM')" >/dev/null
svc "select public.set_group_member_role('$G4','$L','$LM','moderator')" >/dev/null
for i in 1 2 3 4 5; do invite "$G4" "$LM" >/dev/null; done
has "five links are the limit" "$(invite "$G4" "$L")" group_invite_limit
enroll "$LM"
check "a paused maker's links don't count" "$(sql -c "select length('$(invite "$G4" "$L")')")" 32

# ── Weekly XP, on the same schema ──────────────────────────────
cd "$ROOT"
if out=$(PATH="$PG:$PATH" WEEKLY_XP_TEST_DB_URL="postgres://postgres@127.0.0.1:$PORT/postgres" npx vitest run weekly-xp-sql 2>&1); then ok=0; else ok=1; fi
grep -E "Tests |FAIL" <<<"$out" || true
check "the weekly XP SQL tests pass and none is skipped" "$ok,$(grep -E "Tests " <<<"$out" | grep -c skipped || true)" 0,0

[ "$fail" = 0 ] && echo "ALL PASSED"
exit $fail
