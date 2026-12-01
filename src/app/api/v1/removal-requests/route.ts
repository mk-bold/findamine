import { NextRequest, after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { errorResponse, ApiError } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { getClientIp, hashIp, removalRequestLimiter } from "@/lib/utils/rate-limit";
import { internalError } from "@/lib/utils/internal-error";
import { notifyAdminsOfRemovalRequest } from "@/lib/moderation/notify";
import { idFromLink, placeDescription, removalRespondBy, validateRemovalRequest } from "@/lib/safety/removal-requests";

const ROUTE = "/api/v1/removal-requests";

/**
 * POST /api/v1/removal-requests (public, no sign-in): a property owner, a
 * neighbor or a public agency asks us to remove a hunt stop (D19). The form is
 * /removal-request.
 *
 * Body: { name, email, relationship, reason, hunt_link?, place?, details?, website? }
 *   website: a honeypot field people never see. When it is filled in, the
 *   reply is the same but nothing is stored or sent.
 * → 201 { received: true, respond_by }
 *
 * We promise to hide the stop from new players by respond_by, two business
 * days out. Admins are emailed at once, without the requester's name, email
 * or words (those stay in /admin/moderation/safety). Abuse limits: the
 * trusted-origin check, 5 requests per IP per hour, the honeypot and the
 * length limits of the table. No CAPTCHA.
 */
export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    // Keyed on a hash of the IP: the address itself is never stored.
    await removalRequestLimiter.checkKey(`removal-request:${hashIp(getClientIp(request))}`);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") throw new ApiError(400, "Please fill in the form and try again.");

    const respondBy = removalRespondBy(new Date());
    const reply = () => Response.json({ received: true, respond_by: respondBy.toISOString() }, { status: 201 });

    // A bot filled in the hidden field: look like a success, keep nothing.
    if (typeof body.website === "string" && body.website.trim() !== "") return reply();

    const checked = validateRemovalRequest(body);
    if (!checked.ok) throw new ApiError(400, checked.error);
    const fields = checked.value;

    const supabase = await createSupabaseServiceClient();
    const linked = await linkedStop(supabase, fields.huntLink);

    const { data, error } = await supabase
      .from("removal_requests")
      .insert({
        hunt_id: linked.huntId,
        find_id: linked.findId,
        place_description: placeDescription(fields),
        requester_name: fields.requesterName,
        requester_email: fields.requesterEmail,
        relationship: fields.relationship,
        reason: fields.reason,
        details: fields.details,
        status: "pending",
        respond_by: respondBy.toISOString(),
      })
      .select("id")
      .single();
    if (error || !data) {
      throw internalError(ROUTE, error, "We couldn't send your request. Please try again, or email us.");
    }

    const requestId = (data as { id: string }).id;
    after(() => notifyAdminsOfRemovalRequest(supabase, { id: requestId, reason: fields.reason, respondBy }));
    return reply();
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * The stop or hunt a pasted link or id points at, when it is a live one.
 * Anything else (a stop name, an address, a link to something gone) links
 * nothing, and the admin finds the stop from the description.
 */
async function linkedStop(
  supabase: SupabaseClient,
  link: string
): Promise<{ huntId: string | null; findId: string | null }> {
  const none = { huntId: null, findId: null };
  const id = link ? idFromLink(link) : null;
  if (!id) return none;
  try {
    const { data: find } = await supabase
      .from("finds")
      .select("id, hunt_id")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();
    if (find) {
      const row = find as { id: string; hunt_id: string };
      return { huntId: row.hunt_id, findId: row.id };
    }
    const { data: hunt } = await supabase.from("hunts").select("id").eq("id", id).is("deleted_at", null).maybeSingle();
    return hunt ? { huntId: (hunt as { id: string }).id, findId: null } : none;
  } catch {
    return none;
  }
}
