import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { resolveSiteUrl } from "@/lib/services/auth-emails";
import { getStripe } from "@/lib/billing/stripe";

export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");

    const supabase = await createSupabaseServiceClient();
    const { data: sub } = await supabase
      .from("user_subscriptions")
      .select("stripe_customer_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!sub?.stripe_customer_id) {
      throw new ApiError(400, "No billing account found yet.");
    }

    const stripe = getStripe();
    const siteUrl = resolveSiteUrl(request.nextUrl.origin);
    const portal = await stripe.billingPortal.sessions.create({
      customer: sub.stripe_customer_id as string,
      return_url: `${siteUrl}/pricing`,
    });

    return Response.json({ url: portal.url });
  } catch (error) {
    return errorResponse(error);
  }
}
