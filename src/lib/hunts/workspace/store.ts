import type { ApiResult, WorkspaceApi } from "./api";
import { mergeServer, type Conflict } from "./merge";
import { localProblems, pendingSteps, type Problem, type SaveStep } from "./plan-save";
import { sendStep, type RowCache } from "./send-step";
import type { Draft, PartName, SavedHunt } from "./types";

/**
 * The workspace's state and its autosave, outside React so it can be tested
 * and can finish saving after the page is left.
 *
 * One save runs at a time and sends one step at a time. "Saved" is only ever
 * said when the draft and the server's last reply hold the same thing.
 */

export type SaveState =
  | { kind: "saved" }
  /** Changed, and about to be sent. */
  | { kind: "pending" }
  | { kind: "saving" }
  /** Nothing is lost; `retrying` says whether it tries again by itself. */
  | { kind: "failed"; message: string; retrying: boolean }
  /** Some changes need the writer first (see problems and conflicts). */
  | { kind: "blocked" }
  | { kind: "locked"; message: string };

export interface WorkspaceState {
  draft: Draft;
  saved: SavedHunt;
  selectedId: string | null;
  canUndo: boolean;
  save: SaveState;
  problems: Problem[];
  conflicts: Conflict[];
  notice: string | null;
}

export interface Recovered {
  base: SavedHunt;
  draft: Draft;
}

interface EditOptions {
  /** Edits with the same group close together are undone as one (typing in one box). */
  group?: string;
  /** Also select this stop. */
  select?: string | null;
}

interface PastEntry {
  draft: Draft;
  selectedId: string | null;
}

export const SAVE_DELAY_MS = 900;
/** Someone who never stops typing is still saved this often. */
export const SAVE_MAX_WAIT_MS = 8_000;
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];
const GROUP_GAP_MS = 2_000;
const MAX_UNDO = 50;
const MAX_MERGES_PER_SAVE = 5;

export const RECOVERED_NOTICE = "We brought back changes that hadn't been saved last time.";
export const MERGED_NOTICE = "This hunt was also changed somewhere else. Those changes are now shown here.";

export class WorkspaceStore {
  private state: WorkspaceState;
  private readonly listeners = new Set<() => void>();
  private past: PastEntry[] = [];
  private lastEdit: { group: string | undefined; at: number } = { group: undefined, at: 0 };
  private readonly rows: RowCache = new Map();
  /** Values the server refused, by step key. */
  private refused = new Map<string, Problem>();
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waitingSince: number | null = null;
  private failure: Extract<SaveState, { kind: "failed" }> | null = null;
  private failures = 0;
  private locked: string | null = null;

  constructor(private readonly api: WorkspaceApi, saved: SavedHunt, recovered: Recovered | null = null) {
    const fresh: Draft = { hunt: saved.hunt, stops: saved.stops.map((s) => s.value) };
    const merged = recovered ? mergeServer(recovered.base, recovered.draft, saved) : null;
    const draft = merged?.draft ?? fresh;
    this.state = {
      draft, saved, selectedId: draft.stops[0]?.id ?? null, canUndo: false, save: { kind: "saved" }, problems: [],
      conflicts: merged?.conflicts ?? [], notice: null,
    };
    this.refresh({});
    if (recovered && this.state.save.kind !== "saved") {
      this.refresh({ notice: RECOVERED_NOTICE });
      this.schedule();
    }
  }

  readonly getState = (): WorkspaceState => this.state;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Whether leaving now could lose something. */
  hasUnsaved(): boolean {
    return this.state.save.kind !== "saved" && this.steps().length + this.state.conflicts.length > 0;
  }

  edit(change: (draft: Draft) => Draft, { group, select }: EditOptions = {}): void {
    if (this.locked !== null) return;
    const { draft, selectedId } = this.state;
    const next = change(draft);
    if (next !== draft) {
      const now = Date.now();
      const continues = group !== undefined && group === this.lastEdit.group && now - this.lastEdit.at < GROUP_GAP_MS;
      if (!continues) this.past = [...this.past, { draft, selectedId }].slice(-MAX_UNDO);
      this.lastEdit = { group, at: now };
    }
    this.refresh({ draft: next, ...(select !== undefined ? { selectedId: select } : {}) });
    if (next !== draft) this.schedule();
  }

  select(id: string): void {
    this.refresh({ selectedId: id });
  }

  undo(): void {
    const previous = this.past.at(-1);
    if (!previous || this.locked !== null) return;
    this.past = this.past.slice(0, -1);
    this.lastEdit = { group: undefined, at: 0 };
    this.refresh(previous);
    this.schedule();
  }

  dismissNotice(): void {
    this.refresh({ notice: null });
  }

  /** Settles a conflict: keep this tab's version (it is saved over theirs) or take theirs. */
  resolve(key: string, keep: "mine" | "theirs"): void {
    const conflict = this.state.conflicts.find((c) => c.key === key);
    if (!conflict) return;
    const draft = keep === "mine" ? this.state.draft : withTheirs(this.state.draft, conflict);
    if (keep === "theirs") this.past = [];
    this.refresh({ draft, conflicts: this.state.conflicts.filter((c) => c.key !== key) });
    this.schedule(0);
  }

  /** "Try again": also resends anything the server refused. */
  retry(): Promise<void> {
    this.refused = new Map();
    this.failures = 0;
    return this.flush();
  }

  /** Save now, without waiting for a pause. Settles when there is nothing more to send. */
  async flush(): Promise<void> {
    this.clearTimer();
    // A loop: another caller may have started the next save by the time this one wakes up.
    while (this.running) await this.running;
    if (this.locked !== null || this.sendable().length === 0) return;
    this.failure = null;
    this.running = this.save().finally(() => {
      this.running = null;
      this.refresh({});
      if (this.failure === null && this.sendable().length > 0) this.schedule();
    });
    this.refresh({});
    return this.running;
  }

  // ── Saving ──────────────────────────────────────────────────

  private async save(): Promise<void> {
    let target = this.state.draft;
    for (let merges = 0; ; ) {
      const step = this.sendable(target)[0];
      if (!step) return;
      const result = await this.send(target, step);
      if (result.ok) {
        this.failures = 0;
        this.refresh({ saved: result.value });
        continue;
      }
      if (result.kind === "stale") {
        merges += 1;
        if (merges > MAX_MERGES_PER_SAVE || !(await this.merge())) {
          if (this.failure === null && this.locked === null) this.fail("This hunt keeps changing somewhere else.", true);
          return;
        }
        target = this.state.draft;
        continue;
      }
      if (!this.handleFailure(result, step)) return;
    }
  }

  private async send(target: Draft, step: SaveStep): Promise<ApiResult<SavedHunt>> {
    return sendStep(this.api, this.rows, this.state.saved, target.hunt, step);
  }

  /** Whether the save may go on with its other steps. */
  private handleFailure(result: Extract<ApiResult<unknown>, { ok: false }>, step: SaveStep): boolean {
    if (result.kind === "refused") {
      const stopId = step.kind === "part" || step.kind === "create" ? step.stop.id : step.kind === "remove" ? step.stop.value.id : null;
      const part = step.kind === "part" ? step.part : null;
      this.refused = new Map(this.refused).set(step.key, { key: step.key, stopId, part, value: step.value, message: result.message });
      return true;
    }
    if (result.kind === "locked") this.locked = result.message;
    else this.fail(result.kind === "signed-out" ? "You're signed out. Sign in again in another tab, then try again." : result.message, result.kind === "unreachable");
    return false;
  }

  private fail(message: string, retrying: boolean): void {
    this.failure = { kind: "failed", message, retrying };
    this.refresh({});
    if (!retrying) return;
    const delay = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)];
    this.failures += 1;
    this.schedule(delay);
  }

  /** Loads the server's version and brings it in. False when that didn't work. */
  private async merge(): Promise<boolean> {
    const loaded = await this.api.load();
    if (!loaded.ok) {
      if (loaded.kind === "locked") this.locked = loaded.message;
      else this.fail(loaded.message, loaded.kind !== "signed-out");
      return false;
    }
    const server = loaded.value;
    const { draft, conflicts, tookTheirs } = mergeServer(this.state.saved, this.state.draft, server, this.state.conflicts);
    // Undoing past someone else's change would quietly put the old text back over theirs.
    if (tookTheirs) this.past = [];
    const selectedId = draft.stops.some((s) => s.id === this.state.selectedId) ? this.state.selectedId : (draft.stops[0]?.id ?? null);
    this.refresh({ saved: server, draft, conflicts, selectedId, ...(tookTheirs ? { notice: MERGED_NOTICE } : {}) });
    if (server.status === "draft" && server.canBuild) return true;
    this.locked = server.canBuild ? "This hunt has been submitted, so it can't be edited here." : "You don't have hunt building access right now.";
    return false;
  }

  // ── Plumbing ────────────────────────────────────────────────

  private steps(draft = this.state.draft): SaveStep[] {
    return pendingSteps(this.state.saved, draft, this.state.conflicts);
  }

  private problemsIn(steps: readonly SaveStep[]): Problem[] {
    const local = localProblems(steps);
    const seen = new Set(local.map((p) => p.key));
    const refused = steps.flatMap((s) => {
      const problem = this.refused.get(s.key);
      return problem && problem.value === s.value && !seen.has(s.key) ? [problem] : [];
    });
    return [...local, ...refused];
  }

  private sendable(draft = this.state.draft): SaveStep[] {
    const steps = this.steps(draft);
    const stuck = new Set(this.problemsIn(steps).map((p) => p.key));
    return steps.filter((s) => !stuck.has(s.key));
  }

  private saveState(steps: readonly SaveStep[], problems: readonly Problem[], conflicts: readonly Conflict[]): SaveState {
    if (this.locked !== null) return { kind: "locked", message: this.locked };
    if (this.failure && steps.length > 0) return this.failure;
    if (this.running) return { kind: "saving" };
    if (steps.length > problems.length) return { kind: "pending" };
    return problems.length + conflicts.length > 0 ? { kind: "blocked" } : { kind: "saved" };
  }

  private refresh(change: Partial<WorkspaceState>): void {
    this.state = { ...this.state, ...change };
    const steps = this.steps();
    const problems = this.problemsIn(steps);
    this.state = {
      ...this.state,
      problems,
      canUndo: this.past.length > 0 && this.locked === null,
      save: this.saveState(steps, problems, this.state.conflicts),
    };
    this.listeners.forEach((notify) => notify());
  }

  private schedule(delay = SAVE_DELAY_MS): void {
    const now = Date.now();
    this.waitingSince ??= now;
    if (this.timer) clearTimeout(this.timer);
    // While the server can't be reached, typing must not shorten the wait to the next try.
    const wait = this.failure ? Math.max(delay, RETRY_DELAYS_MS[0]) : Math.min(delay, Math.max(0, this.waitingSince + SAVE_MAX_WAIT_MS - now));
    this.timer = setTimeout(() => void this.flush(), wait);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.waitingSince = null;
  }
}

function withTheirs(draft: Draft, conflict: Conflict): Draft {
  if (conflict.stopId === null) return { ...draft, hunt: { ...draft.hunt, [conflict.part]: conflict.theirs } };
  const { stopId, part, theirs } = conflict;
  return { ...draft, stops: draft.stops.map((s) => (s.id === stopId ? { ...s, [part as PartName]: theirs } : s)) };
}
