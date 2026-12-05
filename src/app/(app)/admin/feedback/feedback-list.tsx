"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  FEEDBACK_KINDS,
  FEEDBACK_KIND_LABELS,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABELS,
  FEEDBACK_TOPICS,
  FEEDBACK_TOPIC_LABELS,
  type FeedbackTopic,
  isFeedbackKind,
  type FeedbackKind,
  type FeedbackStatus,
} from "@/lib/feedback/app-feedback";

interface FeedbackItem {
  id: string;
  kind: string;
  message: string | null;
  rating: number | null;
  hunt_id: string | null;
  user_id: string | null;
  contact_ok: boolean;
  is_safety: boolean;
  contact_email?: string | null;
  context: {
    path?: string | null;
    platform?: string;
    in_app?: boolean;
    app_version?: string | null;
    user_agent?: string | null;
    commit?: string | null;
    role?: string | null;
    topics?: string[];
  } | null;
  status: string;
  admin_note: string | null;
  reviewed_at: string | null;
  created_at: string;
}

type LoadState = "loading" | "ready" | "forbidden" | "error" | "not_ready";

const buttonBase = "rounded-md px-3 py-1 text-xs font-medium disabled:opacity-50";
const plainButton = `${buttonBase} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;
const selectClass = "rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900";

const STATUS_BADGE: Record<string, string> = {
  new: "bg-amber-100 text-amber-800",
  seen: "bg-sky-100 text-sky-800",
  fixed: "bg-green-100 text-green-800",
};

function kindLabel(kind: string): string {
  return isFeedbackKind(kind) ? FEEDBACK_KIND_LABELS[kind] : kind;
}

function whereLabel(ctx: FeedbackItem["context"]): string {
  if (!ctx) return "";
  const where = ctx.platform && ctx.platform !== "web" ? `App (${ctx.platform})` : ctx.in_app ? "App" : "Browser";
  return [where, ctx.app_version, ctx.commit ? `build ${ctx.commit}` : null, ctx.role ? `role ${ctx.role}` : null]
    .filter(Boolean)
    .join(" · ");
}

export default function FeedbackList({
  initialType,
  initialStatus,
}: {
  initialType: FeedbackKind | "";
  initialStatus: FeedbackStatus | "";
}) {
  const [type, setType] = useState<FeedbackKind | "">(initialType);
  const [status, setStatus] = useState<FeedbackStatus | "">(initialStatus);
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    setError(null);
    const params = new URLSearchParams();
    if (type) params.set("type", type);
    if (status) params.set("status", status);
    try {
      const res = await fetch(`/api/v1/admin/app-feedback?${params.toString()}`);
      if (res.status === 401 || res.status === 403) {
        setState("forbidden");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { items?: FeedbackItem[]; table_ready?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error || `Could not load feedback (${res.status}).`);
        setState("error");
        return;
      }
      if (data.table_ready === false) {
        setState("not_ready");
        return;
      }
      setItems(data.items ?? []);
      setState("ready");
    } catch {
      setError("Could not load feedback. Check your connection and reload.");
      setState("error");
    }
  }, [type, status]);

  useEffect(() => {
    load();
  }, [load]);

  async function setItemStatus(id: string, next: FeedbackStatus) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/app-feedback/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(`Not updated: ${data.error || `request failed (${res.status})`}`);
        return;
      }
      setItems((prev) =>
        status && status !== next ? prev.filter((i) => i.id !== id) : prev.map((i) => (i.id === id ? { ...i, status: next } : i))
      );
    } catch {
      setError("Not updated. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          Type
          <select className={selectClass} value={type} onChange={(e) => setType(e.target.value as FeedbackKind | "")}>
            <option value="">All</option>
            {FEEDBACK_KINDS.map((k) => (
              <option key={k} value={k}>
                {FEEDBACK_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          Status
          <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as FeedbackStatus | "")}>
            <option value="">All</option>
            {FEEDBACK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {FEEDBACK_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={plainButton} onClick={load}>
          Refresh
        </button>
      </div>

      {error && (
        <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}

      {state === "loading" && <p className="text-sm text-gray-500">Loading...</p>}
      {state === "forbidden" && <p className="text-sm text-gray-700">App feedback is for admin accounts only.</p>}
      {state === "not_ready" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          The feedback table isn&apos;t set up yet. Apply migration 095_app_feedback.sql, then reload.
        </div>
      )}
      {state === "ready" && items.length === 0 && <p className="text-sm text-gray-500">Nothing here.</p>}

      {state === "ready" && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-gray-900">{kindLabel(item.kind)}</span>
                {item.is_safety && <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-800">Safety concern</span>}
                {item.rating != null && <span aria-label={item.rating > 0 ? "Thumbs up" : "Thumbs down"}>{item.rating > 0 ? "👍" : "👎"}</span>}
                <span className={`rounded-full px-2 py-0.5 font-medium ${STATUS_BADGE[item.status] ?? "bg-gray-100 text-gray-700"}`}>
                  {FEEDBACK_STATUS_LABELS[item.status as FeedbackStatus] ?? item.status}
                </span>
                {item.contact_ok && <span className="rounded-full bg-purple-100 px-2 py-0.5 font-medium text-purple-800">OK to contact</span>}
                <span className="text-gray-500">{new Date(item.created_at).toLocaleString()}</span>
              </div>
              {item.message && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-900">{item.message}</p>}
              {Array.isArray(item.context?.topics) && item.context.topics.some((topic) => (FEEDBACK_TOPICS as readonly string[]).includes(topic)) && (
                <p className="mt-2 text-xs text-gray-600">About: {item.context.topics.filter((topic) => (FEEDBACK_TOPICS as readonly string[]).includes(topic)).map((topic) => FEEDBACK_TOPIC_LABELS[topic as FeedbackTopic]).join(", ")}</p>
              )}
              <p className="mt-2 text-xs text-gray-500 break-words">
                {item.context?.path && <span className="font-mono">{item.context.path}</span>}
                {item.context?.path && " · "}
                {whereLabel(item.context)}
                {item.hunt_id && (
                  <>
                    {" · "}
                    <Link href={`/browse/${item.hunt_id}`} className="text-brand hover:underline">
                      hunt
                    </Link>
                  </>
                )}
                {item.contact_ok && item.contact_email && (
                  <>
                    {" · "}
                    <a href={`mailto:${item.contact_email}`} className="text-brand hover:underline">
                      {item.contact_email}
                    </a>
                  </>
                )}
              </p>
              {item.context?.user_agent && (
                <details className="mt-1 text-xs text-gray-500">
                  <summary className="cursor-pointer">Device details</summary>
                  <p className="mt-1 break-all font-mono">{item.context.user_agent}</p>
                </details>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {FEEDBACK_STATUSES.filter((s) => s !== item.status).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={plainButton}
                    disabled={busyId === item.id}
                    onClick={() => setItemStatus(item.id, s)}
                  >
                    Mark {FEEDBACK_STATUS_LABELS[s].toLowerCase()}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
