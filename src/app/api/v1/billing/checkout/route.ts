import { NextRequest } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { ApiError, errorResponse, getAuthUser } from "@/lib/utils/api-auth";
import { assertTrustedOrigin } from "@/lib/utils/origin";
import { resolveSiteUrl } from "@/lib/services/auth-emails";
import { isAppUserAgent } from "@/lib/native/user-agent";
import { getStripe } from "@/lib/billing/stripe";
import {
  checkoutModeForPlan,
  getStripePriceId,
  isPaidPlanKey,
} from "@/lib/billing/plans";

export async function POST(request: NextRequest) {
  try {
    assertTrustedOrigin(request);
    const user = await getAuthUser(request);
    if (!user) throw new ApiError(401, "Not authenticated");
    if (user.role === "child") {
      throw new ApiError(403, "Child accounts cannot purchase plans.");
    }
    if (isAppUserAgent(request.headers.get("user-agent"))) {
      throw new ApiError(403, "Web checkout is not available inside the mobile app.");
    }

    const body = (await request.json().catch(() => null)) as {
      plan_key?: string;
      hunt_id?: string;
    } | null;

    if (!body?.plan_key || !isPaidPlanKey(body.plan_key)) {
      throw new ApiError(400, "Invalid plan_key.");
    }

    const planKey = body.plan_key;
    const priceId = getStripePriceId(planKey);
    const mode = checkoutModeForPlan(planKey);
    const stripe = getStripe();
    const supabase = await createSupabaseServiceClient();

    const [{ data: profile }, { data: sub }] = await Promise.all([
      supabase.from("users").select("email").eq("id", user.id).maybeSingle(),
      supabase
        .from("user_subscriptions")
        .select("stripe_customer_id")
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);

    let customerId = (sub?.stripe_customer_id as string | null) ?? null;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: (profile?.email as string | undefined) || undefined,
        name: user.display_name || undefined,
        metadata: { findamine_user_id: user.id },
      });
      customerId = customer.id;
      await supabase.from("user_subscriptions").upsert(
        {
          user_id: user.id,
          stripe_customer_id: customerId,
          plan_key: "free",
          status: "inactive",
        },
        { onConflict: "user_id" }
      );
    }

    const siteUrl = resolveSiteUrl(request.nextUrl.origin);
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${siteUrl}/pricing?checkout=success`,
      cancel_url: `${siteUrl}/pricing?checkout=canceled`,
      allow_promotion_codes: true,
      metadata: {
        findamine_user_id: user.id,
        plan_key: planKey,
        ...(body.hunt_id ? { hunt_id: body.hunt_id } : {}),
      },
      ...(mode === "subscription"
        ? {
            subscription_data: {
              metadata: {
                findamine_user_id: user.id,
                plan_key: planKey,
              },
            },
          }
        : {}),
    });

    if (!session.url) {
      throw new ApiError(500, "Could not start checkout session.");
    }
    return Response.json({ url: session.url, session_id: session.id });
  } catch (error) {
    return errorResponse(error);
  }
}
