import type { NextRequest } from "next/server";

export const WEBAUTHN_RP_NAME = "Findamine";

/**
 * Resolves the WebAuthn Relying Party ID and allowed origins for the current
 * request so passkeys work seamlessly on production (`findamine.app`) as well
 * as local development (`localhost`).
 */
export function getWebAuthnConfig(request: NextRequest): {
  rpID: string;
  rpName: string;
  expectedOrigins: string[];
} {
  const hostHeader = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const hostname = (hostHeader.split(":")[0] || request.nextUrl.hostname || "findamine.app").toLowerCase();

  if (hostname === "localhost" || hostname === "127.0.0.1") {
    const port = hostHeader.split(":")[1] || request.nextUrl.port || "3000";
    return {
      rpID: hostname,
      rpName: WEBAUTHN_RP_NAME,
      expectedOrigins: [`http://${hostname}:${port}`, `http://${hostname}`],
    };
  }

  const rpID = hostname.endsWith("findamine.app") ? "findamine.app" : hostname;
  const origin = `${request.nextUrl.protocol || "https:"}//${hostname}`;
  const expectedOrigins = Array.from(
    new Set([origin, "https://findamine.app", "https://www.findamine.app"])
  );

  return {
    rpID,
    rpName: WEBAUTHN_RP_NAME,
    expectedOrigins,
  };
}
