/**
 * Minimal client for Epic Kids Web Services (KWS) Parent Verification.
 *
 * Credentials come from environment variables (never hardcoded):
 *   KWS_ORG_ID, KWS_CLIENT_ID, KWS_CLIENT_SECRET, KWS_API_HOST
 *
 * Parent Verification proves a parent/guardian is an adult; it does NOT by
 * itself grant child photo-sharing permissions (those require KWS User
 * Permissions + legal notice review).
 */

export interface KwsConfig {
  orgId: string;
  clientId: string;
  clientSecret: string;
  apiHost: string;
}

export function readKwsConfig(env: Record<string, string | undefined> = process.env): KwsConfig | null {
  const orgId = env.KWS_ORG_ID?.trim();
  const clientId = env.KWS_CLIENT_ID?.trim();
  const clientSecret = env.KWS_CLIENT_SECRET?.trim();
  const apiHost = env.KWS_API_HOST?.trim().replace(/\/+$/, "");
  if (!orgId || !clientId || !clientSecret || !apiHost) return null;
  return { orgId, clientId, clientSecret, apiHost };
}

export async function fetchKwsAccessToken(
  config: KwsConfig,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const res = await fetchImpl(`${config.apiHost}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }),
  });
  if (!res.ok) {
    throw new Error(`KWS token request failed (${res.status})`);
  }
  const data = (await res.json()) as { access_token?: unknown };
  if (typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("KWS token response missing access_token");
  }
  return data.access_token;
}

export async function sendParentVerificationEmail(
  input: {
    parentEmail: string;
    externalPayload: string;
    redirectUrl?: string;
    language?: string;
  },
  deps: {
    config?: KwsConfig | null;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<{ sent: true } | { sent: false; reason: string }> {
  const config = deps.config === undefined ? readKwsConfig() : deps.config;
  if (!config) return { sent: false, reason: "kws_not_configured" };

  const fetchImpl = deps.fetchImpl ?? fetch;
  const token = await fetchKwsAccessToken(config, fetchImpl);
  const res = await fetchImpl(
    `${config.apiHost}/v1/orgs/${encodeURIComponent(config.orgId)}/parent-verification/send-email`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        parentEmail: input.parentEmail,
        externalPayload: input.externalPayload.slice(0, 250),
        ...(input.redirectUrl ? { redirectUrl: input.redirectUrl } : {}),
        ...(input.language ? { language: input.language } : {}),
      }),
    }
  );
  if (!res.ok) {
    return { sent: false, reason: `kws_http_${res.status}` };
  }
  return { sent: true };
}
