import { NextRequest } from "next/server";
import { verifyRegistrationResponse, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { getWebAuthnConfig } from "@/lib/auth/webauthn";

export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const body = (await request.json().catch(() => null)) as {
      response?: RegistrationResponseJSON;
      friendly_name?: string;
    } | null;
    if (!body?.response) throw new ApiError(400, "Missing passkey registration response.");

    const supabase = await createSupabaseServiceClient();
    const { data: challengeRow } = await supabase
      .from("webauthn_challenges")
      .select("id, challenge, expires_at")
      .eq("user_id", user.id)
      .eq("purpose", "register")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!challengeRow) {
      throw new ApiError(400, "Passkey registration expired. Please try again.");
    }

    const { rpID, expectedOrigins } = getWebAuthnConfig(request);
    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challengeRow.challenge as string,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      requireUserVerification: false,
    });

    await supabase.from("webauthn_challenges").delete().eq("id", challengeRow.id);

    if (!verification.verified || !verification.registrationInfo) {
      throw new ApiError(400, "Passkey verification failed.");
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const publicKeyB64 = Buffer.from(credential.publicKey).toString("base64url");
    const friendlyName =
      typeof body.friendly_name === "string" && body.friendly_name.trim()
        ? body.friendly_name.trim().slice(0, 80)
        : "Passkey";

    const { data: saved, error } = await supabase
      .from("user_passkeys")
      .insert({
        user_id: user.id,
        auth_user_id: user.auth_id,
        credential_id: credential.id,
        public_key: publicKeyB64,
        counter: credential.counter,
        device_type: credentialDeviceType,
        backed_up: credentialBackedUp,
        transports: credential.transports ?? [],
        friendly_name: friendlyName,
      })
      .select("id, friendly_name, device_type, backed_up, created_at, last_used_at")
      .single();

    if (error) throw new ApiError(500, "Couldn't save passkey.");
    return Response.json({ passkey: saved }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
