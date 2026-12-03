/**
 * Builder process burden (two-week privacy-fatigue study):
 *  - the new-hunt form pre-selects none of the setup choices and requires each;
 *  - "Build with AI" is only for admins and researchers (canUseAiHuntBuilder),
 *    hidden in the UI and refused (403) by POST /api/v1/ai/recommend-hunt.
 * Editing an existing hunt still shows its stored value checked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { installDouble } from "@/__tests__/support/supabase-double";

const h = vi.hoisted(() => ({
  user: null as null | { id: string; auth_id: string; role: string },
  recommend: vi.fn(),
  clue: vi.fn(),
  module: vi.fn(),
  content: vi.fn(),
  pairings: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, back: () => {} }) }));
vi.mock("@/components/maps/location-picker", () => ({ default: () => null }));
vi.mock("@/lib/supabase/server", async () => {
  const m = await import("@/__tests__/support/supabase-double");
  return { createSupabaseServiceClient: async () => m.current().client };
});
vi.mock("@/lib/utils/api-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils/api-auth")>()),
  getAuthUser: async () => h.user,
}));
vi.mock("@/lib/utils/rate-limit", () => ({ aiLimiter: { check: async () => {} } }));
vi.mock("@/lib/services/findbot", () => ({
  recommendHunt: h.recommend,
  generateClueWithHints: h.clue,
  generateModule: h.module,
  generateContent: h.content,
  suggestPairings: h.pairings,
  findbotModel: () => "test-model",
}));

import { canUseAiHuntBuilder } from "@/lib/hunts/ai-builder-access";
import { AI_REQUIRED_CHOICES, CHOOSE_ONE, MANUAL_REQUIRED_CHOICES, missingChoices } from "@/lib/hunts/new-hunt-choices";
import { ClueDeliveryPicker } from "@/components/hunts/clue-delivery-picker";
import { DifficultyPicker } from "@/components/hunts/difficulty-picker";
import { ClueDeliverySettings } from "@/components/hunts/clue-delivery-settings";
import { DifficultySettings } from "@/components/hunts/difficulty-settings";
import NewHuntForm from "@/components/hunts/new-hunt-form";
import { POST } from "@/app/api/v1/ai/recommend-hunt/route";
import { POST as generateCluePOST } from "@/app/api/v1/ai/generate-clue/route";
import { POST as generateModulePOST } from "@/app/api/v1/ai/generate-module/route";
import { POST as contentPOST } from "@/app/api/v1/ai/content/route";
import { POST as suggestPairingsPOST } from "@/app/api/v1/ai/suggest-pairings/route";

const noop = () => {};
const render = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

describe("canUseAiHuntBuilder", () => {
  it("allows only platform admins and researchers", () => {
    expect(canUseAiHuntBuilder({ role: "admin" })).toBe(true);
    expect(canUseAiHuntBuilder({ role: "researcher" })).toBe(true);
    for (const role of ["hunt_creator", "teacher", "adult", "player", "teen", "child", "", "ADMIN"]) {
      expect(canUseAiHuntBuilder({ role })).toBe(false);
    }
    expect(canUseAiHuntBuilder(null)).toBe(false);
    expect(canUseAiHuntBuilder(undefined)).toBe(false);
  });
});

describe("missingChoices", () => {
  it("lists every unset required choice in form order", () => {
    expect(missingChoices({})).toEqual([...MANUAL_REQUIRED_CHOICES]);
    expect(missingChoices({ target_audience: "", play_mode: "solo", identity_mode: null, clue_delivery: "fixed_order" })).toEqual([
      "target_audience",
      "identity_mode",
      "navigation_help",
    ]);
  });

  it("is empty once every choice is made", () => {
    expect(
      missingChoices({
        target_audience: "adults",
        play_mode: "solo",
        identity_mode: "codename_chosen",
        clue_delivery: "random_order",
        navigation_help: "hard",
      })
    ).toEqual([]);
  });

  it("checks only the AI form's choices when asked", () => {
    expect(missingChoices({ clue_delivery: "all_at_once" }, AI_REQUIRED_CHOICES)).toEqual(["navigation_help"]);
  });
});

describe("pickers with nothing chosen", () => {
  it("check no clue delivery option and show the inline message", () => {
    const html = render(createElement(ClueDeliveryPicker, { name: "cd", value: null, onChange: noop, error: CHOOSE_ONE }));
    expect(html.match(/type="radio"/g)).toHaveLength(4);
    expect(html).not.toContain('checked=""');
    expect(html).toContain(">Choose one<");
    expect(html).toContain('aria-describedby="cd-error"');
  });

  it("check no difficulty option, and show no message until asked", () => {
    const html = render(createElement(DifficultyPicker, { name: "d", value: null, onChange: noop }));
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html).not.toContain('checked=""');
    expect(html).not.toContain("Choose one");
  });
});

describe("editing an existing hunt keeps its stored values", () => {
  const base = { busy: false, onSave: async () => true, locked: false, played: false, stops: [] };
  it("shows the stored clue delivery and difficulty checked", () => {
    expect(render(createElement(ClueDeliverySettings, { ...base, metadata: { clue_delivery: "random_order" } }))).toMatch(
      /value="random_order"[^>]*checked=""|checked=""[^>]*value="random_order"/
    );
    expect(render(createElement(DifficultySettings, { ...base, metadata: { navigation_help: "medium" } }))).toMatch(
      /id="difficulty-medium"[^>]*checked=""/
    );
  });
});

describe("NewHuntForm", () => {
  it("starts with every setup choice unselected", () => {
    const html = render(createElement(NewHuntForm, { canUseAi: false }));
    for (const id of ["target_audience", "play_mode", "identity_mode"]) {
      const select = html.match(new RegExp(`<select[^>]*id="${id}"[\\s\\S]*?</select>`))?.[0] ?? "";
      expect(select).toMatch(/<option value="" disabled="" selected="">Choose one…<\/option>/);
      expect(select.match(/selected=""/g)).toHaveLength(1);
    }
    expect(html).not.toContain('checked=""');
    expect(html).not.toContain("(default");
    // No message until the creator tries to continue.
    expect(html).not.toContain(">Choose one<");
  });

  it("hides Build with AI from regular accounts", () => {
    expect(render(createElement(NewHuntForm, { canUseAi: false }))).not.toContain("Build with AI");
  });

  it("offers Build with AI when the gate allows it", () => {
    expect(render(createElement(NewHuntForm, { canUseAi: true }))).toContain("Build with AI");
  });
});

describe("POST /api/v1/ai/recommend-hunt gate", () => {
  const req = () =>
    new NextRequest("http://localhost:3000/api/v1/ai/recommend-hunt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject_domains: ["science_nature"], num_stops: 3 }),
    });

  beforeEach(() => {
    h.recommend.mockReset();
    installDouble({}); // no tables: a forbidden caller must be refused before any read
  });

  it("refuses hunt creators and teachers with 403 before doing any work", async () => {
    for (const role of ["hunt_creator", "teacher"]) {
      h.user = { id: "u1", auth_id: "a1", role };
      const res = await POST(req());
      expect(res.status).toBe(403);
      expect((await res.json()).error).toContain("Build with AI");
    }
    expect(h.recommend).not.toHaveBeenCalled();
  });

  it("still refuses players and signed-out callers", async () => {
    h.user = { id: "u1", auth_id: "a1", role: "adult" };
    expect((await POST(req())).status).toBe(403);
    h.user = null;
    expect((await POST(req())).status).toBe(401);
  });

  it("lets admins and researchers past the gate", async () => {
    for (const role of ["admin", "researcher"]) {
      h.user = { id: "u1", auth_id: "a1", role };
      installDouble({ tasks: [], primers: [], pairing_history: [] });
      const status = (await POST(req())).status;
      expect(status).not.toBe(403);
      expect(status).not.toBe(401);
    }
  });
});

describe("stop-editor AI routes (generate-clue, generate-module) gate", () => {
  const routes = [
    { name: "generate-clue", post: generateCluePOST, body: { task_content: { question: "What is here?" } } },
    { name: "generate-module", post: generateModulePOST, body: { topic: "Bridges", lesson_plan_text: "Bridges", challenge_type: "short_answer" } },
  ];
  const req = (name: string, body: unknown) =>
    new NextRequest(`http://localhost:3000/api/v1/ai/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeEach(() => {
    h.clue.mockReset();
    h.module.mockReset();
    installDouble({});
  });

  it("refuses hunt creators, teachers and players with 403 before any AI call", async () => {
    for (const { name, post, body } of routes) {
      for (const role of ["hunt_creator", "teacher", "adult"]) {
        h.user = { id: "u1", auth_id: "a1", role };
        expect((await post(req(name, body))).status).toBe(403);
      }
    }
    expect(h.clue).not.toHaveBeenCalled();
    expect(h.module).not.toHaveBeenCalled();
  });

  it("still returns 401 to signed-out callers", async () => {
    h.user = null;
    for (const { name, post, body } of routes) expect((await post(req(name, body))).status).toBe(401);
  });

  it("lets admins and researchers past the gate", async () => {
    for (const { name, post, body } of routes) {
      for (const role of ["admin", "researcher"]) {
        h.user = { id: "u1", auth_id: "a1", role };
        const status = (await post(req(name, body))).status;
        expect(status).not.toBe(403);
        expect(status).not.toBe(401);
      }
    }
  });
});

describe("builder AI routes (content, suggest-pairings) gate", () => {
  const library = { is_library: true, deleted_at: null, subject_domain: "science_nature", tags: [], difficulty_rating: 3 };
  const LIBRARY_TASK = { ...library, id: "t1", title: "Task", challenge_type: "short_answer", location_type: "any" };
  const LIBRARY_PRIMER = { ...library, id: "p1", title: "Primer" };
  const routes = [
    { name: "content", post: contentPOST, body: { content_type: "clue", location_name: "Library" } },
    { name: "suggest-pairings", post: suggestPairingsPOST, body: { subject: "science_nature", count: 3 } },
  ];
  const req = (name: string, body: unknown) =>
    new NextRequest(`http://localhost:3000/api/v1/ai/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeEach(() => {
    h.content.mockReset().mockResolvedValue({ text: "ok" });
    h.pairings.mockReset().mockResolvedValue({ pairings: [] });
    installDouble({}); // no tables: a forbidden caller must be refused before any read
  });

  it("refuses hunt creators, teachers and players with 403 before any AI call or read", async () => {
    for (const { name, post, body } of routes) {
      for (const role of ["hunt_creator", "teacher", "adult"]) {
        h.user = { id: "u1", auth_id: "a1", role };
        const res = await post(req(name, body));
        expect(res.status).toBe(403);
        // Players stop at requireRole; creators and teachers reach the AI gate.
        if (role !== "adult") expect((await res.json()).error).toContain("not available for this account");
      }
    }
    expect(h.content).not.toHaveBeenCalled();
    expect(h.pairings).not.toHaveBeenCalled();
  });

  it("still returns 401 to signed-out callers", async () => {
    h.user = null;
    for (const { name, post, body } of routes) expect((await post(req(name, body))).status).toBe(401);
  });

  it("lets admins and researchers through to the AI call", async () => {
    for (const { name, post, body } of routes) {
      for (const role of ["admin", "researcher"]) {
        h.user = { id: "u1", auth_id: "a1", role };
        installDouble({ tasks: [LIBRARY_TASK], primers: [LIBRARY_PRIMER] });
        expect((await post(req(name, body))).status).toBe(200);
      }
    }
    expect(h.content).toHaveBeenCalledTimes(2);
    expect(h.pairings).toHaveBeenCalledTimes(2);
  });
});
