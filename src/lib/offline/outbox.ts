/**
 * Outbox: requests that must reach the server even when the phone's signal
 * comes and goes (find answers, survey taps).
 *
 * `send` tries once right away. When there is no reply (no network, a
 * timeout) or the server answers with a temporary error (5xx, 408, 429, 401),
 * the request is saved on the device and retried automatically: when the
 * phone comes back online, when the app returns to the foreground, when the
 * app loads, and on a backoff timer while anything is waiting. A definitive
 * answer from the server (2xx, or any other 4xx) removes it.
 *
 * Every item carries one id from the start, sent as the Idempotency-Key
 * header on every try, so a request that reached the server but lost its
 * reply is not counted twice when it is sent again.
 *
 * The class is plain TypeScript with its storage, fetch and clock passed in,
 * so it can be tested without a browser. outbox-client.ts wires it to the
 * page.
 */

export type OutboxKind = "answer" | "survey";

export interface OutboxRequest {
  kind: OutboxKind;
  /** Same-origin API path. */
  url: string;
  body: Record<string, unknown>;
  /** Labels the UI uses to match a result to what is on screen (e.g. find id). Never sent. */
  tag?: Record<string, string>;
}

export interface OutboxItem extends OutboxRequest {
  /** Client-generated; sent as Idempotency-Key on every try. */
  id: string;
  createdAt: number;
  /** Tries that got no usable reply so far. */
  attempts: number;
  /** Earliest time (ms) the backoff timer retries it. Triggers (online, foreground, load) ignore it. */
  nextAttemptAt: number;
}

export type SendResult =
  | { status: "sent"; data: unknown }
  /** Saved on the device; it will be retried automatically. */
  | { status: "queued"; item: OutboxItem }
  /** The server refused it for good (a 4xx other than the temporary ones). */
  | { status: "rejected"; httpStatus: number; message: string };

export type OutboxEvent =
  | { type: "sent"; item: OutboxItem; data: unknown }
  | { type: "rejected"; item: OutboxItem; httpStatus: number; message: string }
  | { type: "changed" };

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface OutboxOptions {
  storage: StorageLike | null;
  fetch: typeof fetch;
  now?: () => number;
  newId?: () => string;
  /** False when the browser knows it is offline. */
  isOnline?: () => boolean;
  storageKey?: string;
  timeoutMs?: number;
}

export const OUTBOX_STORAGE_KEY = "findamine.outbox.v1";
export const IDEMPOTENCY_HEADER = "Idempotency-Key";
const DEFAULT_TIMEOUT_MS = 15_000;
const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 120_000;

/** Statuses that mean "try again later", not "this request is wrong". */
export function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 401 || status === 408 || status === 425 || status === 429;
}

/** Wait before the next timer retry: 5 s, 10 s, 20 s ... up to 2 minutes. */
export function backoffMs(attempts: number): number {
  const exp = Math.max(0, attempts - 1);
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(exp, 10));
}

function isItem(value: unknown): value is OutboxItem {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    (v.kind === "answer" || v.kind === "survey") &&
    typeof v.url === "string" &&
    !!v.body &&
    typeof v.body === "object"
  );
}

type Outcome =
  | { status: "sent"; data: unknown }
  | { status: "retry" }
  | { status: "rejected"; httpStatus: number; message: string };

export class Outbox {
  private readonly opts: Required<Omit<OutboxOptions, "storage">> & { storage: StorageLike | null };
  /** Used when storage is missing or refuses writes (private mode, quota). */
  private memory: OutboxItem[] = [];
  private readonly listeners = new Set<(event: OutboxEvent) => void>();
  private snapshot: readonly OutboxItem[] = [];
  private flushing: Promise<void> | null = null;
  private rerunForced = false;
  /** Ids being sent right now by `send`, so a flush does not send them twice. */
  private readonly inFlight = new Set<string>();

  constructor(options: OutboxOptions) {
    this.opts = {
      storage: options.storage,
      fetch: options.fetch,
      now: options.now ?? (() => Date.now()),
      newId: options.newId ?? (() => globalThis.crypto.randomUUID()),
      isOnline: options.isOnline ?? (() => true),
      storageKey: options.storageKey ?? OUTBOX_STORAGE_KEY,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    };
    this.snapshot = this.read();
  }

  // ── Storage ──────────────────────────────────────────

  private read(): OutboxItem[] {
    const { storage, storageKey } = this.opts;
    if (!storage) return [...this.memory];
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return [...this.memory];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(isItem) : [];
    } catch {
      return [...this.memory];
    }
  }

  private write(items: OutboxItem[]): void {
    const { storage, storageKey } = this.opts;
    this.memory = items;
    if (storage) {
      try {
        if (items.length === 0) storage.removeItem(storageKey);
        else storage.setItem(storageKey, JSON.stringify(items));
      } catch {
        // Kept in memory for this visit.
      }
    }
    this.snapshot = items;
    this.emit({ type: "changed" });
  }

  /** Read, change and save in one step, so another tab's changes are not lost. */
  private update(change: (items: OutboxItem[]) => OutboxItem[]): void {
    this.write(change(this.read()));
  }

  // ── Public API ───────────────────────────────────────

  /** Items waiting to send, oldest first. Stable between changes (for useSyncExternalStore). */
  pending(): readonly OutboxItem[] {
    return this.snapshot;
  }

  /** Pick up changes another tab or an earlier visit saved. */
  reload(): void {
    const items = this.read();
    if (JSON.stringify(items) !== JSON.stringify(this.snapshot)) {
      this.snapshot = items;
      this.emit({ type: "changed" });
    }
  }

  subscribe(listener: (event: OutboxEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Forget everything waiting (sign-out: the next person must not send it as themselves). */
  clear(): void {
    this.write([]);
  }

  /** Save a request without trying it now; flush() sends it. */
  enqueue(request: OutboxRequest): OutboxItem {
    const item: OutboxItem = {
      ...request,
      id: this.opts.newId(),
      createdAt: this.opts.now(),
      attempts: 0,
      nextAttemptAt: this.opts.now(),
    };
    this.update((items) => [...items, item]);
    return item;
  }

  /**
   * Try a request now. On no reply or a temporary error it is saved and
   * retried later ("queued"); the same id goes with every try.
   */
  async send(request: OutboxRequest): Promise<SendResult> {
    const item: OutboxItem = {
      ...request,
      id: this.opts.newId(),
      createdAt: this.opts.now(),
      attempts: 0,
      nextAttemptAt: this.opts.now(),
    };
    if (!this.opts.isOnline()) return { status: "queued", item: this.save(item) };

    this.inFlight.add(item.id);
    try {
      const outcome = await this.attempt(item);
      if (outcome.status === "retry") return { status: "queued", item: this.save(item) };
      return outcome;
    } finally {
      this.inFlight.delete(item.id);
    }
  }

  /**
   * Send what is waiting, oldest first. `force` ignores the backoff timer
   * (the phone just came online or back to the foreground). Stops at the
   * first try that gets no reply: the signal is gone again.
   */
  flush(force = false): Promise<void> {
    if (this.flushing) {
      // A trigger (back online, foreground) during a flush: run once more
      // after it, since the flush under way may have just lost the signal.
      if (force) this.rerunForced = true;
      return this.flushing;
    }
    this.flushing = (async () => {
      let forced = force;
      do {
        this.rerunForced = false;
        await this.runFlush(forced);
        forced = true;
      } while (this.rerunForced);
    })().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  /** When the backoff timer should next run, or null when nothing waits. */
  nextRetryAt(): number | null {
    const items = this.read();
    if (items.length === 0) return null;
    return Math.min(...items.map((i) => i.nextAttemptAt));
  }

  // ── Internals ────────────────────────────────────────

  private save(item: OutboxItem): OutboxItem {
    const saved = { ...item, attempts: item.attempts + 1, nextAttemptAt: this.opts.now() + backoffMs(item.attempts + 1) };
    this.update((items) => [...items.filter((i) => i.id !== saved.id), saved]);
    return saved;
  }

  private async runFlush(force: boolean): Promise<void> {
    if (!this.opts.isOnline()) return;
    const due = this.read().filter((i) => !this.inFlight.has(i.id) && (force || i.nextAttemptAt <= this.opts.now()));
    for (const item of due) {
      // Another tab may have sent it meanwhile.
      if (!this.read().some((i) => i.id === item.id)) continue;
      const outcome = await this.attempt(item);
      if (outcome.status === "retry") {
        const attempts = item.attempts + 1;
        const nextAttemptAt = this.opts.now() + backoffMs(attempts);
        this.update((items) => items.map((i) => (i.id === item.id ? { ...i, attempts, nextAttemptAt } : i)));
        if (outcome.noReply) return;
        continue;
      }
      this.update((items) => items.filter((i) => i.id !== item.id));
      if (outcome.status === "sent") this.emit({ type: "sent", item, data: outcome.data });
      else this.emit({ type: "rejected", item, httpStatus: outcome.httpStatus, message: outcome.message });
    }
  }

  private async attempt(item: OutboxItem): Promise<Outcome & { noReply?: boolean }> {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), this.opts.timeoutMs) : null;
    try {
      const res = await this.opts.fetch(item.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", [IDEMPOTENCY_HEADER]: item.id },
        body: JSON.stringify(item.body),
        // Lets a survey tap finish even if the page is leaving.
        keepalive: item.kind === "survey",
        credentials: "same-origin",
        signal: controller?.signal,
      });
      if (res.ok) {
        const data: unknown = await res.json().catch(() => ({}));
        return { status: "sent", data };
      }
      if (isRetryableStatus(res.status)) return { status: "retry" };
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
      const message = typeof body?.error === "string" ? body.error : "";
      return { status: "rejected", httpStatus: res.status, message };
    } catch {
      // No reply: offline, dropped connection or our own timeout.
      return { status: "retry", noReply: true };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private emit(event: OutboxEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        // One broken listener must not stop the others.
      }
    }
  }
}

interface EventSource {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface AutoRetryOptions {
  win: EventSource;
  doc?: (EventSource & { visibilityState?: string }) | null;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  now?: () => number;
}

/**
 * Retry on `online`, on returning to the foreground, right away (app load),
 * and on a timer while anything waits. Returns a function that stops it.
 */
export function startAutoRetry(outbox: Outbox, options: AutoRetryOptions): () => void {
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const now = options.now ?? (() => Date.now());
  let timer: unknown = null;
  let stopped = false;

  const schedule = () => {
    if (stopped) return;
    if (timer !== null) clearTimer(timer);
    timer = null;
    const at = outbox.nextRetryAt();
    if (at === null) return;
    timer = setTimer(() => {
      timer = null;
      void outbox.flush(false).finally(schedule);
    }, Math.max(1_000, at - now()));
  };

  const flushNow = () => {
    outbox.reload();
    void outbox.flush(true).finally(schedule);
  };
  const onVisible = () => {
    if (!options.doc || options.doc.visibilityState === "visible") flushNow();
  };

  options.win.addEventListener("online", flushNow);
  options.doc?.addEventListener("visibilitychange", onVisible);
  const unsubscribe = outbox.subscribe((e) => {
    if (e.type === "changed") schedule();
  });
  flushNow();

  return () => {
    stopped = true;
    options.win.removeEventListener("online", flushNow);
    options.doc?.removeEventListener("visibilitychange", onVisible);
    unsubscribe();
    if (timer !== null) clearTimer(timer);
  };
}
