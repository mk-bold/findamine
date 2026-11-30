-- Mid-week survey wave (2026-11-29).
--
-- The two-week study adds a short mid-week check-in, MIDWEEK, between START
-- and END (src/lib/research/qualtrics.ts). It has its own name rather than
-- reusing the pilot's MID so the launch log and exports never mix the two.
-- The launch log check (090) only accepts T0 / T1 / MID / T2 / START / END,
-- so a tap on "Open survey" or "I finished" for MIDWEEK would be rejected.
--
-- This widens that check and changes nothing else: no row is rewritten.
-- Apply BEFORE setting QUALTRICS_MIDWEEK_SURVEY_ID in the app's environment.
-- Without that variable the wave stays closed, so the app never writes
-- MIDWEEK before this is applied. Safe to run more than once.

do $$
declare
  c record;
begin
  for c in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.qualtrics_launches'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) like '%wave%'
  loop
    execute format('alter table public.qualtrics_launches drop constraint %I', c.conname);
  end loop;

  alter table public.qualtrics_launches
    add constraint qualtrics_launches_wave_check
    check (wave in ('T0', 'T1', 'MID', 'T2', 'START', 'MIDWEEK', 'END'));
end $$;
