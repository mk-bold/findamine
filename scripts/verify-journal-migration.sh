#!/usr/bin/env bash
# Verify supabase/migrations/097_discovery_journal.sql against a throwaway local
# Postgres (never a shared database). Needs Homebrew postgresql@17.
#   ./scripts/verify-journal-migration.sh
set -euo pipefail
export LC_ALL=C
PG=${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}
PORT=${PG_PORT:-55497}
DIR=$(mktemp -d)
MIGRATION="$(cd "$(dirname "$0")/.." && pwd)/supabase/migrations/097_discovery_journal.sql"
cleanup() { "$PG/pg_ctl" -D "$DIR/data" stop -m fast >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT

"$PG/initdb" -D "$DIR/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
"$PG/pg_ctl" -D "$DIR/data" -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -l "$DIR/pg.log" -w start >/dev/null
p() { "$PG/psql" -h 127.0.0.1 -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -qtA "$@"; }
pe() { "$PG/psql" -h 127.0.0.1 -p "$PORT" -U postgres -qtA "$@" 2>&1 || true; }
fail=0
check() { if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1 (got '$2', want '$3')"; fail=1; fi; }
has() { if grep -q "$3" <<<"$2"; then echo "PASS $1"; else echo "FAIL $1 ($2)"; fail=1; fi; }

# Minimal stand-ins for the objects the migration depends on.
p -c "create role anon; create role authenticated; create role service_role; create schema private;
create table public.users(id uuid primary key default gen_random_uuid(), deleted_at timestamptz);
create function public.set_updated_at() returns trigger language plpgsql as \$\$begin new.updated_at = now(); return new; end\$\$;"

p -f "$MIGRATION" >/dev/null 2>&1 && p -f "$MIGRATION" >/dev/null 2>&1 && echo "PASS applies twice"

A=$(p -c "insert into users default values returning id")
B=$(p -c "insert into users default values returning id")
p -c "insert into journal_entries(user_id, body) values ('$A','a1'),('$A','a2'),('$B','b')"
has "blank body rejected" "$(pe -c "insert into journal_entries(user_id, body) values ('$A', E' \n ')")" body_not_blank
has "4001 characters rejected" "$(pe -c "insert into journal_entries(user_id, body) values ('$A', repeat('x', 4001))")" body_length
check "4000 emoji accepted" "$(pe -c "insert into journal_entries(user_id, body) values ('$A', repeat('🌿', 4000)) returning 1")" 1
has "authenticated has no access" "$(pe -c "set role authenticated; select count(*) from journal_entries")" "permission denied"
has "anon has no access" "$(pe -c "set role anon; select count(*) from journal_entries")" "permission denied"

p -c "update users set deleted_at = now() where id = '$A'"
check "scrub removes owner's entries" "$(p -c "select count(*) from journal_entries where user_id = '$A'")" 0
check "scrub keeps other entries" "$(p -c "select count(*) from journal_entries where user_id = '$B'")" 1
has "write after scrub rejected" "$(pe -c "insert into journal_entries(user_id, body) values ('$A','late')")" "not an active account"

C=$(p -c "insert into users default values returning id")
( p -c "begin; insert into journal_entries(user_id, body) values ('$C','in flight'); select pg_sleep(2); commit;" >/dev/null ) &
sleep 0.5; p -c "update users set deleted_at = now() where id = '$C'"; wait
check "race: save first, scrub still removes it" "$(p -c "select count(*) from journal_entries where user_id = '$C'")" 0

E=$(p -c "insert into users default values returning id")
( p -c "begin; update users set deleted_at = now() where id = '$E'; select pg_sleep(2); commit;" >/dev/null ) &
sleep 0.5; out=$(pe -c "insert into journal_entries(user_id, body) values ('$E','in flight')"); wait
has "race: scrub first, save is refused" "$out" "not an active account"

p -c "delete from users where id = '$B'"
check "hard delete cascades" "$(p -c "select count(*) from journal_entries")" 0
exit $fail
