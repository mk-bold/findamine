import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import {
  CONSUMER_OAUTH_PROVIDERS,
  buildOAuthRedirectUrl,
  isConsumerOAuthProvider,
} from "@/lib/auth/oauth-providers";
import { getWebAuthnConfig } from "@/lib/auth/webauthn";
import { appleAppSiteAssociation } from "@/lib/native/universal-links";
import { isAutoAdminUser } from "@/lib/services/oauth-profile";

describe("Consumer OAuth providers", () => {
  it("includes Google, Apple, Facebook (Meta), and LinkedIn OIDC without GitHub", () => {
    const ids = CONSUMER_OAUTH_PROVIDERS.map((p) => p.id);
    expect(ids).toEqual(["google", "apple", "facebook", "linkedin_oidc"]);
    expect(isConsumerOAuthProvider("github")).toBe(false);
    expect(isConsumerOAuthProvider("linkedin_oidc")).toBe(true);
  });

  it("builds safe OAuth callback URLs", () => {
    expect(buildOAuthRedirectUrl("https://findamine.app", "/play/123")).toBe(
      "https://findamine.app/api/auth/callback?next=%2Fplay%2F123"
    );
    expect(buildOAuthRedirectUrl("https://findamine.app", "https://evil.example")).toBe(
      "https://findamine.app/api/auth/callback?next=%2Fdashboard"
    );
  });
});

describe("WebAuthn RP config", () => {
  it("resolves findamine.app for production requests", () => {
    const req = new NextRequest("https://findamine.app/api/v1/auth/passkeys/login/options", {
      headers: { host: "findamine.app" },
    });
    const cfg = getWebAuthnConfig(req);
    expect(cfg.rpID).toBe("findamine.app");
    expect(cfg.expectedOrigins).toContain("https://findamine.app");
  });

  it("resolves localhost for local development", () => {
    const req = new NextRequest("http://localhost:3000/api/v1/auth/passkeys/login/options", {
      headers: { host: "localhost:3000" },
    });
    const cfg = getWebAuthnConfig(req);
    expect(cfg.rpID).toBe("localhost");
    expect(cfg.expectedOrigins).toContain("http://localhost:3000");
  });
});

describe("Universal Links", () => {
  it("includes /api/auth/callback for native OAuth redirects", () => {
    const aasa = appleAppSiteAssociation();
    const paths = aasa.applinks.details[0].components.map((c) => c["/"]);
    expect(paths).toContain("/api/auth/callback");
  });
});

describe("Auto-admin recognition", () => {
  it("auto-recognizes verified mark.keith@gmail.com as admin", () => {
    expect(
      isAutoAdminUser({
        email: "Mark.Keith@gmail.com",
        email_confirmed_at: "2026-12-31T00:00:00Z",
      })
    ).toBe(true);
    expect(
      isAutoAdminUser({
        email: "mark.keith@gmail.com",
        email_confirmed_at: undefined,
        confirmed_at: undefined,
      })
    ).toBe(false);
    expect(
      isAutoAdminUser({
        email: "player@example.com",
        email_confirmed_at: "2026-12-31T00:00:00Z",
      })
    ).toBe(false);
  });
});
