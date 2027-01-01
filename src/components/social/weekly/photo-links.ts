import type { WeekBoard, WeekStandings } from "@/lib/social/weekly-boards";

/** Links last an hour (SIGNED_URL_SECONDS); replace them well before that. */
const KEEP_MS = 30 * 60_000;

const photoOf = (url: string) => url.split("?")[0];

/**
 * Every refresh signs new links to the same photos, which would make the
 * browser download them all again. This keeps the links already on screen for
 * photos that haven't changed. `since` is when the kept links were made.
 */
export function keepPhotoLinks(
  prev: { board: WeekBoard; since: number },
  next: WeekBoard,
  now: number
): { board: WeekBoard; since: number } {
  if (now - prev.since > KEEP_MS) return { board: next, since: now };
  const known = new Map(
    [prev.board, prev.board.group?.last_week]
      .flatMap((s) => s?.entries ?? [])
      .flatMap((e): [string, string][] => (e.avatar_url ? [[photoOf(e.avatar_url), e.avatar_url]] : []))
  );
  const keep = (entries: WeekStandings["entries"]) =>
    entries.map((e) => (e.avatar_url ? { ...e, avatar_url: known.get(photoOf(e.avatar_url)) ?? e.avatar_url } : e));
  const lastWeek = next.group?.last_week;
  return {
    since: prev.since,
    board: {
      ...next,
      entries: keep(next.entries),
      group: next.group && { ...next.group, last_week: lastWeek ? { ...lastWeek, entries: keep(lastWeek.entries) } : null },
    },
  };
}
