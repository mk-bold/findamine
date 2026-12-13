/**
 * Idempotency keys for requests the app may send more than once (the offline
 * outbox, lib/offline/outbox.ts): a request that reached the server but lost
 * its reply on a weak signal is sent again with the same key, and the route
 * answers the repeat with its first result instead of acting twice.
 */

export const IDEMPOTENCY_HEADER = "idempotency-key";

/** How many recent keys a find completion remembers (only one answer is in flight at a time). */
export const REMEMBERED_ANSWER_KEYS = 5;

const KEY_RE = /^[A-Za-z0-9-]{8,100}$/;

/** The request's key (header, else `client_id` in the body), or null when there is none or it is malformed. */
export function readIdempotencyKey(headers: Headers, body: unknown): string | null {
  const fromHeader = headers.get(IDEMPOTENCY_HEADER)?.trim();
  if (fromHeader && KEY_RE.test(fromHeader)) return fromHeader;
  const fromBody = (body as { client_id?: unknown } | null)?.client_id;
  if (typeof fromBody === "string" && KEY_RE.test(fromBody)) return fromBody;
  return null;
}

export interface RememberedAnswer {
  key: string;
  response: Record<string, unknown>;
}

function remembered(metadata: unknown): RememberedAnswer[] {
  const list = (metadata as { client_answers?: unknown } | null)?.client_answers;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (e): e is RememberedAnswer =>
      !!e && typeof e === "object" && typeof (e as RememberedAnswer).key === "string" && !!(e as RememberedAnswer).response
  );
}

/** The first result for this key, if this completion already graded it. */
export function replayedAnswer(metadata: unknown, key: string | null): Record<string, unknown> | null {
  if (!key) return null;
  return remembered(metadata).find((e) => e.key === key)?.response ?? null;
}

/** The metadata list with this answer's result added (newest last, capped). */
export function rememberAnswer(
  metadata: unknown,
  key: string,
  response: Record<string, unknown>
): RememberedAnswer[] {
  return [...remembered(metadata).filter((e) => e.key !== key), { key, response }].slice(-REMEMBERED_ANSWER_KEYS);
}
