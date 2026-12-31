#!/usr/bin/env bash
# Verify supabase/migrations/107_group_invites.sql against a throwaway local
# Postgres: replays every earlier migration, then checks who may make and cancel
# links, what a preview gives away, every refusal, the limits under concurrent
# requests, what happens when a link's maker goes, and client access.
# Never touches a shared database: it creates and deletes its own cluster.
#
# Needs Postgres 17+ binaries with PostGIS.
#   PG_BIN="/c/Program Files/PostgreSQL/18/bin" ./scripts/verify-group-invites-migration.sh
set -euo pipefail
export LC_ALL=C
unset DATABASE_URL PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS
PG=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
PORT=${PG_PORT:-55507}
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
for f in "$ROOT"/supabase/migrations/*.sql; do
  name=$(basename "$f")
  [[ "$name" < "107_" ]] || continue
  case "$name" in
    015_*|017_*) ;;
    018_*) replay "$name"; replay "$(basename "$ROOT"/supabase/migrations/017_*.sql)" ;;
    *) replay "$name" ;;
  esac
done
cat "$DIR/errors" 2>/dev/null || true
check "migrations before 107 replay without errors" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0
M="$ROOT/supabase/migrations/107_group_invites.sql"
check "107 applies twice" "$(try --single-transaction -f "$M" | grep -c ERROR || true)$(try --single-transaction -f "$M" | grep -c ERROR || true)" 00
# The rest of the schema on top, so that everything below holds with it too.
for f in "$ROOT"/supabase/migrations/*.sql; do
  if [[ "$(basename "$f")" > "$(basename "$M")" ]]; then replay "$(basename "$f")"; fi
done
check "later migrations replay without errors" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0

# ── Fixtures ───────────────────────────────────────────────────
# user <label> <role> -> id (auth_id = id)
user() {
  sql -c "with a as (insert into auth.users(email) values ('$1@example.test') returning id)
    insert into public.users(id, auth_id, email, display_name, role)
    select id, id, '$1@example.test', '$1', '$2' from a returning id"
}
# Service-role call, as the API makes it.
svc() { try -c "set role service_role; $1"; }
as_user() { try -c "set request.jwt.claim.sub = '$1'; set role authenticated" -c "$2"; }
code() { sql -c "select replace(gen_random_uuid()::text, '-', '')"; }
# invite <group> <actor> [days] -> code
invite() { local c; c=$(code); svc "select code from public.create_group_invite('$1','$2','$c',${3:-7})"; }
join() { svc "select name from public.join_group_with_invite('$1','$2')"; }
preview() { svc "select * from public.preview_group_invite('$1',$2)"; }
state() { svc "select state from public.preview_group_invite('$1','$2')"; }
cancelled() { sql -c "select (cancelled_at is not null) || ',' || coalesce(cancelled_by::text,'') from public.group_invites where code='$1'"; }

OWNER=$(user owner adult); MOD=$(user mod adult); MEM=$(user mem adult); OUT=$(user out adult)
A=$(user a adult); B=$(user b adult); CHILD=$(user kid child); TEEN=$(user teen teen)
G=$(svc "select id from public.create_group('$OWNER','Trail Crew')")

# ── Making links ───────────────────────────────────────────────
C1=$(invite "$G" "$OWNER")
check "owner makes a link that lasts 7 days" "$(sql -c "select expires_at - created_at from public.group_invites where code='$C1'")" "7 days"
check "joining by link" "$(join "$C1" "$MEM"),$(join "$C1" "$MOD")" "Trail Crew,Trail Crew"
check "the use records which link, who made it and when" "$(sql -c "
  select i.code='$C1' and i.created_by='$OWNER' and i.created_at < m.joined_at
  from public.group_invite_uses u join public.group_members m on m.id=u.member_id join public.group_invites i on i.id=u.invite_id
  where m.user_id='$MEM'")" t
check "joining makes no crew link or referral" "$(sql -c "select (select count(*) from public.minion_links) + (select count(*) from public.referral_codes)")" 0
svc "select public.set_group_member_role('$G','$OWNER','$MOD','moderator')" >/dev/null
C2=$(invite "$G" "$MOD" 30)
check "moderator makes a link" "${#C2}" 32
has "member cannot make a link" "$(invite "$G" "$MEM")" group_not_allowed
has "outsider sees no group" "$(invite "$G" "$OUT")" group_not_found
has "child cannot make a link" "$(invite "$G" "$CHILD")" group_not_eligible
has "odd lifetimes are refused" "$(invite "$G" "$OWNER" 365)" group_invite_bad_lifetime
has "a guessable code is refused" "$(svc "select public.create_group_invite('$G','$OWNER','ABC123',7)")" group_invites_code_format

# ── What a preview gives away ──────────────────────────────────
check "signed out: the name only" "$(preview "$C1" null)" "open|Trail Crew||"
check "signed in: name, count and maker" "$(preview "$C1" "'$OUT'")" "open|Trail Crew|3|$OWNER"
check "a member: their own group" "$(preview "$C1" "'$MEM'")" "already_member|Trail Crew|3|"
check "an unknown code: nothing" "$(preview "$(code)" "'$OUT'")" "not_found|||"
for who in CHILD TEEN; do
  check "$who: nothing, for a real code and an unknown one" "$(preview "$C1" "'${!who}'"),$(preview "$(code)" "'${!who}'")" "not_eligible|||,not_eligible|||"
  has "$who cannot join" "$(join "$C1" "${!who}")" group_invite_not_eligible
done
check "previewing joins nobody" "$(sql -c "select count(*) from public.group_members where group_id='$G'")" 3

# ── Links that no longer work ──────────────────────────────────
has "an unknown code cannot join" "$(join "$(code)" "$OUT")" group_invite_not_found
has "already a member" "$(join "$C1" "$MEM")" group_invite_already_member
sql -c "update public.group_invites set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where code='$C2'"
check "expired: no details" "$(preview "$C2" "'$OUT'")" "expired|||"
has "expired cannot join" "$(join "$C2" "$OUT")" group_invite_expired
C3=$(invite "$G" "$OWNER"); I3=$(sql -c "select id from public.group_invites where code='$C3'")
has "member cannot cancel" "$(svc "select public.cancel_group_invite('$G','$MEM','$I3')")" group_not_allowed
G9=$(svc "select id from public.create_group('$OUT','Elsewhere')")
has "another group's owner cannot cancel it" "$(svc "select public.cancel_group_invite('$G9','$OUT','$I3')")" group_invite_not_found
svc "select public.cancel_group_invite('$G','$MOD','$I3')" >/dev/null
svc "select public.cancel_group_invite('$G','$OWNER','$I3')" >/dev/null
check "moderator cancels the owner's link; the first record stays" "$(cancelled "$C3")" "true,$MOD"
check "cancelled: no details" "$(preview "$C3" "'$OUT'")" "cancelled|||"
has "cancelled cannot join" "$(join "$C3" "$OUT")" group_invite_cancelled

# ── Removal ────────────────────────────────────────────────────
svc "select public.remove_group_member('$G','$OWNER','$MEM')" >/dev/null
check "removed: no details on the old link" "$(preview "$C1" "'$MEM'")" "removed|||"
has "removed person cannot rejoin with the old link" "$(join "$C1" "$MEM")" group_invite_removed
C4=$(invite "$G" "$OWNER")
check "a link made after the removal lets them back" "$(join "$C4" "$MEM")" "Trail Crew"
check "each stay keeps its own link" "$(sql -c "select string_agg((i.code='$C1')::text || (i.code='$C4')::text, ',' order by m.joined_at)
  from public.group_invite_uses u join public.group_members m on m.id=u.member_id join public.group_invites i on i.id=u.invite_id where m.user_id='$MEM'")" "truefalse,falsetrue"

# ── When the maker goes ────────────────────────────────────────
CM=$(invite "$G" "$MOD")
sql -c "update public.users set status='suspended' where id='$MOD'"
check "maker suspended: refused for now" "$(state "$CM" "$OUT"),$(cancelled "$CM")" "cancelled,false,"
sql -c "update public.users set status='active' where id='$MOD'"
check "maker back: works again" "$(state "$CM" "$OUT")" open
svc "select public.set_group_member_role('$G','$OWNER','$MOD','member')" >/dev/null
check "maker demoted: cancelled" "$(cancelled "$CM")" "true,"
svc "select public.set_group_member_role('$G','$OWNER','$MOD','moderator')" >/dev/null
check "maker promoted again: stays cancelled" "$(state "$CM" "$OUT")" cancelled
CM=$(invite "$G" "$MOD"); svc "select public.leave_group('$G','$MOD')" >/dev/null
check "maker left: cancelled" "$(cancelled "$CM")" "true,"
join "$C4" "$MOD" >/dev/null; svc "select public.set_group_member_role('$G','$OWNER','$MOD','moderator')" >/dev/null
CM=$(invite "$G" "$MOD"); svc "select public.remove_group_member('$G','$OWNER','$MOD')" >/dev/null
check "maker removed: cancelled" "$(cancelled "$CM")" "true,"
svc "select public.transfer_group_ownership('$G','$OWNER','$MEM')" >/dev/null
check "ownership handed over: the old owner's links stay" "$(state "$C4" "$OUT")" open
join "$C4" "$A" >/dev/null
svc "select public.delete_user_account('$OWNER')" >/dev/null
check "maker deleted: cancelled, and no trace of them" "$(cancelled "$C4"),$(sql -c "select count(*) from public.group_invites where created_by='$OWNER' or cancelled_by='$OWNER'")" "true,,0"
check "the people they invited keep a use without a maker" "$(sql -c "select i.code='$C4' and i.created_by is null
  from public.group_invite_uses u join public.group_members m on m.id=u.member_id join public.group_invites i on i.id=u.invite_id where m.user_id='$A'")" t
svc "select public.delete_user_account('$A')" >/dev/null
check "a deleted member's use goes too" "$(sql -c "select count(*) from public.group_invite_uses where member_id not in (select id from public.group_members)"),$(sql -c "select count(*) from public.group_members where user_id='$A'")" 0,0

# ── Archived ───────────────────────────────────────────────────
CA=$(invite "$G" "$MEM"); svc "select public.archive_group('$G','$MEM')" >/dev/null
check "archived: no details" "$(preview "$CA" "'$OUT'")" "archived|||"
has "archived cannot be joined" "$(join "$CA" "$OUT")" group_invite_archived
has "no new links for an archived group" "$(invite "$G" "$MEM")" group_archived

# ── Clients ────────────────────────────────────────────────────
for t in group_invites group_invite_uses; do
  for who in anon authenticated; do
    has "$who cannot read $t" "$(try -c "set role $who; select * from public.$t")" "permission denied"
  done
  has "a member cannot write $t" "$(as_user "$MEM" "delete from public.$t")" "permission denied"
done
FNS="'create_group_invite','cancel_group_invite','join_group_with_invite','preview_group_invite'"
check "no client role can execute the invite functions" "$(sql -c "
  select count(*) || ',' || count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
  from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ($FNS)")" 4,0

# ── Requests at the same time ──────────────────────────────────
# Holds the group's lock until every request is waiting on it, then lets go.
# race <group> <results prefix> <statement>...
race() {
  local group=$1 out=$2 pids=() i=0 s n; shift 2; n=$#
  sql -c "begin; select 1 from public.groups where id='$group' for update; select pg_sleep(6); commit;" >/dev/null &
  local holder=$!
  sleep 1
  for s in "$@"; do i=$((i+1)); svc "$s" >"$DIR/$out-$i" & pids+=($!); done
  sleep 3
  check "$out: all $n were waiting together" "$(sql -c "select count(*) from pg_stat_activity where wait_event_type='Lock' and query like 'set role service_role%'")" "$n"
  wait "$holder" "${pids[@]}"
}
R=$(svc "select id from public.create_group('$B','Race')"); CR=$(invite "$R" "$B")
sql >/dev/null <<SQL2
with a as (insert into auth.users(email) select 'fill-' || i || '@example.test' from generate_series(1,48) i returning id, email)
insert into public.users(id, auth_id, email, role) select id, id, email, 'adult' from a;
insert into public.group_members(group_id, user_id) select '$R', id from public.users where email like 'fill-%';
SQL2
check "49 members before the race" "$(sql -c "select count(*) from public.group_members where group_id='$R' and status='active'")" 49
joins=(); for i in 1 2 3 4 5 6 7 8 9 10 11 12; do joins+=("select name from public.join_group_with_invite('$CR','$(user "racer$i" adult)')"); done
race "$R" last-place "${joins[@]}"
check "one link, one place left: exactly one got in" "$(cat "$DIR"/last-place-* | grep -c '^Race$')" 1
check "the rest were told it is full" "$(cat "$DIR"/last-place-* | grep -c 'ERROR: *group_invite_full')" 11
check "50 members and one use afterwards" "$(sql -c "select (select count(*) from public.group_members where group_id='$R' and status='active') || ',' || (select count(*) from public.group_invite_uses u join public.group_invites i on i.id=u.invite_id where i.code='$CR')")" 50,1
check "full: signed-in visitors see the group, signed-out ones do not" "$(preview "$CR" "'$OUT'"),$(preview "$CR" null)" "full|Race|50|$B,full|||"

L=$(svc "select id from public.create_group('$B','Limit')")
makes=(); for i in 1 2 3 4 5 6 7 8; do makes+=("select code from public.create_group_invite('$L','$B','$(code)',1)"); done
race "$L" five-links "${makes[@]}"
check "eight links at once: five are made" "$(sql -c "select count(*) from public.group_invites where group_id='$L'"),$(cat "$DIR"/five-links-* | grep -c 'ERROR: *group_invite_limit')" 5,3
svc "select public.cancel_group_invite('$L','$B',(select id from public.group_invites where group_id='$L' limit 1))" >/dev/null
check "cancelling one makes room" "$(sql -c "select length('$(invite "$L" "$B")')")" 32

T=$(svc "select id from public.create_group('$B','Twice')"); CT=$(invite "$T" "$B")
race "$T" twice "select name from public.join_group_with_invite('$CT','$OUT')" "select name from public.join_group_with_invite('$CT','$OUT')"
check "a double tap joins once" "$(cat "$DIR"/twice-* | grep -c '^Twice$'),$(cat "$DIR"/twice-* | grep -c group_invite_already_member)" 1,1

# A cancel that commits while a join waits wins.
IT=$(sql -c "select id from public.group_invites where code='$CT'")
sql -c "begin; select public.cancel_group_invite('$T','$B','$IT'); select pg_sleep(2); commit;" >/dev/null &
sleep 0.7; has "cancelled while a join waited: refused" "$(join "$CT" "$MEM")" group_invite_cancelled; wait $!

[ "$fail" = 0 ] && echo "ALL PASSED"
exit $fail
