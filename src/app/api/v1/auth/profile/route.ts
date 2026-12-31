import { NextRequest } from "next/server";
import {
  getAuthUser,
  requireRole,
  errorResponse,
  ApiError,
} from "@/lib/utils/api-auth";
import { assertCleanText } from "@/lib/moderation/guard";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { diffVisibility, classifyChange } from "@/lib/utils/privacy-tracking";
import { computePrivacyIndex } from "@/lib/utils/privacy-index";
import { recordPrivacyIndexSnapshot } from "@/lib/services/privacy-snapshots";
import {
  conditionsFromMetadata,
  isWithdrawn,
  DIMENSION_META_PREFIX,
  WITHDRAWN_META_KEY,
} from "@/lib/utils/conditions";
import { getParticipationStatus } from "@/lib/services/participant-conditions";
import {
  sanitizeOverrides,
  overridesEqual,
  countOverrides,
  PROFILE_FIELD_KEYS,
  type VisibilityOverrides,
} from "@/lib/utils/privacy";
import { SIGNUP_COMPLETED_KEY, SOCIAL_PROVIDER_KEY } from "@/lib/auth/signup-completion";
import { SCHEME_META_KEYS } from "@/lib/utils/scheme-selection";
import { ownsNormExposure } from "@/lib/services/class-norms";
import { parseAvatarUrl } from "@/lib/media/avatar-url";
import { removeReplacedAvatar } from "@/lib/media/avatar-display";
import { logger } from "@/lib/utils/logger";
import { asksFullName, FULL_NAME_MAX, normalizeFullName } from "@/lib/utils/registration";

interface PrivacyMeta {
  duration_ms?: number;
  click_count?: number;
  session_id?: string;
  /** The S5 norm line shown on this page view (migration 062); validated as the caller's. */
  norm_exposure_id?: string;
  /** The save includes edits restored from a survey-gate draft (not made in this page view). */
  draft_restored?: boolean;
}

type Db = Awaited<ReturnType<typeof createSupabaseServiceClient>>;

/**
 * Study rows may be written only for an enrolled participant (enrollment
 * requires research consent) who has not withdrawn. Fails closed: if the status
 * can't be read, nothing is recorded — the profile save itself already succeeded.
 */
async function mayRecordStudyData(supabase: Db, userId: string, meta: Record<string, unknown>): Promise<boolean> {
  if (isWithdrawn(meta)) return false;
  try {
    return (await getParticipationStatus(userId, supabase)) === "participant";
  } catch (err) {
    console.error("[profile] participation check failed; privacy change not recorded", err);
    return false;
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    requireRole(user);

    const body = await request.json();
    const supabase = await createSupabaseServiceClient();

    const visibilityChanged = body.profile_visibility !== undefined;
    const newVisibility = (body.profile_visibility || {}) as Record<string, string>;

    // Per-person overrides (migration 057): only accepted friends and the
    // user's own minions may be keyed; unknown fields and levels are dropped.
    const overridesTouched = body.profile_visibility_overrides !== undefined;
    let newOverrides: VisibilityOverrides = {};
    if (overridesTouched) {
      const [{ data: friendRows }, { data: minionRows }] = await Promise.all([
        supabase
          .from("friend_connections")
          .select("requester_id, addressee_id")
          .eq("status", "accepted")
          .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`),
        supabase.from("minion_links").select("minion_id").eq("recruiter_id", user.id),
      ]);
      const allowed = new Set<string>();
      for (const r of friendRows || []) {
        allowed.add(r.requester_id === user.id ? r.addressee_id : r.requester_id);
      }
      for (const m of minionRows || []) allowed.add(m.minion_id);
      newOverrides = sanitizeOverrides(body.profile_visibility_overrides, allowed, PROFILE_FIELD_KEYS);
    }

    const metadataTouched =
      visibilityChanged ||
      overridesTouched ||
      body.metadata !== undefined ||
      body.real_name !== undefined;

    // Full name (stored as metadata.real_name) is never collected from a
    // child or teen; they may only clear one that is already stored.
    const requestedRealName = normalizeFullName(body.real_name);
    if (requestedRealName && !asksFullName(user.role)) {
      throw new ApiError(400, "Full name isn't collected for this account");
    }
    if (requestedRealName.length > FULL_NAME_MAX) {
      throw new ApiError(400, `Full name must be ${FULL_NAME_MAX} characters or fewer`);
    }

    // When privacy settings or metadata are part of this update, read the current
    // state first: privacy changes are logged authoritatively here (never lost to
    // best-effort client telemetry), and metadata is always MERGED — a partial
    // client payload must never wipe the assigned experimental condition.
    let oldVisibility: Record<string, string> = {};
    let oldOverrides: VisibilityOverrides = {};
    let existingMeta: Record<string, unknown> = {};
    if (metadataTouched) {
      const { data: existing } = await supabase
        .from("users")
        .select("profile_visibility, profile_visibility_overrides, metadata")
        .eq("id", user.id)
        .maybeSingle();
      oldVisibility = (existing?.profile_visibility || {}) as Record<string, string>;
      oldOverrides = (existing?.profile_visibility_overrides || {}) as VisibilityOverrides;
      existingMeta = (existing?.metadata || {}) as Record<string, unknown>;
    }

    const deltas = visibilityChanged ? diffVisibility(oldVisibility, newVisibility) : [];
    const overridesChanged = overridesTouched && !overridesEqual(oldOverrides, newOverrides);
    const changed = deltas.length > 0 || overridesChanged;
    const effectiveOverrides = overridesTouched ? newOverrides : oldOverrides;

    // Build the update set.
    const updates: Record<string, unknown> = {};
    if (body.display_name !== undefined) {
      if (typeof body.display_name === "string") {
        assertCleanText(body.display_name, { role: user.role, label: "That display name" });
      }
      updates.display_name = body.display_name;
    }
    // The previous avatar, so a replaced or removed photo can be deleted.
    let previousAvatar: unknown = null;
    if (body.avatar_url !== undefined) {
      const avatar = parseAvatarUrl(body.avatar_url, user.id);
      if (!avatar.ok) throw new ApiError(400, avatar.message);
      updates.avatar_url = avatar.value;
      const { data: current } = await supabase.from("users").select("avatar_url").eq("id", user.id).maybeSingle();
      previousAvatar = (current as { avatar_url?: unknown } | null)?.avatar_url ?? null;
    }
    if (visibilityChanged) updates.profile_visibility = newVisibility;
    if (overridesTouched) updates.profile_visibility_overrides = newOverrides;

    if (metadataTouched) {
      // Merge metadata (never clobber the assigned condition) and stamp the first
      // explicit privacy choice — this is what separates a NEUTRAL participant's
      // pre-choice state from later deliberate changes.
      // Experimental-condition keys are server-owned; a client payload can
      // never set or overwrite them.
      const PROTECTED_META_KEYS = [
        "privacy_treatment",
        "privacy_default",
        "privacy_friction",
        "privacy_first_choice_at",
        "real_name", // set only through body.real_name, validated above
        ...SCHEME_META_KEYS, // S2 flow state, written only by the scheme-choice route
        WITHDRAWN_META_KEY, // written only by the withdraw route
        SOCIAL_PROVIDER_KEY, // these two decide whether sign-up is finished
        SIGNUP_COMPLETED_KEY,
      ];
      // `dim_<dimension>` keys are the generic condition convention written by
      // enrollment (read by conditionsFromMetadata) — equally server-owned.
      const clientMeta = Object.fromEntries(
        Object.entries((body.metadata as Record<string, unknown>) || {}).filter(
          ([key]) => !PROTECTED_META_KEYS.includes(key) && !key.startsWith(DIMENSION_META_PREFIX)
        )
      );
      const mergedMeta: Record<string, unknown> = {
        ...existingMeta,
        ...clientMeta,
      };
      if (body.real_name !== undefined) {
        mergedMeta.real_name = requestedRealName || null;
      }
      if (changed && !mergedMeta.privacy_first_choice_at) {
        mergedMeta.privacy_first_choice_at = new Date().toISOString();
      }
      updates.metadata = mergedMeta;
    }

    if (Object.keys(updates).length === 0) {
      throw new ApiError(400, "No valid fields to update");
    }

    const { data: profile, error } = await supabase
      .from("users")
      .update(updates)
      .eq("id", user.id)
      .select("id, email, display_name, avatar_url, role, metadata")
      .single();

    if (error) {
      throw new ApiError(500, "Failed to update profile");
    }

    if (updates.avatar_url !== undefined) {
      const cleanup = await removeReplacedAvatar(supabase, user.id, previousAvatar, updates.avatar_url as string | null);
      if (cleanup === "failed") {
        // Not fatal: the profile no longer points at it, but it is still stored.
        logger.error("profile.avatar.cleanup_failed", { userId: user.id });
      }
    }

    // Authoritative privacy-change record + index snapshot, with condition
    // context — for study participants only (consent promise to everyone else).
    if (changed && (await mayRecordStudyData(supabase, user.id, existingMeta))) {
      const treatment = (existingMeta.privacy_treatment as string) ?? null;
      const privacyDefault = (existingMeta.privacy_default as string) ?? null;
      const privacyFriction = (existingMeta.privacy_friction as string) ?? null;
      // Generic `{ dimension: level }` map (migration 053), from the server-owned
      // metadata read BEFORE this update so a client payload can never influence it.
      const conditions = conditionsFromMetadata(existingMeta);
      const meta = (body.privacy_meta || {}) as PrivacyMeta;
      const normExposureId = (await ownsNormExposure(user.id, meta.norm_exposure_id))
        ? (meta.norm_exposure_id as string)
        : null;

      await supabase.from("privacy_events").insert({
        user_id: user.id,
        event_type: "privacy_change",
        page: "settings_privacy",
        old_value: oldVisibility,
        new_value: newVisibility,
        duration_ms: typeof meta.duration_ms === "number" ? meta.duration_ms : null,
        click_count: typeof meta.click_count === "number" ? meta.click_count : null,
        session_id: meta.session_id || null,
        treatment,
        privacy_default: privacyDefault,
        conditions,
        norm_exposure_id: normExposureId,
        metadata: {
          deltas,
          direction: classifyChange(deltas),
          index_before: computePrivacyIndex(oldVisibility),
          index_after: computePrivacyIndex(newVisibility),
          friction: privacyFriction,
          // Per-person layer (migration 057): usage is its own outcome.
          override_count_before: countOverrides(oldOverrides),
          override_count_after: countOverrides(effectiveOverrides),
          overrides_changed: overridesChanged,
          ...(meta.draft_restored === true ? { draft_restored: true } : {}),
          source: "server", // authoritative; distinguishes from client telemetry
        },
      });

      await recordPrivacyIndexSnapshot(user.id, visibilityChanged ? newVisibility : oldVisibility, "change", {
        treatment,
        privacyDefault,
        conditions,
        overrideCount: countOverrides(effectiveOverrides),
      });
    }

    return Response.json({ user: profile });
  } catch (error) {
    return errorResponse(error);
  }
}
