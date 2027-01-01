#!/usr/bin/env bash
# Verify supabase/migrations/110_weekly_results.sql against a throwaway local
# Postgres holding every migration: who may be on a weekly board, closing a week
# once, late, twice and twice at the same time, who wins, and who can read or
# change a result.
# Never touches a shared database: it creates and deletes its own cluster.
#
# Needs Postgres 17+ binaries with PostGIS.
#   PG_BIN="/c/Program Files/PostgreSQL/18/bin" ./scripts/verify-weekly-results-migration.sh
set -euo pipefail
export LC_ALL=C
unset DATABASE_URL PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE PGOPTIONS
PG=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
PORT=${PG_PORT:-55662}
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
  [[ "$name" < "110_" ]] || continue
  case "$name" in
    015_*|017_*) ;;
    018_*) replay "$name"; replay "$(basename "$ROOT"/supabase/migrations/017_*.sql)" ;;
    *) replay "$name" ;;
  esac
done
cat "$DIR/errors"
check "migrations before 110 replay without errors" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0
M="$ROOT/supabase/migrations/110_weekly_results.sql"
check "110 applies twice" "$(try --single-transaction -f "$M" | grep -c ERROR || true)$(try --single-transaction -f "$M" | grep -c ERROR || true)" 00
icon() { sql -c "select count(*) || ' ' || coalesce(max(icon_url), 'none') from public.badge_types where code='WEEKLY_WINNER'"; }
again() { sql -c "update public.badge_types set icon_url=$1 where code='WEEKLY_WINNER'"; try --single-transaction -f "$M" >/dev/null; icon; }
check "the badge has its picture" "$(icon)" "1 /badges/WEEKLY_WINNER.png"
check "and the picture is there" "$([ -s "$ROOT/public/badges/WEEKLY_WINNER.png" ] && echo yes)" yes
check "applying again keeps another picture, and fills in a missing one" "$(again "'/badges/other.png'");$(again null)" "1 /badges/other.png;1 /badges/WEEKLY_WINNER.png"
# The rest of the schema on top, so that everything below holds with it too.
for f in "$ROOT"/supabase/migrations/*.sql; do
  if [[ "$(basename "$f")" > "$(basename "$M")" ]]; then replay "$(basename "$f")"; fi
done
check "later migrations replay without errors" "$(wc -l <"$DIR/errors" | tr -d ' ')" 0

# ── Fixtures ───────────────────────────────────────────────────
# user <label> <role> [date of birth] [status] -> id (auth_id = id)
user() {
  sql -c "with a as (insert into auth.users(email) values ('$1@example.com') returning id)
    insert into public.users(id, auth_id, email, display_name, role, date_of_birth, status, profile_visibility)
    select id, id, '$1@example.com', '$1', '$2', nullif('${3:-}','')::date, '${4:-active}', '{\"total_score\":\"class\"}' from a returning id"
}
# Service-role call, as the API makes it.
svc() { try -c "set role service_role; $1"; }
as_user() { try -c "set request.jwt.claim.sub = '$1'; set role authenticated" -c "$2"; }

# Three finished weeks. The first has the clocks going back (169 hours).
W1="'2026-10-26','2026-10-26T06:00:00Z','2026-11-02T07:00:00Z'"
W2="'2026-11-02','2026-11-02T07:00:00Z','2026-11-09T07:00:00Z'"
W3="'2026-11-09','2026-11-09T07:00:00Z','2026-11-16T07:00:00Z'"
close() { svc "select * from public.close_group_week($1,'v1'${2:-})"; }
CREATOR=$(user creator hunt_creator)
HUNT=$(sql -c "insert into public.hunts(title, created_by) values ('Any','$CREATOR') returning id")
# play <user> <points> <time>: finishes a new stop.
play() { sql -c "insert into public.points_ledger(user_id, amount, source_type, source_id, hunt_id, created_at) values ('$1',$2,'challenge',gen_random_uuid(),'$HUNT','$3')"; }
# group <name> <owner> [member...]: everyone agreed, all joined long ago.
group() {
  local g; g=$(svc "select id from public.create_group_agreed('$2','$1','v1')"); local u
  for u in "${@:3}"; do svc "select public.join_group('$g','$u'); select public.agree_to_group_sharing('$g','$u','v1')" >/dev/null; done
  sql -c "set session_replication_role=replica; update public.group_members set joined_at='2026-10-01' where group_id='$g'"
  echo "$g"
}
hide() { svc "select public.set_group_board_visibility('$1','$2','hidden')" >/dev/null; }
# results <group> <week> -> "name xp won", best first
results() { sql -c "select string_agg(u.display_name || ' ' || r.xp || case when r.won then ' won' else '' end, ', ' order by r.xp desc, u.display_name)
  from public.group_week_results r join public.group_members m on m.id = r.member_id join public.users u on u.id = m.user_id
  where r.group_id='$1' and r.week_start='$2'"; }
badge_count() { sql -c "select count(*) from public.user_badges b join public.badge_types t on t.id=b.badge_type_id where t.code='WEEKLY_WINNER' and ($1)"; }
badges_of() { badge_count "b.user_id='$1'"; }
everything() { sql -c "select md5(coalesce(string_agg(t, '|' order by t), '')) from (select r::text t from public.group_week_results r union all select w::text from public.group_weeks w union all select b::text from public.user_badges b) x"; }

ANN=$(user ann adult); BEN=$(user ben adult); CAT=$(user cat adult); DEE=$(user dee adult)
STUDY=$(sql -c "insert into public.treatment_studies(study_code, name, status) values ('weekly-test', 'Weekly test', 'active') returning id")
enroll() { sql -c "insert into public.study_enrollments(study_id, user_id) values ('$STUDY','$1')"; }

# ── Who may be on a weekly board ───────────────────────────────
TEEN=$(user teen teen); CHILD=$(user child child); YOUNG=$(user young adult 2012-01-01); GONE=$(user suspended adult 1990-01-01 suspended); SUB=$(user sub adult)
enroll "$SUB"
for u in "$TEEN" "$CHILD" "$YOUNG" "$GONE" "$SUB" "$ANN"; do play "$u" 50 2026-10-28T18:00:00Z; done
board() { svc "select string_agg(u.display_name, ',') from public.get_weekly_board_xp('2026-10-26T06:00:00Z','2026-11-02T07:00:00Z',$1) w join public.users u on u.id=w.user_id"; }
check "everyone: adults in good standing and in no running study" "$(board null)" ann
check "asking for the others by id changes nothing" "$(board "array['$TEEN','$CHILD','$YOUNG','$GONE','$SUB']::uuid[]")" ""
check "asking for nobody returns nobody" "$(board "'{}'")" ""
check "the same rule decides who may look" "$(for u in "$ANN" "$TEEN" "$CHILD" "$YOUNG" "$GONE" "$SUB"; do svc "select public.can_use_weekly_boards('$u')"; done | tr -d '\n')" tfffff
sql -c "update public.study_enrollments set withdrawn_at=now() where user_id='$SUB'"
check "after withdrawing they are back" "$(board "array['$SUB']::uuid[]")" sub
sql -c "update public.study_enrollments set withdrawn_at=null where user_id='$SUB'"

# ── The first week ─────────────────────────────────────────────
play "$BEN" 80 2026-11-02T06:59:59Z   # last second of the week, standard time
play "$CAT" 300 2026-11-02T07:00:00Z  # first second of the next one
play "$DEE" 30 2026-10-26T06:00:00Z   # first second of the week
play "$DEE" 500 2026-10-26T05:59:59Z  # the week before
CREW=$(group Crew "$ANN" "$BEN" "$CAT" "$DEE")
SOLO=$(group Solo "$ANN")
QUIET=$(group Quiet "$CAT")
TIED=$(group Tied "$ANN" "$DEE" "$SUB"); play "$DEE" 20 2026-10-27T18:00:00Z
HID=$(group Hidden "$BEN" "$ANN" "$DEE"); hide "$HID" "$BEN"
PAIR=$(group Pair "$BEN" "$ANN"); hide "$PAIR" "$BEN"
UNAGREED=$(group Unagreed "$BEN" "$ANN" "$DEE"); sql -c "delete from public.group_sharing_agreements a using public.group_members m where m.id=a.member_id and m.group_id='$UNAGREED' and m.user_id='$BEN'"
MOVED=$(group Moved "$BEN" "$ANN" "$DEE")
sql -c "set session_replication_role=replica;
  update public.group_members set status='left', left_at='2026-11-01' where group_id='$MOVED' and user_id='$ANN';
  update public.group_members set status='left', left_at='2026-11-03' where group_id='$MOVED' and user_id='$DEE';"
LATE=$(group Late "$BEN" "$ANN"); sql -c "set session_replication_role=replica; update public.group_members set joined_at='2026-11-02T07:00:00Z' where group_id='$LATE' and user_id='$BEN'"
# Blocks and exceptions: ben (80) is out of ann's sight, not of dee's.
block() { sql -c "insert into public.user_blocks(blocker_id, blocked_id) values ('$1','$2')"; }
EVE=$(user eve adult); FAY=$(user fay adult); GUS=$(user gus adult)
play "$EVE" 80 2026-10-28T18:00:00Z; play "$FAY" 50 2026-10-28T18:00:00Z; play "$GUS" 20 2026-10-28T18:00:00Z
block "$EVE" "$FAY"
TWO=$(group Two "$EVE" "$FAY"); THREE=$(group Three "$EVE" "$FAY" "$GUS")
HAL=$(user hal adult); IDA=$(user ida adult); play "$HAL" 70 2026-10-28T18:00:00Z; play "$IDA" 40 2026-10-28T18:00:00Z
sql -c "update public.users set profile_visibility_overrides=jsonb_build_object('$IDA', jsonb_build_object('total_score','nobody')) where id='$HAL'"
EXCEPT=$(group Except "$HAL" "$IDA" "$GUS")
OLD=$(group Old "$ANN" "$BEN"); sql -c "set session_replication_role=replica; update public.groups set status='archived', archived_at='2026-10-30' where id='$OLD'"

has "a week that is still running cannot be closed" "$(svc "select * from public.close_group_week(date_trunc('week', now())::date, date_trunc('week', now()), date_trunc('week', now()) + interval '7 days','v1')")" week_not_over
has "a week starts on a Monday" "$(close "'2026-10-27','2026-10-27T06:00:00Z','2026-11-03T07:00:00Z'")" group_weeks_monday_check
has "and lasts a week" "$(close "'2026-10-26','2026-10-26T06:00:00Z','2026-11-09T07:00:00Z'")" group_weeks_length_check
check "neither leaves anything behind" "$(sql -c "select count(*) from public.group_weeks")" 0

close "$W1" >/dev/null
check "the highest XP wins, and only that week counts" "$(results "$CREW" 2026-10-26)" "ben 80 won, ann 50, dee 50"
check "alone in a group is not a win" "$(results "$SOLO" 2026-10-26)" "ann 50"
check "nobody played: nothing stored" "$(results "$QUIET" 2026-10-26)" ""
check "a tie at the top is shared, and a study participant is not stored" "$(results "$TIED" 2026-10-26)" "ann 50 won, dee 50 won"
check "someone hidden does not win; the best of the others do" "$(results "$HID" 2026-10-26)" "ben 80, ann 50 won, dee 50 won"
check "nor does someone hidden make a second player" "$(results "$PAIR" 2026-10-26)" "ben 80, ann 50"
check "without an agreement a private score does not win" "$(results "$UNAGREED" 2026-10-26)" "ben 80, ann 50 won, dee 50 won"
check "members are those at the end of the week" "$(results "$MOVED" 2026-10-26)" "ben 80 won, dee 50"
check "someone who joined after it is not in it" "$(results "$LATE" 2026-10-26)" "ann 50"
check "a group archived during the week has no result" "$(results "$OLD" 2026-10-26)" ""
check "a blocked pair, either way, is no contest" "$(results "$TWO" 2026-10-26)" "eve 80, fay 50"
check "with others there, each of the two wins on the board they see" "$(results "$THREE" 2026-10-26)" "eve 80 won, fay 50 won, gus 20"
check "an exception to the score setting works the same" "$(results "$EXCEPT" 2026-10-26)" "hal 70 won, ida 40 won, gus 20"
check "one badge each, however many groups were won" "$(badges_of "$ANN"),$(badges_of "$BEN"),$(badges_of "$DEE"),$(badges_of "$GUS")" 1,1,1,0
check "a badge carries no points" "$(sql -c "select count(*) from public.points_ledger where source_type <> 'challenge' and user_id in ('$ANN','$BEN','$DEE')")" 0

# ── Running again, and late ────────────────────────────────────
BEFORE=$(everything)
check "closing again does nothing" "$(close "$W1")" "f|0|0"
play "$CAT" 1000 2026-10-30T18:00:00Z; hide "$CREW" "$BEN"; svc "select public.leave_group('$CREW','$DEE')" >/dev/null
check "nor after points, settings and members changed" "$(close "$W1"),$(everything)" "f|0|0,$BEFORE"
svc "select public.set_group_board_visibility('$CREW','$BEN','shown')" >/dev/null

# Two runs at the same moment.
sql -c "begin; select * from public.close_group_week($W2,'v1'); select pg_sleep(2); commit" >"$DIR/first" &
sleep 1; SECOND=$(close "$W2"); wait $!
check "of two runs at once one closes the week and one does nothing" "$(grep -c '^t|' "$DIR/first"),$SECOND" "1,f|0|0"
check "the later week has its own result" "$(results "$CREW" 2026-11-02)" "cat 300"
play "$ANN" 10 2026-11-10T18:00:00Z; play "$BEN" 10 2026-11-10T18:00:00Z
check "a week can be closed without results" "$(close "$W3" ,false),$(results "$CREW" 2026-11-09)" "t|0|0,"
check "and stays that way" "$(close "$W3"),$(results "$CREW" 2026-11-09)" "f|0|0,"
W4="'2026-11-16','2026-11-16T07:00:00Z','2026-11-23T07:00:00Z'"
play "$ANN" 90 2026-11-17T18:00:00Z; play "$BEN" 10 2026-11-17T18:00:00Z
# For "a win and today's board" below. Nia is hidden when the week closes.
NIA=$(user nia adult); KIM=$(user kim adult); LEE=$(user lee adult); MOE=$(user moe adult)
play "$NIA" 99 2026-11-17T18:00:00Z; play "$KIM" 90 2026-11-17T18:00:00Z; play "$LEE" 50 2026-11-17T18:00:00Z; play "$MOE" 10 2026-11-17T18:00:00Z
GAP=$(group Gap "$KIM" "$NIA" "$LEE" "$MOE"); hide "$GAP" "$NIA"
close "$W4" >/dev/null
check "winning again is stored, without a second badge" "$(results "$CREW" 2026-11-16),$(badges_of "$ANN")" "ann 90 won, ben 10,1"

# ── A win and today's board ────────────────────────────────────
# Why nobody is told how many weeks they have won (see 110's header): the count
# would not move with the board, and the difference is somebody's hidden setting.
shown() { svc "select public.set_group_board_visibility('$GAP','$1','shown')" >/dev/null; }
# today <user>... -> that week's board for a viewer who can see these people, best first
today() { svc "select string_agg(u.display_name, ',' order by r.xp desc) from public.get_group_week_results('$GAP','2026-11-16',array[$(printf "'%s'," "$@" | sed 's/,$//')]::uuid[]) r join public.users u on u.id=r.user_id"; }
check "a week closes with one winner, over the people on the board then" "$(results "$GAP" 2026-11-16)" "nia 99, kim 90 won, lee 50, moe 10"
hide "$GAP" "$KIM"
check "the winner hides: the next one is first on today's board, with no win to count" "$(today "$LEE" "$MOE");$(badges_of "$LEE")" "lee,moe;0"
shown "$KIM"; shown "$NIA"
check "someone hidden comes back: the winner is second on today's board, with a win to count" "$(today "$NIA" "$KIM" "$LEE" "$MOE");$(badges_of "$KIM")" "nia,kim,lee,moe;1"

# ── Reading and changing results ───────────────────────────────
check "only the people asked for are read" "$(svc "select string_agg(xp::text, ' ') from public.get_group_week_results('$CREW','2026-10-26',array['$ANN','$TEEN']::uuid[])")" 50
last_week() { svc "select string_agg(u.display_name, ',' order by r.xp desc, u.display_name) from public.get_group_week_results('$TIED','2026-10-26',array['$ANN','$DEE']::uuid[]) r join public.users u on u.id=r.user_id"; }
BEFORE=$(last_week); enroll "$DEE"; DURING=$(last_week); sql -c "update public.study_enrollments set withdrawn_at=now() where user_id='$DEE'"
sql -c "update public.users set status='suspended' where id='$DEE'"; SUSPENDED=$(last_week); sql -c "update public.users set status='active' where id='$DEE'"
check "someone now in a study, or suspended, is not read, and is back afterwards" "$BEFORE;$DURING;$SUSPENDED;$(last_week)" "ann,dee;ann;ann;ann,dee"
for t in group_weeks group_week_results; do
  has "a member cannot read $t directly" "$(as_user "$ANN" "select * from public.$t")" "permission denied"
  has "nor anon" "$(try -c "set role anon; select * from public.$t")" "permission denied"
  has "the API cannot delete from $t" "$(svc "delete from public.$t")" "permission denied"
done
has "the API cannot change a result" "$(svc "update public.group_week_results set xp=1")" "permission denied"
has "nor add one" "$(svc "insert into public.group_week_results select * from public.group_week_results")" "permission denied"
check "row-level security is on, with no policy" "$(sql -c "select count(*), (select count(*) from pg_policies where tablename in ('group_weeks','group_week_results')) from pg_class where relname in ('group_weeks','group_week_results') and relrowsecurity")" "2|0"
check "no client role can call the new functions" "$(sql -c "
  select count(*) || ',' || count(*) filter (where has_function_privilege(r.role, p.oid, 'execute')) from pg_proc p, (values ('anon'),('authenticated')) r(role)
  where p.proname in ('get_weekly_board_xp','can_use_weekly_boards','close_group_week','get_group_week_results')")" 8,0

# ── Every group table and function, now that all of them exist ─
TABLES="c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname ~ '^group(s$|_)'"
check "the group tables" "$(sql -c "select string_agg(c.relname, ' ' order by c.relname) from pg_class c where $TABLES")" "group_board_settings group_invite_uses group_invites group_members group_sharing_agreements group_week_results group_weeks groups"
check "no client has any right on them, not on one column" "$(sql -c "
  select coalesce(string_agg(r.role || ' ' || p.priv || ' ' || c.relname, ', '), '') from pg_class c, (values ('anon'),('authenticated')) r(role),
    (values ('select'),('insert'),('update'),('delete'),('truncate'),('references'),('trigger')) p(priv)
  where $TABLES and (has_table_privilege(r.role, c.oid, p.priv) or (p.priv in ('select','insert','update','references') and has_any_column_privilege(r.role, c.oid, p.priv)))")" ""
check "row-level security is on for all, with no policy" "$(sql -c "select bool_and(c.relrowsecurity), (select count(*) from pg_policies where tablename ~ '^group(s$|_)') from pg_class c where $TABLES")" "t|0"
check "none is sent out in realtime" "$(sql -c "select count(*) from pg_publication_tables where tablename ~ '^group(s$|_)'")" 0
check "no client can call a function that touches them" "$(sql -c "
  select coalesce(string_agg(distinct p.oid::regprocedure::text, ', '), '') from pg_proc p, (values ('anon'),('authenticated')) r(role)
  where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind='f'
    and p.prosrc ~ '(public\.groups|group_(members|invites|invite_uses|sharing_agreements|board_settings|weeks|week_results)|in_running_study|can_use_groups)'
    and has_function_privilege(r.role, p.oid, 'execute')")" ""

# ── Accounts and groups that go ────────────────────────────────
svc "select public.delete_user_account('$BEN')" >/dev/null
check "a deleted account takes its results and badge along" "$(results "$CREW" 2026-10-26),$(badges_of "$BEN")" "ann 50, dee 50,0"
sql -c "begin; set constraints all deferred; delete from public.groups where id='$CREW'; commit"
check "a deleted group takes its results along" "$(results "$CREW" 2026-10-26)" ""

[ "$fail" = 0 ] && echo "ALL PASSED"
exit $fail
