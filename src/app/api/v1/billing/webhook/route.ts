import { NextRequest } from "next/server";
import type Stripe from "stripe";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { getStripe } from "@/lib/billing/stripe";
import { EVENT_PASS_PLAYER_CAP } from "@/lib/billing/plans";
import { logger } from "@/lib/utils/logger";

export async function POST(request: NextRequest) {
  const sig = request.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !webhookSecret) {
    return Response.json({ error: "Webhook not configured" }, { status: 400 });
  }

  const rawBody = await request.text();
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    logger.warn("billing.webhook.invalid_signature", {
      error: err instanceof Error ? err.message : String(err),
    });
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }

  const supabase = await createSupabaseServiceClient();

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const userId = session.metadata?.findamine_user_id;
        const planKey = session.metadata?.plan_key;
        if (!userId || !planKey) break;

        if (session.mode === "payment" && planKey === "event_pass") {
          const paymentIntentId =
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : session.payment_intent?.id ?? null;
          await supabase.from("hunt_event_passes").upsert(
            {
              user_id: userId,
              hunt_id: session.metadata?.hunt_id || null,
              stripe_checkout_session_id: session.id,
              stripe_payment_intent_id: paymentIntentId,
              max_players: EVENT_PASS_PLAYER_CAP,
              status: "active",
            },
            { onConflict: "stripe_checkout_session_id" }
          );
        } else if (session.mode === "subscription") {
          const customerId =
            typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;
          const subscriptionId =
            typeof session.subscription === "string"
              ? session.subscription
              : session.subscription?.id ?? null;
          await supabase.from("user_subscriptions").upsert(
            {
              user_id: userId,
              stripe_customer_id: customerId,
              stripe_subscription_id: subscriptionId,
              plan_key: planKey,
              status: "active",
              updated_at: new Date().toISOString(),
            },
            { onConflict: "user_id" }
          );
        }
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
        if (!customerId) break;
        const firstItem = sub.items?.data?.[0];
        const periodEndUnix = firstItem?.current_period_end;
        const periodEnd = periodEndUnix ? new Date(periodEndUnix * 1000).toISOString() : null;
        const planKey = sub.metadata?.plan_key;

        await supabase
          .from("user_subscriptions")
          .update({
            stripe_subscription_id: sub.id,
            status: sub.status,
            cancel_at_period_end: sub.cancel_at_period_end,
            ...(periodEnd ? { current_period_end: periodEnd } : {}),
            ...(planKey ? { plan_key: planKey } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("stripe_customer_id", customerId);
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        const pi =
          typeof charge.payment_intent === "string"
            ? charge.payment_intent
            : charge.payment_intent?.id;
        if (pi) {
          await supabase
            .from("hunt_event_passes")
            .update({ status: "refunded" })
            .eq("stripe_payment_intent_id", pi);
        }
        break;
      }
    }
  } catch (err) {
    logger.error("billing.webhook.handler_failed", {
      type: event.type,
      error: err instanceof Error ? err.message : String(err),
    });
    return Response.json({ error: "Webhook processing failed" }, { status: 500 });
  }

  return Response.json({ received: true });
}
