import { describe, it, expect, vi } from "vitest";
import {
  Outbox,
  OUTBOX_STORAGE_KEY,
  backoffMs,
  isRetryableStatus,
  startAutoRetry,
  type OutboxEvent,
  type OutboxRequest,
  type StorageLike,
} from "@/lib/offline/outbox";

/**
 * The offline outbox (lib/offline/outbox.ts): answers and survey taps are
 * kept on the phone when the signal drops and retried until the server has
 * them, with one Idempotency-Key for every try.
 */

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

type Reply = number | "offline" | { status: number; body: unknown };

/** A fetch that answers from a script and records every call. */
function scriptedFetch(replies: Reply[]) {
  const calls: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  const fn = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    const next = replies.shift() ?? 200;
    if (next === "offline") throw new TypeError("Failed to fetch");
    const status = typeof next === "number" ? next : next.status;
    const body = typeof next === "number" ? (status < 300 ? { ok: true } : { error: `HTTP ${status}` }) : next.body;
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

let idCounter = 0;
function makeOutbox(storage: StorageLike, fetchImpl: typeof fetch, extra: { now?: () => number; online?: () => boolean } = {}) {
  return new Outbox({
    storage,
    fetch: fetchImpl,
    now: extra.now ?? (() => 1_000_000),
    newId: () => `key-0000-${++idCounter}`,
    isOnline: extra.online ?? (() => true),
    timeoutMs: 1_000,
  });
}

const ANSWER: OutboxRequest = {
  kind: "answer",
  url: "/api/v1/play/hunt-1/answer",
  body: { find_id: "find-1", answer: "oak" },
  tag: { huntId: "hunt-1", findId: "find-1" },
};
const SURVEY: OutboxRequest = {
  kind: "survey",
  url: "/api/v1/research/qualtrics",
  body: { wave: "T1", action: "marked_done" },
  tag: { wave: "T1", action: "marked_done" },
};

describe("Outbox.send", () => {
  it("returns the server's reply and keeps nothing when the first try works", async () => {
    const storage = new MemoryStorage();
    const { fetch } = scriptedFetch([{ status: 200, body: { score: 90 } }]);
    const outbox = makeOutbox(storage, fetch);
    const result = await outbox.send(ANSWER);
    expect(result).toEqual({ status: "sent", data: { score: 90 } });
    expect(outbox.pending()).toHaveLength(0);
    expect(storage.getItem(OUTBOX_STORAGE_KEY)).toBeNull();
  });

  it("queues the request when fetch throws (no signal)", async () => {
    const storage = new MemoryStorage();
    const { fetch } = scriptedFetch(["offline"]);
    const outbox = makeOutbox(storage, fetch);
    const result = await outbox.send(ANSWER);
    expect(result.status).toBe("queued");
    expect(outbox.pending()).toHaveLength(1);
    expect(outbox.pending()[0]).toMatchObject({ kind: "answer", body: ANSWER.body, attempts: 1 });
  });

  it("queues without trying when the browser says it is offline", async () => {
    const { fetch, calls } = scriptedFetch([]);
    const outbox = makeOutbox(new MemoryStorage(), fetch, { online: () => false });
    expect((await outbox.send(SURVEY)).status).toBe("queued");
    expect(calls).toHaveLength(0);
  });

  it("queues on a temporary server error (5xx, 429, 408, 401)", async () => {
    for (const status of [500, 502, 503, 504, 429, 408, 401]) {
      const { fetch } = scriptedFetch([status]);
      const outbox = makeOutbox(new MemoryStorage(), fetch);
      expect((await outbox.send(ANSWER)).status).toBe("queued");
    }
  });

  it("does not queue a definitive 4xx: it returns the server's message", async () => {
    const { fetch } = scriptedFetch([{ status: 400, body: { error: "Must arrive at location first" } }]);
    const outbox = makeOutbox(new MemoryStorage(), fetch);
    const result = await outbox.send(ANSWER);
    expect(result).toEqual({ status: "rejected", httpStatus: 400, message: "Must arrive at location first" });
    expect(outbox.pending()).toHaveLength(0);
  });

  it("does not queue a graded wrong answer (a 200 with feedback)", async () => {
    const graded = { feedback: { type: "incorrect" }, can_retry: true, is_complete: false };
    const { fetch } = scriptedFetch([{ status: 200, body: graded }]);
    const outbox = makeOutbox(new MemoryStorage(), fetch);
    expect(await outbox.send(ANSWER)).toEqual({ status: "sent", data: graded });
    expect(outbox.pending()).toHaveLength(0);
  });

  it("sends an Idempotency-Key and the JSON body", async () => {
    const { fetch, calls } = scriptedFetch([200]);
    await makeOutbox(new MemoryStorage(), fetch).send(ANSWER);
    expect(calls[0].url).toBe(ANSWER.url);
    expect(calls[0].body).toEqual(ANSWER.body);
    expect(calls[0].headers["Idempotency-Key"]).toMatch(/^key-0000-\d+$/);
    expect(calls[0].headers["Content-Type"]).toBe("application/json");
  });
});

describe("Outbox persistence", () => {
  it("keeps queued items across a reload (a new Outbox on the same storage)", async () => {
    const storage = new MemoryStorage();
    const first = makeOutbox(storage, scriptedFetch(["offline", "offline"]).fetch);
    await first.send(ANSWER);
    await first.send(SURVEY);

    const reloaded = makeOutbox(storage, scriptedFetch([]).fetch);
    expect(reloaded.pending().map((i) => i.kind)).toEqual(["answer", "survey"]);
    expect(reloaded.pending()[0].body).toEqual(ANSWER.body);
  });

  it("falls back to memory when storage throws", async () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {},
    };
    const outbox = makeOutbox(broken, scriptedFetch(["offline"]).fetch);
    await outbox.send(ANSWER);
    expect(outbox.pending()).toHaveLength(1);
  });

  it("ignores malformed saved data", () => {
    const storage = new MemoryStorage();
    storage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify([{ nope: true }, "x"]));
    expect(makeOutbox(storage, scriptedFetch([]).fetch).pending()).toHaveLength(0);
    storage.setItem(OUTBOX_STORAGE_KEY, "{not json");
    expect(makeOutbox(storage, scriptedFetch([]).fetch).pending()).toHaveLength(0);
  });

  it("clear() forgets everything (sign-out)", async () => {
    const storage = new MemoryStorage();
    const outbox = makeOutbox(storage, scriptedFetch(["offline"]).fetch);
    await outbox.send(ANSWER);
    outbox.clear();
    expect(outbox.pending()).toHaveLength(0);
    expect(storage.getItem(OUTBOX_STORAGE_KEY)).toBeNull();
  });
});

describe("Outbox.flush", () => {
  it("reuses the same Idempotency-Key on every retry", async () => {
    const { fetch, calls } = scriptedFetch(["offline", 503, { status: 200, body: { score: 50 } }]);
    const outbox = makeOutbox(new MemoryStorage(), fetch);
    await outbox.send(ANSWER);
    await outbox.flush(true);
    await outbox.flush(true);
    expect(calls).toHaveLength(3);
    const keys = calls.map((c) => c.headers["Idempotency-Key"]);
    expect(new Set(keys).size).toBe(1);
    expect(outbox.pending()).toHaveLength(0);
  });

  it("emits 'sent' with the server's reply once a queued item gets through", async () => {
    const { fetch } = scriptedFetch(["offline", { status: 200, body: { score: 70, is_complete: true } }]);
    const outbox = makeOutbox(new MemoryStorage(), fetch);
    const events: OutboxEvent[] = [];
    outbox.subscribe((e) => events.push(e));
    await outbox.send(ANSWER);
    await outbox.flush(true);
    const sent = events.find((e) => e.type === "sent");
    expect(sent).toMatchObject({ type: "sent", data: { score: 70, is_complete: true }, item: { tag: ANSWER.tag } });
  });

  it("drops an item after a definitive 4xx and reports it", async () => {
    const { fetch } = scriptedFetch(["offline", { status: 409, body: { error: "That survey is not open" } }]);
    const outbox = makeOutbox(new MemoryStorage(), fetch);
    const events: OutboxEvent[] = [];
    outbox.subscribe((e) => events.push(e));
    await outbox.send(SURVEY);
    await outbox.flush(true);
    expect(outbox.pending()).toHaveLength(0);
    expect(events.find((e) => e.type === "rejected")).toMatchObject({
      type: "rejected",
      httpStatus: 409,
      message: "That survey is not open",
    });
    // Not retried again.
    await outbox.flush(true);
  });

  it("keeps an item after a 5xx and backs off", async () => {
    let now = 1_000_000;
    const { fetch, calls } = scriptedFetch(["offline", 500]);
    const outbox = makeOutbox(new MemoryStorage(), fetch, { now: () => now });
    await outbox.send(ANSWER);
    const firstWait = outbox.pending()[0].nextAttemptAt - now;
    expect(firstWait).toBe(backoffMs(1));
    // Not due yet: a timer flush does nothing.
    await outbox.flush(false);
    expect(calls).toHaveLength(1);
    now += firstWait;
    await outbox.flush(false);
    expect(calls).toHaveLength(2);
    expect(outbox.pending()[0].attempts).toBe(2);
    expect(outbox.pending()[0].nextAttemptAt - now).toBe(backoffMs(2));
  });

  it("sends oldest first and stops at the first try with no reply", async () => {
    const storage = new MemoryStorage();
    const queueing = makeOutbox(storage, scriptedFetch(["offline", "offline"]).fetch);
    await queueing.send(SURVEY);
    await queueing.send(ANSWER);

    const { fetch, calls } = scriptedFetch(["offline"]);
    const outbox = makeOutbox(storage, fetch);
    await outbox.flush(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(SURVEY.url);
    expect(outbox.pending()).toHaveLength(2);
  });

  it("does nothing while the browser says it is offline", async () => {
    let online = false;
    const { fetch, calls } = scriptedFetch([200]);
    const outbox = makeOutbox(new MemoryStorage(), fetch, { online: () => online });
    await outbox.send(ANSWER);
    await outbox.flush(true);
    expect(calls).toHaveLength(0);
    online = true;
    await outbox.flush(true);
    expect(calls).toHaveLength(1);
    expect(outbox.pending()).toHaveLength(0);
  });
});

describe("startAutoRetry", () => {
  it("retries when the phone comes back online", async () => {
    const storage = new MemoryStorage();
    await makeOutbox(storage, scriptedFetch(["offline"]).fetch).send(ANSWER);

    const { fetch, calls } = scriptedFetch(["offline", 200]);
    const outbox = makeOutbox(storage, fetch);
    const win = new EventTarget();
    const stop = startAutoRetry(outbox, { win, setTimer: () => 0, clearTimer: () => {} });
    // App load: one try right away (still no signal).
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(outbox.pending()).toHaveLength(1);

    win.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(outbox.pending()).toHaveLength(0));
    expect(calls).toHaveLength(2);
    expect(calls[0].headers["Idempotency-Key"]).toBe(calls[1].headers["Idempotency-Key"]);
    stop();
  });

  it("retries when the app returns to the foreground", async () => {
    const storage = new MemoryStorage();
    await makeOutbox(storage, scriptedFetch(["offline"]).fetch).send(SURVEY);

    const { fetch, calls } = scriptedFetch(["offline", 201]);
    const outbox = makeOutbox(storage, fetch);
    const doc = Object.assign(new EventTarget(), { visibilityState: "hidden" });
    const stop = startAutoRetry(outbox, { win: new EventTarget(), doc, setTimer: () => 0, clearTimer: () => {} });
    await vi.waitFor(() => expect(calls).toHaveLength(1));

    // Hidden: nothing happens.
    doc.dispatchEvent(new Event("visibilitychange"));
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(outbox.pending()).toHaveLength(0));
    expect(calls).toHaveLength(2);
    stop();
  });

  it("schedules a backoff timer while anything waits, and none when empty", async () => {
    const timers: number[] = [];
    const { fetch } = scriptedFetch(["offline", "offline"]);
    const outbox = makeOutbox(new MemoryStorage(), fetch);
    const stop = startAutoRetry(outbox, {
      win: new EventTarget(),
      setTimer: (_fn, ms) => {
        timers.push(ms);
        return timers.length;
      },
      clearTimer: () => {},
      now: () => 1_000_000,
    });
    expect(timers).toHaveLength(0);
    await outbox.send(ANSWER);
    await vi.waitFor(() => expect(timers.length).toBeGreaterThan(0));
    expect(timers.at(-1)).toBe(backoffMs(1));
    stop();
  });
});

describe("retry policy", () => {
  it("treats 5xx, 401, 408, 425 and 429 as temporary", () => {
    for (const s of [500, 503, 401, 408, 425, 429]) expect(isRetryableStatus(s)).toBe(true);
    for (const s of [400, 403, 404, 409, 422]) expect(isRetryableStatus(s)).toBe(false);
  });

  it("backs off 5 s, 10 s, 20 s ... capped at 2 minutes", () => {
    expect(backoffMs(1)).toBe(5_000);
    expect(backoffMs(2)).toBe(10_000);
    expect(backoffMs(3)).toBe(20_000);
    expect(backoffMs(20)).toBe(120_000);
  });
});
