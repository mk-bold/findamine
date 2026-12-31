#!/usr/bin/env bash
# Verify supabase/migrations/105_groups.sql against a throwaway local Postgres:
# replays every migration, then checks roles, the 50-member limit under
# concurrent joins, age rules, RLS and account deletion.
# Never touches a shared database: it creates and deletes its own cluster.
#
# Needs Postgres 17+ binaries with PostGIS.
#   PG_BIN="/c/Program Files/PostgreSQL/18/bin" ./scripts/verify-groups-migration.sh
set -euo pipefail
export LC_ALL=C
unset DATABASE_URL PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS
PG=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
PORT=${PG_PORT:-55503}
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
  [[ "$name" < "105_" ]] || continue # later ones build on 105
  case "$name" in
    015_*|017_*) ;;
    018_*) replay "$name"; replay "$(basename "$ROOT"/supabase/migrations/017_*.sql)" ;;
    *) replay "$name" ;;
  esac
done
cat "$DIR/errors" 2>/dev/null || true
check "migrations before 105 replay without errors" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0
M="$ROOT/supabase/migrations/105_groups.sql"
check "105 applies twice" "$(try --single-transaction -f "$M" | grep -c ERROR || true)$(try --single-transaction -f "$M" | grep -c ERROR || true)" 00
# The rest of the schema on top, so that everything below holds with it too.
for f in "$ROOT"/supabase/migrations/*.sql; do
  if [[ "$(basename "$f")" > "$(basename "$M")" ]]; then replay "$(basename "$f")"; fi
done
check "later migrations replay without errors" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0

check "no duplicate indexes on the new tables" "$(sql -c "
  select count(*) - count(distinct (indrelid, indkey::text, indclass::text, coalesce(pg_get_expr(indpred, indrelid), ''), coalesce(pg_get_expr(indexprs, indrelid), '')))
  from pg_index where indrelid in ('public.groups'::regclass, 'public.group_members'::regclass)")" 0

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
status_of() { sql -c "select status from public.group_members where group_id='$1' and user_id='$2' order by joined_at desc limit 1"; }
role_of() { sql -c "select role from public.group_members where group_id='$1' and user_id='$2' and status='active'"; }

OWNER=$(user owner adult 1990-01-01); MOD=$(user mod parent); MOD2=$(user mod2 teacher)
MEM=$(user mem hunt_creator); OUT=$(user out adult); ADMIN=$(user boss admin); RES=$(user res researcher)
CHILD=$(user kid child); TEEN=$(user teen teen); YOUNG=$(user young adult "$(date +%Y)-01-01")
BAND=$(user band adult); SUSP=$(user susp adult '' suspended)
sql -c "insert into public.user_profiles(user_id, age_band) values ('$BAND','teen')"

# ── Creating and age rules ─────────────────────────────────────
G=$(svc "select id from public.create_group('$OWNER','Trail Crew')")
check "creator is the owner" "$(role_of "$G" "$OWNER")" owner
for r in "$MOD" "$MOD2" "$MEM" "$ADMIN" "$RES"; do
  has "allowlisted role can create" "$(svc "select status from public.create_group('$r','Other')")" active
done
for who in CHILD TEEN YOUNG BAND SUSP; do
  has "$who cannot create" "$(svc "select public.create_group('${!who}','Nope')")" group_not_eligible
  has "$who cannot join" "$(svc "select public.join_group('$G','${!who}')")" group_not_eligible
  has "$who cannot be inserted directly" "$(svc "insert into public.group_members(group_id,user_id) values ('$G','${!who}')")" group_not_eligible
done

# ── Joining and roles ──────────────────────────────────────────
for u in "$MOD" "$MOD2" "$MEM"; do svc "select public.join_group('$G','$u')" >/dev/null; done
check "a joiner starts as member" "$(role_of "$G" "$MEM")" member
has "joining twice is refused" "$(svc "select public.join_group('$G','$MEM')")" group_already_member
has "unknown group" "$(svc "select public.join_group(gen_random_uuid(),'$MEM')")" group_not_found
svc "select public.set_group_member_role('$G','$OWNER','$MOD','moderator')" >/dev/null
svc "select public.set_group_member_role('$G','$OWNER','$MOD2','moderator')" >/dev/null
check "owner makes a moderator" "$(role_of "$G" "$MOD")" moderator
has "moderator cannot change roles" "$(svc "select public.set_group_member_role('$G','$MOD','$MEM','moderator')")" group_not_allowed
has "owner role cannot be handed out" "$(svc "select public.set_group_member_role('$G','$OWNER','$MEM','owner')")" group_invalid_role
has "owner cannot demote themselves" "$(svc "select public.set_group_member_role('$G','$OWNER','$OWNER','member')")" group_owner_must_transfer
has "moderator cannot remove the owner" "$(svc "select public.remove_group_member('$G','$MOD','$OWNER')")" group_not_allowed
has "moderator cannot remove a moderator" "$(svc "select public.remove_group_member('$G','$MOD','$MOD2')")" group_not_allowed
has "member cannot remove anyone" "$(svc "select public.remove_group_member('$G','$MEM','$MOD')")" group_not_allowed
has "outsider sees no group" "$(svc "select public.remove_group_member('$G','$OUT','$MEM')")" group_not_found
has "moderator cannot rename" "$(svc "select public.rename_group('$G','$MOD','X')")" group_not_allowed
check "owner renames" "$(svc "select name from public.rename_group('$G','$OWNER','Ridge Crew')")" "Ridge Crew"
has "owner cannot leave" "$(svc "select public.leave_group('$G','$OWNER')")" group_owner_must_transfer
has "second owner is impossible" "$(svc "update public.group_members set role='owner' where group_id='$G' and user_id='$MOD'")" idx_group_members_one_owner
has "no owner is impossible" "$(svc "update public.group_members set role='member' where group_id='$G' and user_id='$OWNER'")" group_needs_owner

# ── History, leaving, removal, rejoining ───────────────────────
svc "select public.leave_group('$G','$MEM')" >/dev/null
check "leaving is recorded as left" "$(status_of "$G" "$MEM")" left
svc "select public.join_group('$G','$MEM')" >/dev/null
check "someone who left can rejoin" "$(status_of "$G" "$MEM")" active
svc "select public.remove_group_member('$G','$MOD','$MEM')" >/dev/null
check "removal is recorded as removed" "$(status_of "$G" "$MEM")" removed
check "removal records who did it" "$(sql -c "select removed_by='$MOD' from public.group_members where group_id='$G' and user_id='$MEM' and status='removed'")" t
has "removed person cannot rejoin" "$(svc "select public.join_group('$G','$MEM')")" group_member_was_removed
has "removed person cannot use an old invite" "$(svc "select public.join_group('$G','$MEM', now() - interval '1 hour')")" group_member_was_removed
has "closed history cannot be reopened" "$(svc "update public.group_members set status='active', left_at=null, removed_by=null where group_id='$G' and user_id='$MEM' and status='removed'")" group_history_is_closed
has "a newer invite lets them back" "$(svc "select status from public.join_group('$G','$MEM', clock_timestamp())")" active
check "every stay is kept" "$(sql -c "select string_agg(status, ',' order by joined_at) from public.group_members where group_id='$G' and user_id='$MEM'")" left,removed,active

# ── Transfer ───────────────────────────────────────────────────
has "only the owner transfers" "$(svc "select public.transfer_group_ownership('$G','$MOD','$MEM')")" group_not_allowed
has "transfer needs a member" "$(svc "select public.transfer_group_ownership('$G','$OWNER','$OUT')")" group_member_not_found
svc "select public.transfer_group_ownership('$G','$OWNER','$MOD')" >/dev/null
check "transfer swaps the roles" "$(role_of "$G" "$MOD"),$(role_of "$G" "$OWNER")" owner,moderator
svc "select public.transfer_group_ownership('$G','$MOD','$OWNER')" >/dev/null

# ── RLS, as a signed-in client ─────────────────────────────────
check "member reads the group" "$(as_user "$MEM" "select name from public.groups where id='$G'")" "Ridge Crew"
check "member reads current members only" "$(as_user "$MEM" "select count(*) || ',' || count(*) filter (where status<>'active') from public.group_members where group_id='$G'")" 4,0
for who in OUT ADMIN RES CHILD TEEN; do
  check "$who reads no group" "$(as_user "${!who}" "select count(*) from public.groups where id='$G'")" 0
  check "$who reads no members" "$(as_user "${!who}" "select count(*) from public.group_members where group_id='$G'")" 0
done
has "anon cannot read groups" "$(try -c "set role anon; select * from public.groups")" "permission denied"
has "anon cannot read members" "$(try -c "set role anon; select * from public.group_members")" "permission denied"
has "client cannot insert a membership" "$(as_user "$OUT" "insert into public.group_members(group_id,user_id) values ('$G','$OUT')")" "permission denied"
has "client cannot change a role" "$(as_user "$MEM" "update public.group_members set role='owner'")" "permission denied"
has "client cannot delete history" "$(as_user "$MEM" "delete from public.group_members")" "permission denied"
has "client cannot rename" "$(as_user "$OWNER" "update public.groups set name='x'")" "permission denied"
has "client cannot create" "$(as_user "$OUT" "insert into public.groups(name) values ('x')")" "permission denied"
check "no client role can execute any write function" "$(sql -c "
  select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace, (values ('anon'),('authenticated')) r(role)
  where n.nspname='public' and has_function_privilege(r.role, p.oid, 'execute')
    and p.proname in ('create_group','join_group','rename_group','archive_group','set_group_member_role','remove_group_member','leave_group','transfer_group_ownership')")" 0
check "those functions all exist" "$(sql -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('create_group','join_group','rename_group','archive_group','set_group_member_role','remove_group_member','leave_group','transfer_group_ownership')")" 8
sql -c "insert into public.user_blocks(blocker_id, blocked_id) values ('$MOD2','$MEM')"
check "a blocked member is hidden both ways" "$(as_user "$MEM" "select count(*) from public.group_members where user_id='$MOD2'"),$(as_user "$MOD2" "select count(*) from public.group_members where user_id='$MEM'")" 0,0
svc "select public.leave_group('$G','$MEM')" >/dev/null
check "former member reads nothing" "$(as_user "$MEM" "select (select count(*) from public.groups where id='$G') + (select count(*) from public.group_members where group_id='$G')")" 0
# Membership that predates a change of standing: access stops at once.
sql -c "insert into public.user_profiles(user_id, age_band) values ('$MOD2','teen')"
check "member with an under-18 band reads nothing" "$(as_user "$MOD2" "select count(*) from public.groups where id='$G'")" 0
sql -c "delete from public.user_profiles where user_id='$MOD2'; update public.users set status='suspended' where id='$MOD2'"
check "suspended member reads nothing" "$(as_user "$MOD2" "select count(*) from public.groups where id='$G'")" 0
sql -c "update public.users set status='active' where id='$MOD2'"

# ── The limit, with people joining at the same time ────────────
# Fills a group to 49, holds its lock so every join is waiting at once, then
# lets go. Exactly one may get in. $1 = statement that joins user \$u.
race() {
  local owner group pids=() u
  owner=$(user "race-owner-$1" adult)
  group=$(svc "select id from public.create_group('$owner','Race')")
  sql >/dev/null <<SQL
with a as (insert into auth.users(email) select 'fill-$1-' || i || '@example.test' from generate_series(1,48) i returning id, email),
u as (insert into public.users(id, auth_id, email, role) select id, id, email, 'adult' from a returning id)
select count(*) from u;
insert into public.group_members(group_id, user_id) select '$group', id from public.users where email like 'fill-$1-%';
SQL
  check "$1: 49 before the race" "$(sql -c "select count(*) from public.group_members where group_id='$group' and status='active'")" 49
  local racers=(); for i in 1 2 3 4 5 6 7 8 9 10 11 12; do racers+=("$(user "racer-$1-$i" adult)"); done
  sql -c "begin; select 1 from public.groups where id='$group' for update; select pg_sleep(8); commit;" >/dev/null &
  local holder=$!
  sleep 1
  for u in "${racers[@]}"; do
    if [ "$1" = function ]; then svc "select status from public.join_group('$group','$u')" >"$DIR/race-$1-$u" &
    else svc "insert into public.group_members(group_id,user_id) values ('$group','$u') returning status" >"$DIR/race-$1-$u" & fi
    pids+=($!)
  done
  sleep 4
  check "$1: all 12 joins were waiting together" "$(sql -c "select count(*) from pg_stat_activity where wait_event_type='Lock' and query like '%$group%'")" 12
  wait "$holder" "${pids[@]}"
  check "$1: exactly one got in" "$(cat "$DIR"/race-"$1"-* | grep -c '^active$')" 1
  check "$1: the rest were told it is full" "$(cat "$DIR"/race-"$1"-* | grep -c 'ERROR: *group_full')" 11
  check "$1: 50 afterwards" "$(sql -c "select count(*) from public.group_members where group_id='$group' and status='active'")" 50
}
race function
race insert

# ── Accounts that go away ──────────────────────────────────────
delete_account() { svc "select public.delete_user_account('$1')" >/dev/null; }
delete_account "$OWNER"
check "deleted owner: longest-standing moderator takes over" "$(role_of "$G" "$MOD")" owner
check "deleted account keeps no memberships" "$(sql -c "select count(*) from public.group_members where user_id='$OWNER'")" 0
sql -c "update public.users set role='teen' where id='$MOD'"
check "owner turned teen: membership ends, next in line takes over" "$(status_of "$G" "$MOD"),$(role_of "$G" "$MOD2")" left,owner
sql -c "delete from public.users where id='$MOD2'"
check "last member gone: group is archived" "$(sql -c "select status from public.groups where id='$G'")" archived

J=$(user joiner adult); O2=$(user owner2 adult); G2=$(svc "select id from public.create_group('$O2','Second')")
sql -c "begin; select public.join_group('$G2','$J'); select pg_sleep(2); commit;" >/dev/null &
sleep 0.7; delete_account "$J"; wait $!
check "deletion during a join leaves no membership" "$(sql -c "select count(*) from public.group_members where user_id='$J'")" 0

# ── Archiving ──────────────────────────────────────────────────
svc "select public.join_group('$G2','$MEM')" >/dev/null
has "only the owner archives" "$(svc "select public.archive_group('$G2','$MEM')")" group_not_allowed
check "owner archives" "$(svc "select status from public.archive_group('$G2','$O2')")" archived
has "nobody joins an archived group" "$(svc "select public.join_group('$G2','$OUT')")" group_archived
has "archived group cannot be renamed" "$(svc "select public.rename_group('$G2','$O2','x')")" group_archived
check "members still read an archived group" "$(as_user "$MEM" "select count(*) from public.groups where id='$G2'")" 1
check "owner may leave once archived" "$(svc "select status from public.leave_group('$G2','$O2')")" left

[ "$fail" = 0 ] && echo "ALL PASSED"
exit $fail
