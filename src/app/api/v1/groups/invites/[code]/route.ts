import { NextRequest } from "next/server";
import { errorResponse } from "@/lib/utils/api-auth";
import { INVITE_PROBLEMS } from "@/lib/groups/invite-rules";
import { inviteError } from "@/lib/groups/errors";
import { previewInvite } from "@/lib/groups/invites";
import { openInviteLookup } from "@/lib/groups/request";

/** GET: what an invite link leads to. Signed-out visitors may ask too. Never joins. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { user, supabase } = await openInviteLookup(request);
    const preview = await previewInvite(supabase, (await params).code, user?.id ?? null);
    if (preview.state === "not_found") throw inviteError("not_found");
    return Response.json(
      preview.state === "open" ? preview : { ...preview, message: INVITE_PROBLEMS[preview.state].message }
    );
  } catch (error) {
    return errorResponse(error);
  }
}
