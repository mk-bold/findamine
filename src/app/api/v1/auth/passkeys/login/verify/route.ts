import { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
} from "@simplewebauthn/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { getWebAuthnConfig } from "@/lib/auth/webauthn";

export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const body = (await request.json().catch(() => null)) as {
      response?: AuthenticationResponseJSON;
      challenge?: string;
    } | null;

    if (!body?.response || !body.challenge) {
      throw new ApiError(400, "Missing passkey authentication response.");
    }

    const supabase = await createSupabaseServiceClient();
    const { data: challengeRow } = await supabase
      .from("webauthn_challenges")
      .select("id, challenge")
      .eq("challenge", body.challenge)
      .eq("purpose", "authenticate")
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!challengeRow) {
      throw new ApiError(400, "Passkey challenge expired. Please try again.");
    }

    const { data: passkey } = await supabase
      .from("user_passkeys")
      .select("id, user_id, auth_user_id, credential_id, public_key, counter, transports")
      .eq("credential_id", body.response.id)
      .maybeSingle();

    if (!passkey) {
      await supabase.from("webauthn_challenges").delete().eq("id", challengeRow.id);
      throw new ApiError(401, "Passkey not recognized.");
    }

    const { rpID, expectedOrigins } = getWebAuthnConfig(request);
    const verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challengeRow.challenge as string,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      credential: {
        id: passkey.credential_id as string,
        publicKey: new Uint8Array(Buffer.from(passkey.public_key as string, "base64url")),
        counter: Number(passkey.counter ?? 0),
        transports: ((passkey.transports as string[] | null) ?? []) as AuthenticatorTransport[],
      },
      requireUserVerification: false,
    });

    await supabase.from("webauthn_challenges").delete().eq("id", challengeRow.id);

    if (!verification.verified) {
      throw new ApiError(401, "Passkey verification failed.");
    }

    await supabase
      .from("user_passkeys")
      .update({
        counter: verification.authenticationInfo.newCounter,
        last_used_at: new Date().toISOString(),
      })
      .eq("id", passkey.id);

    const { data: authUserRes, error: authUserErr } = await supabase.auth.admin.getUserById(
      passkey.auth_user_id as string
    );
    const email = authUserRes?.user?.email;
    if (authUserErr || !email) {
      throw new ApiError(500, "Couldn't resolve account for this passkey.");
    }

    const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    if (linkErr || !linkData?.properties?.hashed_token) {
      throw new ApiError(500, "Couldn't create session for this passkey.");
    }

    const cookieStore = await cookies();
    const sessionClient = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          },
        },
      }
    );

    const { error: otpErr } = await sessionClient.auth.verifyOtp({
      token_hash: linkData.properties.hashed_token,
      type: "magiclink",
    });
    if (otpErr) {
      throw new ApiError(500, "Couldn't complete passkey sign-in.");
    }

    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
