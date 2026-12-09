import { NextRequest } from "next/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import {
  emailSignInEnabled,
  mayUseEmailSignIn,
  mayUseTotp,
  passwordIsAdultManaged,
  signInSettingsEnabled,
  totpEnabled,
} from "@/lib/auth/sign-in-settings";

/**
 * What the "Ways to sign in" part of Settings should show for this person.
 *
 * With the feature off the answer is `{ enabled: false }` for everyone, and
 * the Settings page shows nothing.
 */
export async function GET(request: NextRequest) {
  try {
    if (!signInSettingsEnabled()) return Response.json({ enabled: false });

    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    return Response.json({
      enabled: true,
      password: { can_change: !passwordIsAdultManaged(user.role) },
      // Signing in with an emailed code has its own switch.
      email_code: { available: emailSignInEnabled() && mayUseEmailSignIn(user.role) },
      totp: { available: totpEnabled() && mayUseTotp(user.role) },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
