"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { STOP_SAFETY_LABELS, isStopSafetyCategory } from "@/lib/safety/stop-reports";
import {
  REMOVAL_REASON_LABELS,
  REMOVAL_RELATIONSHIP_LABELS,
  idFromLink,
  isRemovalReason,
  isRemovalRelationship,
} from "@/lib/safety/removal-requests";
import type {
  HeldStopItem,
  QueueReport,
  QueueStop,
  RemovalRequestItem,
  ReportedStopItem,
  SafetyFeedbackItem,
  SafetyQueue as Queue,
  StopAction,
} from "@/lib/safety/safety-queue";

type LoadState = "loading" | "ready" | "forbidden" | "error";

const HOLD_REASON_LABEL: Record<string, string> = {
  unsafe_reports: "Reported by players",
  removal_request: "Removal request",
  admin: "Hidden by an admin",
};

const buttonBase = "rounded-md px-3 py-1 text-xs font-medium disabled:opacity-50";
const primaryButton = `${buttonBase} bg-gray-900 text-white hover:bg-gray-700`;
const greenButton = `${buttonBase} bg-green-600 text-white hover:bg-green-700`;
const redButton = `${buttonBase} bg-red-600 text-white hover:bg-red-700`;
const plainButton = `${buttonBase} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;

const reportLabel = (reason: string) => (isStopSafetyCategory(reason) ? STOP_SAFETY_LABELS[reason] : reason);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "");

/** Where the stop is and which hunt it's in. */
function StopHeading({ stop }: { stop: QueueStop }) {
  const place = [stop.place_name, stop.place_address].filter(Boolean).join(", ");
  return (
    <div className="min-w-0">
      <p className="text-sm font-medium text-gray-900">
        {stop.stop_number ? `Stop ${stop.stop_number}` : "Stop"}
        {stop.hunt_id ? (
          <>
            {" in "}
            <Link href={`/browse/${stop.hunt_id}`} className="text-brand hover:underline">
              {stop.hunt_title || "untitled hunt"}
            </Link>
          </>
        ) : null}
        {stop.deleted && <span className="ml-2 text-xs text-gray-500">(deleted by the creator)</span>}
      </p>
      {place && <p className="text-sm text-gray-700 break-words">{place}</p>}
      {stop.latitude != null && stop.longitude != null && (
        <a
          href={`https://www.google.com/maps?q=${stop.latitude},${stop.longitude}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-brand hover:underline"
        >
          Open the map
        </a>
      )}
      <p className="text-[11px] text-gray-400 mt-0.5 font-mono break-all">{stop.find_id}</p>
    </div>
  );
}

/** The players' reports. No reporter names: the count of different players is what matters here. */
function ReportList({ reports }: { reports: QueueReport[] }) {
  if (reports.length === 0) return <p className="mt-2 text-sm text-gray-500">No open reports.</p>;
  return (
    <ul className="mt-2 space-y-2">
      {reports.map((r) => (
        <li key={r.id} className="rounded-md border border-gray-100 bg-gray-50 p-2">
          <p className="text-sm text-gray-900">
            {reportLabel(r.reason)}
            {r.status !== "pending" && <span className="ml-2 text-xs text-gray-500">({r.status})</span>}
          </p>
          {r.details && <p className="text-sm text-gray-700 break-words whitespace-pre-line">{r.details}</p>}
          {r.content_snapshot && (
            <p className="mt-1 text-xs text-gray-500 break-words">Clue at the time: {r.content_snapshot}</p>
          )}
          <p className="text-xs text-gray-500">{when(r.created_at)}</p>
        </li>
      ))}
    </ul>
  );
}

function NoteField({ id, value, onChange, label }: { id: string; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="mt-3">
      <label htmlFor={id} className="block text-xs font-medium text-gray-600">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={1000}
        rows={2}
        className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm"
      />
    </div>
  );
}

export default function SafetyQueue() {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [stopIds, setStopIds] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/admin/safety");
      if (res.status === 401 || res.status === 403) {
        setState("forbidden");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || `Could not load the queue (${res.status}).`);
        setState("error");
        return;
      }
      setQueue(data as Queue);
      setState("ready");
    } catch {
      setError("Could not load the queue. Check your connection and reload.");
      setState("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const note = (key: string) => notes[key] ?? "";
  const setNote = (key: string) => (value: string) => setNotes((prev) => ({ ...prev, [key]: value }));

  async function post(key: string, url: string, body: Record<string, unknown>) {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(`Not saved: ${data.error || `request failed (${res.status})`}`);
        return;
      }
      setNotes((prev) => ({ ...prev, [key]: "" }));
      await load();
    } catch {
      setError("Not saved: network error.");
    } finally {
      setBusy(null);
    }
  }

  const stopAction = (findId: string, action: StopAction, extra: Record<string, unknown> = {}) =>
    post(findId, `/api/v1/admin/safety/stops/${findId}`, { action, note: note(findId) || undefined, ...extra });

  const requestAction = (request: RemovalRequestItem, status: "actioned" | "dismissed") =>
    post(request.id, `/api/v1/admin/safety/removal-requests/${request.id}`, {
      status,
      note: note(request.id) || undefined,
    });

  const hideForRequest = (request: RemovalRequestItem, findId: string) =>
    post(request.id, `/api/v1/admin/safety/stops/${findId}`, {
      action: "hide",
      removal_request_id: request.id,
      note: note(request.id) || undefined,
    });

  if (state === "loading") {
    return (
      <div className="fm-shimmer space-y-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="h-20 bg-gray-100 rounded-lg" />
        ))}
      </div>
    );
  }
  if (state === "forbidden") {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
        The stop safety queue is for admin accounts only.
      </div>
    );
  }

  const held: HeldStopItem[] = queue?.held ?? [];
  const reported: ReportedStopItem[] = queue?.reported ?? [];
  const requests: RemovalRequestItem[] = queue?.removal_requests ?? [];
  const safetyFeedback: SafetyFeedbackItem[] = queue?.safety_feedback ?? [];

  const feedbackAction = (id: string, status: "seen" | "fixed") =>
    post(id, `/api/v1/admin/app-feedback/${id}`, { status });

  return (
    <div className="space-y-8">
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <section aria-labelledby="removal-heading">
        <h2 id="removal-heading" className="text-base font-semibold text-gray-900 mb-2">
          Removal requests ({requests.length})
        </h2>
        {requests.length === 0 ? (
          <p className="text-sm text-gray-500">No open removal requests.</p>
        ) : (
          <div className="space-y-3">
            {requests.map((r) => (
              <div
                key={r.id}
                className={`rounded-lg border bg-white p-4 ${r.overdue ? "border-red-300" : "border-gray-200"}`}
              >
                <p className="text-sm font-medium text-gray-900">
                  {isRemovalReason(r.reason) ? REMOVAL_REASON_LABELS[r.reason] : r.reason}
                </p>
                <p className={`text-xs ${r.overdue ? "font-semibold text-red-700" : "text-gray-600"}`}>
                  Hide by {when(r.respond_by)}
                  {r.overdue && " (past due)"}
                </p>
                <p className="mt-1 text-sm text-gray-700 break-words whitespace-pre-line">{r.place_description}</p>
                {r.hunt_id && (
                  <p className="text-sm">
                    <Link href={`/browse/${r.hunt_id}`} className="text-brand hover:underline">
                      {r.hunt_title || "The linked hunt"}
                    </Link>
                    {r.find_id ? (r.stop_held ? " (the stop is hidden now)" : " (a stop is linked)") : " (no stop linked)"}
                  </p>
                )}
                {r.details && <p className="mt-1 text-sm text-gray-700 break-words whitespace-pre-line">{r.details}</p>}
                <p className="mt-1 text-xs text-gray-600">
                  From {r.requester_name} ({isRemovalRelationship(r.relationship) ? REMOVAL_RELATIONSHIP_LABELS[r.relationship] : r.relationship}){" "}
                  <a href={`mailto:${r.requester_email}`} className="text-brand hover:underline">
                    {r.requester_email}
                  </a>
                </p>
                <p className="text-xs text-gray-500">Sent {when(r.created_at)}</p>
                <NoteField
                  id={`note-${r.id}`}
                  label="Note (saved with the request, never shown to the creator)"
                  value={note(r.id)}
                  onChange={setNote(r.id)}
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  {r.find_id && !r.stop_held && (
                    <button type="button" onClick={() => hideForRequest(r, r.find_id as string)} disabled={busy === r.id} className={primaryButton}>
                      Hide the stop
                    </button>
                  )}
                  <button type="button" onClick={() => requestAction(r, "actioned")} disabled={busy === r.id} className={greenButton}>
                    Mark done
                  </button>
                  <button
                    type="button"
                    onClick={() => requestAction(r, "dismissed")}
                    disabled={busy === r.id || !note(r.id).trim()}
                    title="Add a note saying why no action is needed"
                    className={redButton}
                  >
                    Dismiss
                  </button>
                </div>
                {!r.find_id && (
                  <div className="mt-3">
                    <label htmlFor={`stop-${r.id}`} className="block text-xs font-medium text-gray-600">
                      No stop is linked. Find it from the description, then paste its stop id here to hide it.
                    </label>
                    <div className="mt-1 flex flex-wrap gap-2">
                      <input
                        id={`stop-${r.id}`}
                        value={stopIds[r.id] ?? ""}
                        onChange={(e) => setStopIds((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const findId = idFromLink(stopIds[r.id] ?? "");
                          if (findId) hideForRequest(r, findId);
                          else setError("That doesn't look like a stop id.");
                        }}
                        disabled={busy === r.id || !(stopIds[r.id] ?? "").trim()}
                        className={primaryButton}
                      >
                        Hide this stop
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="held-heading">
        <h2 id="held-heading" className="text-base font-semibold text-gray-900 mb-2">
          Hidden stops ({held.length})
        </h2>
        {held.length === 0 ? (
          <p className="text-sm text-gray-500">No stops are hidden.</p>
        ) : (
          <div className="space-y-3">
            {held.map((item) => (
              <div key={item.find_id} className="rounded-lg border border-gray-200 bg-white p-4">
                <StopHeading stop={item} />
                <p className="mt-1 text-xs text-gray-600">
                  {HOLD_REASON_LABEL[item.hold.reason] ?? item.hold.reason} · hidden {when(item.hold.held_at)} ·{" "}
                  {item.reporter_count} {item.reporter_count === 1 ? "player" : "players"} reported it
                </p>
                {item.hold.appealed_at && (
                  <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <p className="font-semibold">Creator asked for another look ({when(item.hold.appealed_at)})</p>
                    {item.hold.appeal_note && <p className="mt-0.5 break-words">{item.hold.appeal_note}</p>}
                  </div>
                )}
                <ReportList reports={item.reports} />
                <NoteField
                  id={`note-${item.find_id}`}
                  label="Note (needed to show the stop again)"
                  value={note(item.find_id)}
                  onChange={setNote(item.find_id)}
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => stopAction(item.find_id, "release")}
                    disabled={busy === item.find_id || !note(item.find_id).trim()}
                    title="The stop is safe. Players get it again."
                    className={greenButton}
                  >
                    Show to players again
                  </button>
                  {item.pending_reports > 0 && (
                    <button
                      type="button"
                      onClick={() => stopAction(item.find_id, "keep_hidden")}
                      disabled={busy === item.find_id}
                      title="Keep it hidden and close the open reports"
                      className={plainButton}
                    >
                      Keep hidden
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="safety-feedback-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id="safety-feedback-heading" className="text-base font-semibold text-gray-900">
            Safety feedback ({safetyFeedback.length})
          </h2>
          <Link href="/admin/feedback" className="text-xs text-brand hover:underline">
            All app feedback
          </Link>
        </div>
        {safetyFeedback.length === 0 ? (
          <p className="text-sm text-gray-500">No open safety feedback.</p>
        ) : (
          <div className="space-y-3">
            {safetyFeedback.map((fb) => (
              <div key={fb.id} className="rounded-lg border border-amber-200 bg-white p-4">
                <p className="text-xs font-medium text-amber-900">
                  {fb.kind} · {fb.status} · {when(fb.created_at)}
                  {typeof fb.context?.path === "string" ? ` · ${fb.context.path}` : ""}
                </p>
                {fb.message && <p className="mt-1 text-sm text-gray-800 break-words whitespace-pre-line">{fb.message}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {fb.status === "new" && (
                    <button
                      type="button"
                      onClick={() => feedbackAction(fb.id, "seen")}
                      disabled={busy === fb.id}
                      className={plainButton}
                    >
                      Mark seen
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => feedbackAction(fb.id, "fixed")}
                    disabled={busy === fb.id}
                    className={greenButton}
                  >
                    Mark fixed
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="reported-heading">
        <h2 id="reported-heading" className="text-base font-semibold text-gray-900 mb-2">
          Reported stops ({reported.length})
        </h2>
        {reported.length === 0 ? (
          <p className="text-sm text-gray-500">No open stop safety reports.</p>
        ) : (
          <div className="space-y-3">
            {reported.map((item) => (
              <div key={item.find_id} className="rounded-lg border border-gray-200 bg-white p-4">
                <StopHeading stop={item} />
                <p className="mt-1 text-xs text-gray-600">
                  {item.reporter_count} {item.reporter_count === 1 ? "player" : "players"} reported it
                </p>
                <ReportList reports={item.reports} />
                <NoteField id={`note-${item.find_id}`} label="Note (optional)" value={note(item.find_id)} onChange={setNote(item.find_id)} />
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => stopAction(item.find_id, "hide")}
                    disabled={busy === item.find_id}
                    title="Players stop getting this stop. The creator is told."
                    className={primaryButton}
                  >
                    Hide the stop
                  </button>
                  <button
                    type="button"
                    onClick={() => stopAction(item.find_id, "resolve_reports")}
                    disabled={busy === item.find_id}
                    title="The reports were right and have been dealt with"
                    className={greenButton}
                  >
                    Mark actioned
                  </button>
                  <button
                    type="button"
                    onClick={() => stopAction(item.find_id, "dismiss_reports")}
                    disabled={busy === item.find_id}
                    title="No action needed"
                    className={redButton}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
