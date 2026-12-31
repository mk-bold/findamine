#!/usr/bin/env bash
# Verify supabase/migrations/108_group_privacy.sql against a throwaway local
# Postgres: replays every migration before it, then checks who can change and
# read the board setting and the sharing agreements, leaving and rejoining,
# account deletion and the count of finished hunts.
# Never touches a shared database: it creates and deletes its own cluster.
#
# Needs Postgres 17+ binaries with PostGIS.
#   PG_BIN="/c/Program Files/PostgreSQL/18/bin" ./scripts/verify-group-privacy-migration.sh
set -euo pipefail
export LC_ALL=C
unset DATABASE_URL PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS
PG=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
PORT=${PG_PORT:-55608}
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
  [[ "$name" < "108_" ]] || continue
  case "$name" in
    015_*|017_*) ;;
    018_*) replay "$name"; replay "$(basename "$ROOT"/supabase/migrations/017_*.sql)" ;;
    *) replay "$name" ;;
  esac
done
cat "$DIR/errors"
check "migrations before 108 replay without errors" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0
M="$ROOT/supabase/migrations/108_group_privacy.sql"
check "108 applies twice" "$(try --single-transaction -f "$M" | grep -c ERROR || true)$(try --single-transaction -f "$M" | grep -c ERROR || true)" 00
# The rest of the schema on top, so that everything below holds with it too.
for f in "$ROOT"/supabase/migrations/*.sql; do
  if [[ "$(basename "$f")" > "$(basename "$M")" ]]; then replay "$(basename "$f")"; fi
done
check "later migrations replay without errors" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0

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

setting_of() { sql -c "select board_visibility from public.group_board_settings where group_id='$1' and user_id='$2'"; }
set_to() { svc "select public.set_group_board_visibility('$1','$2','$3')"; }

OWNER=$(user owner adult 1990-01-01); MEM=$(user mem adult); PAL=$(user pal parent); OUT=$(user out adult)
G=$(svc "select id from public.create_group('$OWNER','Trail Crew')")
G2=$(svc "select id from public.create_group('$MEM','Second Crew')")
for u in "$MEM" "$PAL"; do svc "select public.join_group('$G','$u')" >/dev/null; done

# ── Changing your own setting ──────────────────────────────────
check "nothing is stored until someone changes it" "$(sql -c "select count(*) from public.group_board_settings")" 0
check "a member hides" "$(set_to "$G" "$MEM" hidden),$(setting_of "$G" "$MEM")" hidden,hidden
check "only that person, in that group" "$(sql -c "select count(*) from public.group_board_settings")" 1
check "and shows again" "$(set_to "$G" "$MEM" shown),$(setting_of "$G" "$MEM")" shown,shown
check "the owner can hide too" "$(set_to "$G" "$OWNER" hidden)" hidden
has "an outsider sees no group" "$(set_to "$G" "$OUT" hidden)" group_not_found
has "an unknown group" "$(svc "select public.set_group_board_visibility(gen_random_uuid(),'$MEM','hidden')")" group_not_found
has "no other value is stored" "$(set_to "$G" "$MEM" nobody)" group_board_settings_visibility_check
has "nor an empty one" "$(svc "select public.set_group_board_visibility('$G','$MEM',null)")" "null value"
sql -c "update public.users set status='suspended' where id='$PAL'"
has "a suspended member cannot change it" "$(set_to "$G" "$PAL" hidden)" group_not_eligible
sql -c "update public.users set status='active' where id='$PAL'"

# ── Nobody else can find out ───────────────────────────────────
set_to "$G" "$MEM" hidden >/dev/null
for who in OWNER PAL MEM; do
  has "$who cannot read settings directly" "$(as_user "${!who}" "select * from public.group_board_settings")" "permission denied"
done
has "nor change them directly" "$(as_user "$MEM" "update public.group_board_settings set board_visibility='shown'")" "permission denied"
has "anon cannot read settings" "$(try -c "set role anon; select * from public.group_board_settings")" "permission denied"
check "row-level security is on, with no policy" "$(sql -c "select relrowsecurity, (select count(*) from pg_policies where tablename='group_board_settings') from pg_class where oid='public.group_board_settings'::regclass")" "t|0"
check "no client role can call the new functions" "$(sql -c "
  select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace, (values ('anon'),('authenticated')) r(role)
  where n.nspname='public' and p.proname in ('set_group_board_visibility','get_finished_hunt_counts','agree_to_group_sharing','create_group_agreed','join_group_with_invite_agreed')
    and has_function_privilege(r.role, p.oid, 'execute')")" 0
check "both exist" "$(sql -c "select count(*) from pg_proc where proname in ('set_group_board_visibility','get_finished_hunt_counts','agree_to_group_sharing','create_group_agreed','join_group_with_invite_agreed')")" 5
check "a hidden member is an ordinary row to the others" "$(svc "select count(*) || ',' || count(distinct to_jsonb(m) - array['id','user_id','role','joined_at','created_at','updated_at']) from public.group_members m where group_id='$G' and status='active'")" 3,1

# ── Leaving, removal, archiving, deletion ──────────────────────
svc "select public.leave_group('$G','$MEM')" >/dev/null
has "someone who left cannot change it" "$(set_to "$G" "$MEM" shown)" group_not_found
svc "select public.join_group('$G','$MEM')" >/dev/null
check "still hidden after leaving and rejoining" "$(setting_of "$G" "$MEM")" hidden
svc "select public.remove_group_member('$G','$OWNER','$MEM')" >/dev/null
has "someone removed cannot change it" "$(set_to "$G" "$MEM" shown)" group_not_found
svc "select public.join_group('$G','$MEM', clock_timestamp())" >/dev/null
check "still hidden after being removed and invited again" "$(setting_of "$G" "$MEM")" hidden
svc "select public.archive_group('$G','$OWNER')" >/dev/null
check "it can be changed in an archived group" "$(set_to "$G" "$PAL" hidden)" hidden
set_to "$G2" "$MEM" hidden >/dev/null
svc "select public.delete_user_account('$MEM')" >/dev/null
check "deleting the account deletes its settings everywhere" "$(sql -c "select count(*) from public.group_board_settings where user_id='$MEM'")" 0
check "and nobody else's" "$(sql -c "select count(*) from public.group_board_settings")" 2
sql -c "begin; set constraints all deferred; delete from public.groups where id='$G'; commit"
check "deleting a group deletes its settings" "$(sql -c "select count(*) from public.group_board_settings where group_id='$G'")" 0

# ── Finished hunts ─────────────────────────────────────────────
sql <<SQL
with h as (insert into public.hunts(title, created_by) select 'Hunt ' || i, '$OWNER' from generate_series(1,2) i returning id),
n as (select id, row_number() over () as n from h)
insert into public.play_sessions(user_id, hunt_id, status)
  select u, id, s from n, (values
    ('$PAL'::uuid, 1, 'completed'), ('$PAL', 1, 'completed'), ('$PAL', 2, 'completed'),
    ('$OUT', 1, 'completed'), ('$OUT', 2, 'abandoned'), ('$OWNER', 1, 'active')) v(u, k, s) where k = n.n;
SQL
counts() { svc "select string_agg(finished_hunts::text, ',' order by finished_hunts desc) from public.get_finished_hunt_counts($1)"; }
check "each hunt once, finished only, and only the people asked for" "$(counts "array['$PAL','$OWNER']::uuid[]")" 2
check "several people in one call" "$(counts "array['$PAL','$OUT','$OWNER']::uuid[]")" 2,1
check "nobody asked for, nobody returned" "$(counts "array[]::uuid[]")" ""

# ── Sharing agreements ─────────────────────────────────────────
# agreed <group> <user> -> "stay status:version" for every agreement, oldest stay first
agreed() { sql -c "select string_agg(m.status || ':' || a.version, ',' order by m.joined_at, a.version) from public.group_members m
  join public.group_sharing_agreements a on a.member_id = m.id where m.group_id='$1' and m.user_id='$2'"; }
agree() { svc "select public.agree_to_group_sharing('$1','$2','$3')"; }

AMY=$(user amy adult); BEN=$(user ben adult)
A1=$(svc "select id from public.create_group_agreed('$AMY','Agreed Crew','v1')")
check "creating records the owner's agreement" "$(agreed "$A1" "$AMY")" active:v1
check "with the time" "$(sql -c "select bool_and(agreed_at > now() - interval '1 minute') from public.group_sharing_agreements")" t
has "creating without a version fails" "$(svc "select public.create_group_agreed('$AMY','No Version',null)")" "null value"
check "and leaves no group behind" "$(sql -c "select count(*) from public.groups where name='No Version'")" 0
has "a teen cannot create this way either" "$(svc "select public.create_group_agreed('$(user tim teen)','Nope','v1')")" group_not_eligible

svc "select public.join_group('$A1','$BEN')" >/dev/null
check "joining by itself records nothing" "$(agreed "$A1" "$BEN")" ""
check "a member agrees" "$(agree "$A1" "$BEN" v1),$(agreed "$A1" "$BEN")" v1,active:v1
FIRST=$(sql -c "select max(agreed_at) from public.group_sharing_agreements")
agree "$A1" "$BEN" v1 >/dev/null
check "agreeing twice keeps the first record" "$(sql -c "select count(*) || ',' || (max(agreed_at) = '$FIRST') from public.group_sharing_agreements a join public.group_members m on m.id = a.member_id where m.user_id='$BEN'")" 1,true
has "an outsider cannot agree" "$(agree "$A1" "$OUT" v1)" group_not_found
has "a direct client cannot read agreements" "$(as_user "$BEN" "select * from public.group_sharing_agreements")" "permission denied"
has "nor write them" "$(as_user "$BEN" "insert into public.group_sharing_agreements(member_id, version) select id, 'v2' from public.group_members")" "permission denied"
has "nor can anon read them" "$(try -c "set role anon; select * from public.group_sharing_agreements")" "permission denied"
check "row-level security is on there too, with no policy" "$(sql -c "select relrowsecurity, (select count(*) from pg_policies where tablename='group_sharing_agreements') from pg_class where oid='public.group_sharing_agreements'::regclass")" "t|0"

svc "select public.leave_group('$A1','$BEN')" >/dev/null
has "someone who left cannot agree" "$(agree "$A1" "$BEN" v2)" group_not_found
svc "select public.join_group('$A1','$BEN')" >/dev/null
check "an old agreement stays with the old stay" "$(agreed "$A1" "$BEN")" left:v1
agree "$A1" "$BEN" v1 >/dev/null; agree "$A1" "$BEN" v2 >/dev/null
check "a new stay has its own, and versions add up" "$(agreed "$A1" "$BEN")" left:v1,active:v1,active:v2
svc "select public.delete_user_account('$BEN')" >/dev/null
check "deleting the account deletes its agreements" "$(sql -c "select count(*) from public.group_sharing_agreements")" 1

# 105 can run again after 108: no second overload, so calls stay unambiguous.
check "105 applies again after 108" "$(try --single-transaction -f "$ROOT/supabase/migrations/105_groups.sql" | grep -c ERROR || true)" 0
check "one version of each function" "$(sql -c "select count(*) from (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname like '%group%' and p.pronargs > 0 and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')
  group by p.proname having count(*) > 1) d")" 0

# ── Joining by link (107) ──────────────────────────────────────
CODE=0123456789abcdef0123456789abcdef
svc "select public.create_group_invite('$A1','$AMY','$CODE',7)" >/dev/null
has "joining by link without a version fails" "$(svc "select public.join_group_with_invite_agreed('$CODE','$OUT',null)")" "null value"
check "and leaves no membership or use" "$(sql -c "select (select count(*) from public.group_members where group_id='$A1' and user_id='$OUT') + (select count(*) from public.group_invite_uses)")" 0
check "joining by link records the agreement" "$(svc "select name from public.join_group_with_invite_agreed('$CODE','$OUT','v1')"),$(agreed "$A1" "$OUT")" "Agreed Crew,active:v1"
has "a bad link is still refused" "$(svc "select public.join_group_with_invite_agreed('ffffffffffffffffffffffffffffffff','$PAL','v1')")" group_invite_not_found

[ "$fail" = 0 ] && echo "ALL PASSED"
exit $fail
