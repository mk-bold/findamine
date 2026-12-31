/** Group invite links open in the installed apps. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GET as assetLinks } from "@/app/.well-known/assetlinks.json/route";
import { invitePath } from "@/lib/groups/invite-rules";
import { inAppPath } from "@/lib/native/app-hosts";
import { appleAppSiteAssociation } from "@/lib/native/universal-links";

const FINGERPRINT = Array.from({ length: 32 }, () => "AB").join(":");
const path = invitePath("0123456789abcdef0123456789abcdef");

afterEach(() => vi.unstubAllEnvs());

describe("iOS", () => {
  it("already hands every page, invites included, to the app", () => {
    const pages = appleAppSiteAssociation().applinks.details[0].components.find((c) => c["/"] === "/*");
    expect(pages?.exclude).toBeUndefined();
    expect(path.startsWith("/api/")).toBe(false);
    expect(inAppPath(`https://findamine.app${path}`)).toBe(path);
  });
});

describe("Android", () => {
  it("claims invite links on the live host, and only those", () => {
    const manifest = readFileSync(join(process.cwd(), "android/app/src/main/AndroidManifest.xml"), "utf8");
    const [filter] = manifest.match(/<intent-filter android:autoVerify="true">[\s\S]*?<\/intent-filter>/) ?? [];
    expect(filter).toContain('android:scheme="https"');
    expect(filter).toContain('android:host="findamine.app"');
    expect(path.startsWith(filter!.match(/android:pathPrefix="([^"]+)"/)![1])).toBe(true);
  });

  it("serves the certificate file once a valid fingerprint is set", async () => {
    vi.stubEnv("ANDROID_APP_CERT_SHA256", "");
    expect(assetLinks().status).toBe(404);
    vi.stubEnv("ANDROID_APP_CERT_SHA256", "not a fingerprint");
    expect(assetLinks().status).toBe(404);
    vi.stubEnv("ANDROID_APP_CERT_SHA256", ` ${FINGERPRINT.toLowerCase()} `);
    const [link] = await assetLinks().json();
    expect(link.target).toEqual({
      namespace: "android_app",
      package_name: "app.findamine",
      sha256_cert_fingerprints: [FINGERPRINT],
    });
  });
});
