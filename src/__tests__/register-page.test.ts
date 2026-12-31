import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

/** The sign-up page offers the provider buttons only while the setting is on. */

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("@/app/register/register-form", () => ({ default: () => null }));

import RegisterPage from "@/app/register/page";

async function offersSocial(): Promise<boolean | undefined> {
  const page = (await RegisterPage()) as ReactElement<{ children: ReactElement<{ socialSignUp?: boolean }> }>;
  return page.props.children.props.socialSignUp;
}

describe("/register", () => {
  beforeEach(() => vi.unstubAllEnvs());

  it("offers email only by default", async () => {
    vi.stubEnv("FINDAMINE_SOCIAL_SIGNUP_ENABLED", undefined);
    expect(await offersSocial()).toBe(false);
  });

  it("offers the providers when the setting is on", async () => {
    vi.stubEnv("FINDAMINE_SOCIAL_SIGNUP_ENABLED", "1");
    expect(await offersSocial()).toBe(true);
  });
});
