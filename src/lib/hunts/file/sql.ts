import { CREATOR_AGREEMENT_VERSION } from "@/lib/constants/legal";
import { CREATOR_AGREEMENT_EXEMPT_ROLES } from "@/lib/legal/requirements";
import { BUILDER_GRANTABLE_ROLES, BUILDER_STAFF_ROLES } from "@/lib/hunts/builder-rules";
import type { HuntPlan } from "./plan";

/**
 * The SQL an import runs. It is one DO statement, so Postgres either applies
 * all of it or none, whichever way it is sent. It grew out of seed_hunt() in
 * supabase/seed/st_george_hunts.sql.
 *
 * Refusals are raised inside the statement, next to the writes they protect,
 * so nothing can change between the check and the write.
 */

/** Every refusal starts with this, so the command can tell one from a database fault. */
export const REFUSED = "Import refused:";

/** A SQL string literal. Backslashes are plain characters (standard_conforming_strings). */
function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

const list = (values: readonly string[]) => values.map(literal).join(", ");

const BODY = `
DECLARE
  p jsonb := __PAYLOAD__::jsonb;
  h jsonb := p->'hunt';
  v_id uuid := (p->>'hunt_id')::uuid;
  v_owner uuid := (p->>'owner_id')::uuid;
  v_role text;
  v_status text;
  v_revoked_at timestamptz;
  v_old public.hunts%ROWTYPE;
  v_mark jsonb;
  v_imported timestamptz;
  v_revision int := 1;
  v_locs uuid[]; v_tasks uuid[]; v_primers uuid[];
  v_loc uuid; v_task uuid; v_primer uuid;
  s jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(v_id::text, 0));

  SELECT role, status INTO v_role, v_status FROM public.users WHERE id = v_owner AND deleted_at IS NULL FOR SHARE;
  IF v_role IS NULL THEN
    RAISE EXCEPTION '${REFUSED} there is no user with the owner id %.', v_owner;
  END IF;
  IF v_status <> 'active' THEN
    RAISE EXCEPTION '${REFUSED} the owner''s account is not active (%).', v_status;
  END IF;
  -- Invite-only hunt building (migration 104): staff always, some roles with a grant, nobody else.
  -- FOR SHARE waits for a revocation under way and holds off a new one until this import is done.
  IF v_role NOT IN (${list(BUILDER_STAFF_ROLES)}) THEN
    IF v_role NOT IN (${list(BUILDER_GRANTABLE_ROLES)}) THEN
      RAISE EXCEPTION '${REFUSED} the owner is a %, and those accounts can''t build hunts.', v_role;
    END IF;
    IF to_regclass('public.hunt_builder_grants') IS NULL THEN
      RAISE EXCEPTION '${REFUSED} this database has no hunt_builder_grants table, so the owner''s access can''t be checked. Apply migration 104 first.';
    END IF;
    SELECT revoked_at INTO v_revoked_at FROM public.hunt_builder_grants WHERE user_id = v_owner FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION '${REFUSED} the owner has not been given hunt building access.';
    END IF;
    IF v_revoked_at IS NOT NULL THEN
      RAISE EXCEPTION '${REFUSED} the owner''s hunt building access was revoked.';
    END IF;
  END IF;
  -- The same rule as POST /api/v1/hunts (lib/legal/creator-agreement-gate.ts).
  IF v_role NOT IN (${list(CREATOR_AGREEMENT_EXEMPT_ROLES)}) AND NOT EXISTS (
    SELECT 1 FROM public.legal_acceptances
     WHERE user_id = v_owner AND document = 'creator_agreement' AND version >= ${literal(CREATOR_AGREEMENT_VERSION)}
  ) THEN
    RAISE EXCEPTION '${REFUSED} the owner has not accepted the current creator agreement in the app.';
  END IF;

  SELECT * INTO v_old FROM public.hunts WHERE id = v_id FOR UPDATE;
  IF FOUND THEN
    v_mark := v_old.metadata->'hunt_file';
    IF v_mark->>'key' IS DISTINCT FROM p->>'key' THEN
      RAISE EXCEPTION '${REFUSED} hunt % was not created by this command.', v_id;
    END IF;
    IF v_old.created_by <> v_owner THEN
      RAISE EXCEPTION '${REFUSED} this hunt belongs to another owner.';
    END IF;
    IF v_old.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION '${REFUSED} this hunt was deleted in the app. Use a new key to import it again.';
    END IF;
    IF v_old.status <> 'draft' OR v_old.is_public IS TRUE OR v_old.review_status <> 'not_submitted' THEN
      RAISE EXCEPTION '${REFUSED} this hunt is no longer a draft (status %, review %).', v_old.status, v_old.review_status;
    END IF;
    IF EXISTS (SELECT 1 FROM public.play_sessions WHERE hunt_id = v_id) THEN
      RAISE EXCEPTION '${REFUSED} this hunt has been played.';
    END IF;
    -- Hold every row in use, so an edit in the app either shows up in the check below or waits for this import.
    PERFORM 1 FROM public.finds WHERE hunt_id = v_id FOR UPDATE;
    SELECT array_agg(location_id), array_agg(task_id), array_agg(primer_id) INTO v_locs, v_tasks, v_primers
      FROM public.finds WHERE hunt_id = v_id AND deleted_at IS NULL;
    PERFORM 1 FROM public.locations WHERE id = ANY (v_locs) FOR UPDATE;
    PERFORM 1 FROM public.tasks WHERE id = ANY (v_tasks) FOR UPDATE;
    PERFORM 1 FROM public.primers WHERE id = ANY (v_primers) FOR UPDATE;

    -- One import stamps every row with one time, so a later time means someone edited it.
    -- Removed stops count too; the content they pointed at may belong to a copy by now, so it doesn't.
    v_imported := (v_mark->>'imported_at')::timestamptz;
    IF v_old.updated_at > v_imported
      OR EXISTS (SELECT 1 FROM public.finds WHERE hunt_id = v_id AND updated_at > v_imported)
      OR EXISTS (SELECT 1 FROM public.locations WHERE id = ANY (v_locs) AND updated_at > v_imported)
      OR EXISTS (SELECT 1 FROM public.tasks WHERE id = ANY (v_tasks) AND updated_at > v_imported)
      OR EXISTS (SELECT 1 FROM public.primers WHERE id = ANY (v_primers) AND updated_at > v_imported)
    THEN
      RAISE EXCEPTION '${REFUSED} this hunt was edited in the app after it was imported. Keep editing it there, or use a new key for a fresh draft.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.finds
       WHERE hunt_id = v_id AND deleted_at IS NULL
         AND metadata->'hunt_file'->>'fingerprint' IS DISTINCT FROM p->>'fingerprint'
    ) THEN
      RETURN;
    END IF;
    v_revision := (v_mark->>'revision')::int + 1;

    -- Copies of a hunt share its rows, so stops are replaced and never edited in place.
    UPDATE public.finds SET deleted_at = now() WHERE hunt_id = v_id AND deleted_at IS NULL;
    UPDATE public.locations x SET deleted_at = now() WHERE id = ANY (v_locs) AND is_library IS NOT TRUE
      AND NOT EXISTS (SELECT 1 FROM public.finds f WHERE f.location_id = x.id AND f.deleted_at IS NULL);
    UPDATE public.tasks x SET deleted_at = now() WHERE id = ANY (v_tasks) AND is_library IS NOT TRUE
      AND NOT EXISTS (SELECT 1 FROM public.finds f WHERE f.task_id = x.id AND f.deleted_at IS NULL);
    UPDATE public.primers x SET deleted_at = now() WHERE id = ANY (v_primers) AND is_library IS NOT TRUE
      AND NOT EXISTS (SELECT 1 FROM public.finds f WHERE f.primer_id = x.id AND f.deleted_at IS NULL);
  ELSE
    INSERT INTO public.hunts (id, title, target_audience, status, is_public, review_status, created_by)
    VALUES (v_id, h->>'title', h->>'target_audience', 'draft', false, 'not_submitted', v_owner);
  END IF;

  UPDATE public.hunts SET
    title = h->>'title',
    description = h->>'description',
    target_audience = h->>'target_audience',
    play_mode = h->>'play_mode',
    identity_mode = h->>'identity_mode',
    center_latitude = (h->>'center_latitude')::float8,
    center_longitude = (h->>'center_longitude')::float8,
    search_radius_km = (h->>'search_radius_km')::real,
    estimated_duration_min = (h->>'estimated_duration_min')::int,
    grade_range_min = (h->>'grade_range_min')::int,
    grade_range_max = (h->>'grade_range_max')::int,
    subject_domains = ARRAY(SELECT jsonb_array_elements_text(h->'subject_domains')),
    theme = h->>'theme',
    theme_narrative = h->>'theme_narrative',
    difficulty_progression = h->>'difficulty_progression',
    min_team_size = (h->>'min_team_size')::int,
    max_team_size = (h->>'max_team_size')::int,
    max_teams = (h->>'max_teams')::int,
    allow_late_join = (h->>'allow_late_join')::boolean,
    metadata = (h->'metadata') || jsonb_build_object('hunt_file', jsonb_build_object(
      'key', p->>'key', 'imported_at', now(), 'revision', v_revision, 'run_id', p->>'run_id'))
  WHERE id = v_id;

  FOR s IN SELECT e FROM jsonb_array_elements(p->'stops') WITH ORDINALITY AS t(e, o) ORDER BY o LOOP
    INSERT INTO public.locations (name, latitude, longitude, coordinates, radius_meters, location_type,
      safety_notes, hazard_flags, is_library, created_by)
    SELECT l->>'name', (l->>'latitude')::float8, (l->>'longitude')::float8,
      format('SRID=4326;POINT(%s %s)', l->>'longitude', l->>'latitude')::extensions.geography,
      (l->>'radius_meters')::real, l->>'location_type', l->>'safety_notes',
      ARRAY(SELECT jsonb_array_elements_text(l->'hazard_flags')), false, v_owner
      FROM (SELECT s->'location' AS l) x
    RETURNING id INTO v_loc;

    v_primer := NULL;
    IF jsonb_typeof(s->'primer') = 'object' THEN
      INSERT INTO public.primers (title, content, subject_domain, grade_range_min, grade_range_max, is_library,
        location_dependency, location_type, difficulty_rating, estimated_minutes, created_by)
      VALUES (s->'primer'->>'title', s->'primer'->'content', s->'primer'->>'subject_domain',
        (h->>'grade_range_min')::int, (h->>'grade_range_max')::int, false, 'location_specific',
        s->'location'->>'location_type', (p->>'difficulty_rating')::int, (s->'primer'->>'estimated_minutes')::int, v_owner)
      RETURNING id INTO v_primer;
    END IF;

    INSERT INTO public.tasks (title, subject_domain, challenge_type, content, grade_range_min, grade_range_max,
      difficulty_level, difficulty_rating, is_library, location_dependency, location_type, estimated_minutes, created_by)
    VALUES (s->'task'->>'title', s->'task'->>'subject_domain', s->'task'->>'challenge_type', s->'task'->'content',
      (h->>'grade_range_min')::int, (h->>'grade_range_max')::int, (s->'task'->>'difficulty_level')::int,
      (p->>'difficulty_rating')::int, false, 'location_specific', s->'location'->>'location_type',
      (s->'task'->>'estimated_minutes')::int, v_owner)
    RETURNING id INTO v_task;

    INSERT INTO public.finds (hunt_id, location_id, task_id, primer_id, sort_order, clue_text, clue_hints,
      hot_cold_enabled, scaffolding_level, reading_check, metadata)
    VALUES (v_id, v_loc, v_task, v_primer, (s->'find'->>'sort_order')::int, s->'find'->>'clue_text',
      s->'find'->'clue_hints', (s->'find'->>'hot_cold_enabled')::boolean, s->'find'->>'scaffolding_level',
      nullif(s->'find'->'reading_check', 'null'::jsonb),
      jsonb_set(s->'find'->'metadata', '{hunt_file,fingerprint}', p->'fingerprint'));
  END LOOP;
END`;

export interface ImportRequest {
  plan: HuntPlan;
  ownerId: string;
  /** Marks this run, so the read-back can tell a write from "nothing to do". */
  runId: string;
}

export function buildImportSql({ plan, ownerId, runId }: ImportRequest): string {
  const payload = JSON.stringify({
    hunt_id: plan.huntId,
    key: plan.key,
    fingerprint: plan.fingerprint,
    owner_id: ownerId,
    run_id: runId,
    difficulty_rating: plan.difficultyRating,
    hunt: plan.hunt,
    stops: plan.stops,
  });
  // The fingerprint can't appear next to a dollar sign in text that it was made from.
  const tag = `$import_${plan.fingerprint}$`;
  if (payload.includes(tag)) throw new Error("The hunt text can't be sent safely; change it and try again.");
  return `DO ${tag}${BODY.replace("__PAYLOAD__", () => literal(payload))} ${tag};\n`;
}

/** What the database holds for this hunt after a run: one row, or none. */
export function buildReadbackSql(huntId: string): string {
  return `SELECT h.status, h.is_public, h.review_status,
  h.metadata->'hunt_file'->>'run_id' AS run_id, (h.metadata->'hunt_file'->>'revision')::int AS revision,
  (SELECT count(*)::int FROM public.finds f WHERE f.hunt_id = h.id AND f.deleted_at IS NULL) AS stops
FROM public.hunts h WHERE h.id = ${literal(huntId)}::uuid;\n`;
}
