import Stripe from "stripe";
import { ApiError } from "@/lib/utils/api-auth";

let cachedStripe: Stripe | null = null;

/**
 * Lazy-initialized Stripe SDK client. Throws a clean 503 ApiError if
 * STRIPE_SECRET_KEY is not configured in the environment.
 */
export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new ApiError(503, "Billing is not configured yet.");
  }
  if (!cachedStripe) {
    cachedStripe = new Stripe(key);
  }
  return cachedStripe;
}
