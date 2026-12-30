import { NextRequest } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse } from "@/lib/utils/api-auth";
import { getWebAuthnConfig } from "@/lib/auth/webauthn";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const { rpID } = getWebAuthnConfig(request);
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "preferred",
    });

    const supabase = await createSupabaseServiceClient();
    const { error } = await supabase.from("webauthn_challenges").insert({
      challenge: options.challenge,
      user_id: null,
      purpose: "authenticate",
      expires_at: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
    });

    if (error) throw new ApiError(500, "Couldn't start passkey sign-in.");
    return Response.json({ options });
  } catch (error) {
    return errorResponse(error);
  }
}
