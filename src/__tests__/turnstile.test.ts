import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/utils/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { ApiError } from "@/lib/utils/api-auth";
import { logger } from "@/lib/utils/logger";
import {
  TURNSTILE_REFUSED_MESSAGE,
  TURNSTILE_UNAVAILABLE_MESSAGE,
  looksLikeToken,
  requireHuman,
  turnstileConfig,
  turnstileEnabled,
  turnstileHostnames,
  verifyTurnstile,
  type TurnstileConfig,
} from "@/lib/bot/turnstile";

const TOKEN = "0.a-token-of-a-believable-length";
const CONFIG: TurnstileConfig = { secret: "sec", hostnames: ["findamine.app"], reportOnly: null };

function env(values: Record<string, string>): NodeJS.ProcessEnv {
  return values as NodeJS.ProcessEnv;
}

/** A stand-in for Cloudflare's siteverify that answers with `body`. */
function cloudflare(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

function sentBody(fetchImpl: typeof fetch): URLSearchParams {
  const init = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as { body: URLSearchParams };
  return init.body;
}

function request(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("https://findamine.app/api/v1/auth/register", { method: "POST", headers });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("turnstileConfig", () => {
  it("is off with no keys, and with only one of the two", () => {
    expect(turnstileConfig(env({}))).toBeNull();
    expect(turnstileConfig(env({ TURNSTILE_SECRET_KEY: "sec" }))).toBeNull();
    expect(turnstileConfig(env({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site" }))).toBeNull();
    expect(turnstileConfig(env({ TURNSTILE_SECRET_KEY: "  ", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site" }))).toBeNull();
    expect(turnstileEnabled(env({}))).toBe(false);
  });

  it("is on with both keys", () => {
    const config = turnstileConfig(
      env({ TURNSTILE_SECRET_KEY: " sec ", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site", NEXT_PUBLIC_SITE_URL: "https://findamine.app" })
    );
    expect(config).toEqual({ secret: "sec", hostnames: ["findamine.app"], reportOnly: null });
    expect(turnstileEnabled(env({ TURNSTILE_SECRET_KEY: "sec", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site" }))).toBe(true);
  });

  it("reads the report-only switch, and ignores anything else in it", () => {
    const keys = { TURNSTILE_SECRET_KEY: "sec", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site" };
    expect(turnstileConfig(env({ ...keys, TURNSTILE_REPORT_ONLY: "all" }))?.reportOnly).toBe("all");
    expect(turnstileConfig(env({ ...keys, TURNSTILE_REPORT_ONLY: " App " }))?.reportOnly).toBe("app");
    for (const value of ["", "1", "true", "web", "off"]) {
      expect(turnstileConfig(env({ ...keys, TURNSTILE_REPORT_ONLY: value }))?.reportOnly).toBeNull();
    }
  });
});

describe("turnstileHostnames", () => {
  it("uses the listed hostnames when there are any", () => {
    expect(
      turnstileHostnames(env({ TURNSTILE_HOSTNAMES: " Findamine.app , localhost,,", NEXT_PUBLIC_SITE_URL: "https://other.example" }))
    ).toEqual(["findamine.app", "localhost"]);
  });

  it("falls back to the host of the site address", () => {
    expect(turnstileHostnames(env({ NEXT_PUBLIC_SITE_URL: "https://Findamine.app/" }))).toEqual(["findamine.app"]);
    expect(turnstileHostnames(env({ NEXT_PUBLIC_SITE_URL: "http://localhost:3100" }))).toEqual(["localhost"]);
  });

  it("is empty when neither is usable, so every real token is refused", () => {
    expect(turnstileHostnames(env({}))).toEqual([]);
    expect(turnstileHostnames(env({ NEXT_PUBLIC_SITE_URL: "not a url" }))).toEqual([]);
  });
});

describe("looksLikeToken", () => {
  it("accepts a string of 10 to 2048 characters only", () => {
    expect(looksLikeToken(TOKEN)).toBe(true);
    expect(looksLikeToken("x".repeat(2048))).toBe(true);
    expect(looksLikeToken("x".repeat(2049))).toBe(false);
    expect(looksLikeToken("short")).toBe(false);
    for (const value of [undefined, null, 12345678901, ["0123456789"], {}]) expect(looksLikeToken(value)).toBe(false);
  });
});

describe("verifyTurnstile", () => {
  it("refuses a missing or misshapen token without calling Cloudflare", async () => {
    const fetchImpl = cloudflare({ success: true });
    for (const token of [undefined, "", "short", 42, "x".repeat(3000)]) {
      expect(await verifyTurnstile(token, "1.2.3.4", "signup", CONFIG, fetchImpl)).toEqual({ ok: false, reason: "no_token" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends the secret, the token and the visitor's address to siteverify", async () => {
    const fetchImpl = cloudflare({ success: true, hostname: "findamine.app", action: "signup" });
    expect(await verifyTurnstile(TOKEN, "1.2.3.4", "signup", CONFIG, fetchImpl)).toEqual({ ok: true });
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, { method: string }];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(init.method).toBe("POST");
    const body = sentBody(fetchImpl);
    expect(body.get("secret")).toBe("sec");
    expect(body.get("response")).toBe(TOKEN);
    expect(body.get("remoteip")).toBe("1.2.3.4");
  });

  it("leaves the address out when it is not known", async () => {
    for (const ip of [null, "unknown"]) {
      const fetchImpl = cloudflare({ success: true, hostname: "findamine.app", action: "signup" });
      await verifyTurnstile(TOKEN, ip, "signup", CONFIG, fetchImpl);
      expect(sentBody(fetchImpl).has("remoteip")).toBe(false);
    }
  });

  it("refuses when Cloudflare says no", async () => {
    const fetchImpl = cloudflare({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, fetchImpl)).toEqual({ ok: false, reason: "rejected" });
  });

  it("refuses a token made on another hostname", async () => {
    const fetchImpl = cloudflare({ success: true, hostname: "evil.example", action: "signup" });
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, fetchImpl)).toEqual({ ok: false, reason: "hostname" });
    const none = cloudflare({ success: true, action: "signup" });
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, none)).toEqual({ ok: false, reason: "hostname" });
  });

  it("matches the hostname without regard to case", async () => {
    const fetchImpl = cloudflare({ success: true, hostname: "Findamine.App", action: "signup" });
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, fetchImpl)).toEqual({ ok: true });
  });

  it("refuses a token made for another form", async () => {
    const fetchImpl = cloudflare({ success: true, hostname: "findamine.app", action: "password_reset" });
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, fetchImpl)).toEqual({ ok: false, reason: "action" });
    const none = cloudflare({ success: true, hostname: "findamine.app" });
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, none)).toEqual({ ok: false, reason: "action" });
  });

  it("refuses every real token when no hostname is configured", async () => {
    const fetchImpl = cloudflare({ success: true, hostname: "findamine.app", action: "signup" });
    expect(await verifyTurnstile(TOKEN, null, "signup", { ...CONFIG, hostnames: [] }, fetchImpl)).toEqual({
      ok: false,
      reason: "hostname",
    });
  });

  it("fails closed on a timeout, a network error and an error page", async () => {
    const timeout = vi.fn(async () => {
      throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
    }) as unknown as typeof fetch;
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, timeout)).toEqual({ ok: false, reason: "timeout" });

    const network = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, network)).toEqual({ ok: false, reason: "error" });

    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, cloudflare({}, 500))).toEqual({ ok: false, reason: "error" });

    const notJson = vi.fn(async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, notJson)).toEqual({ ok: false, reason: "error" });
  });

  // What Cloudflare really sends back for its published test secret key.
  const TEST_KEY_ANSWER = { success: true, hostname: "example.com", metadata: { result_with_testing_key: true } };

  it("accepts Cloudflare's test keys on a developer's machine", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, cloudflare(TEST_KEY_ANSWER))).toEqual({ ok: true });
  });

  it("never accepts Cloudflare's test keys in a production build", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await verifyTurnstile(TOKEN, null, "signup", CONFIG, cloudflare(TEST_KEY_ANSWER))).toEqual({
      ok: false,
      reason: "rejected",
    });
    // Even if someone lists the test hostname.
    const listed = { ...CONFIG, hostnames: ["example.com"] };
    expect(await verifyTurnstile(TOKEN, null, "signup", listed, cloudflare(TEST_KEY_ANSWER))).toEqual({
      ok: false,
      reason: "rejected",
    });
  });
});

describe("requireHuman", () => {
  const GOOD = { success: true, hostname: "findamine.app", action: "signup" };
  const BAD = { success: false, "error-codes": ["invalid-input-response"] };

  function on(extra: Record<string, string> = {}) {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "sec");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://findamine.app");
    for (const [key, value] of Object.entries(extra)) vi.stubEnv(key, value);
  }

  beforeEach(() => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    vi.stubEnv("TURNSTILE_HOSTNAMES", "");
    vi.stubEnv("TURNSTILE_REPORT_ONLY", "");
    (logger.warn as ReturnType<typeof vi.fn>).mockClear();
  });

  it("does nothing at all when the check is off", async () => {
    const fetchImpl = cloudflare(BAD);
    await expect(requireHuman(request(), undefined, "signup", fetchImpl)).resolves.toBeUndefined();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("lets a visitor with a good token through, and passes the edge address on", async () => {
    on();
    const fetchImpl = cloudflare(GOOD);
    await expect(
      requireHuman(request({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }), TOKEN, "signup", fetchImpl)
    ).resolves.toBeUndefined();
    expect(sentBody(fetchImpl).get("remoteip")).toBe("9.9.9.9");
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("refuses with 403 when there is no token or Cloudflare says no", async () => {
    on();
    for (const [token, answer] of [[undefined, GOOD], [TOKEN, BAD]] as const) {
      const error = await requireHuman(request(), token, "signup", cloudflare(answer)).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).statusCode).toBe(403);
      expect((error as ApiError).message).toBe(TURNSTILE_REFUSED_MESSAGE);
    }
  });

  it("answers 503 when Cloudflare cannot be reached", async () => {
    on();
    const error = await requireHuman(request(), TOKEN, "signup", cloudflare({}, 502)).catch((e) => e);
    expect((error as ApiError).statusCode).toBe(503);
    expect((error as ApiError).message).toBe(TURNSTILE_UNAVAILABLE_MESSAGE);
  });

  it("logs which form and why, and nothing that identifies the visitor", async () => {
    on();
    await requireHuman(request({ "x-forwarded-for": "9.9.9.9" }), TOKEN, "signup", cloudflare(BAD)).catch(() => {});
    expect(logger.warn).toHaveBeenCalledWith("turnstile.failed", {
      action: "signup",
      reason: "rejected",
      fromApp: false,
      reportOnly: false,
    });
    expect(JSON.stringify((logger.warn as ReturnType<typeof vi.fn>).mock.calls)).not.toContain("9.9.9.9");
    expect(JSON.stringify((logger.warn as ReturnType<typeof vi.fn>).mock.calls)).not.toContain(TOKEN);
  });

  it("report-only for everyone: checks and logs, never refuses", async () => {
    on({ TURNSTILE_REPORT_ONLY: "all" });
    await expect(requireHuman(request(), undefined, "signup", cloudflare(BAD))).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith("turnstile.failed", expect.objectContaining({ reason: "no_token", reportOnly: true }));
  });

  it("report-only for the apps: lets the app through and still refuses a browser", async () => {
    on({ TURNSTILE_REPORT_ONLY: "app" });
    const appRequest = request({ "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Mobile/15E148 FindamineApp/1" });
    await expect(requireHuman(appRequest, undefined, "signup", cloudflare(BAD))).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith("turnstile.failed", expect.objectContaining({ fromApp: true, reportOnly: true }));

    const browser = request({ "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Mobile/15E148 Safari/604.1" });
    const error = await requireHuman(browser, undefined, "signup", cloudflare(BAD)).catch((e) => e);
    expect((error as ApiError).statusCode).toBe(403);
  });
});
