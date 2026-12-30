import type { Provider } from "@supabase/supabase-js";
import { safeNextPath } from "@/lib/utils/safe-next-path";

export type ConsumerOAuthProvider = "google" | "apple" | "facebook" | "linkedin_oidc";

export interface OAuthProviderMeta {
  id: ConsumerOAuthProvider;
  label: string;
}

/**
 * Consumer OAuth providers supported by Findamine.
 * GitHub is intentionally excluded for Findamine's consumer audience.
 */
export const CONSUMER_OAUTH_PROVIDERS: readonly OAuthProviderMeta[] = [
  { id: "google", label: "Google" },
  { id: "apple", label: "Apple" },
  { id: "facebook", label: "Facebook" },
  { id: "linkedin_oidc", label: "LinkedIn" },
] as const;

export function buildOAuthRedirectUrl(origin: string, next?: string | null): string {
  const safeNext = safeNextPath(next ?? null, "/dashboard");
  return `${origin}/api/auth/callback?next=${encodeURIComponent(safeNext)}`;
}

export function isConsumerOAuthProvider(provider: string): provider is ConsumerOAuthProvider {
  return CONSUMER_OAUTH_PROVIDERS.some((p) => p.id === provider);
}

export function toSupabaseProvider(provider: ConsumerOAuthProvider): Provider {
  return provider as Provider;
}
