"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { m } from "framer-motion";
import { backdrop, dialog } from "@/lib/motion";
import { PUBLISH_CHECKLIST, PUBLISH_RESPONSIBILITY_LINE } from "@/lib/hunts/safety-checklists";
import { CREATOR_GUIDELINES_PATH, TERMS_CREATOR_ANCHOR, TERMS_PATH } from "@/lib/constants/legal";

interface PublishSafetyCheckProps {
  busy?: boolean;
  /** Called with the ids of every ticked item (all of PUBLISH_CHECKLIST). */
  onConfirm: (checks: string[]) => void;
  onCancel: () => void;
}

const TERMS_LINK_TEXT = "Terms of Use";

/** The responsibility line, with "Terms of Use" linked to the creator rules. */
function ResponsibilityLine() {
  const at = PUBLISH_RESPONSIBILITY_LINE.indexOf(TERMS_LINK_TEXT);
  if (at < 0) return <>{PUBLISH_RESPONSIBILITY_LINE}</>;
  return (
    <>
      {PUBLISH_RESPONSIBILITY_LINE.slice(0, at)}
      <Link href={`${TERMS_PATH}${TERMS_CREATOR_ANCHOR}`} className="font-medium text-brand underline">
        {TERMS_LINK_TEXT}
      </Link>
      {PUBLISH_RESPONSIBILITY_LINE.slice(at + TERMS_LINK_TEXT.length)}
    </>
  );
}

/**
 * The creator's publish checklist (plan 7.3, decision D12). Each item is its
 * own checkbox, and Submit stays disabled until every one is ticked. The
 * publish route checks the same list and records it (hunt_safety_checks).
 */
export function PublishSafetyCheck({ busy = false, onConfirm, onCancel }: PublishSafetyCheckProps) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const baseId = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const allTicked = PUBLISH_CHECKLIST.every((item) => ticked.has(item.id));

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const toggle = (id: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <m.div
      variants={backdrop}
      initial="hidden"
      animate="visible"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-safety-title"
    >
      <m.div variants={dialog} className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl">
        <div className="overflow-y-auto p-6 pb-3">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck aria-hidden="true" className="h-6 w-6 shrink-0 text-brand" />
            <h2 id="publish-safety-title" className="text-lg font-bold text-gray-900">
              Before you submit
            </h2>
          </div>
          <p className="mb-3 text-sm text-gray-600">
            Players will walk to every stop. A reviewer reads your hunt and looks at the map, but
            nobody from Findamine visits your stops. Tick each box to confirm it is true.{" "}
            <Link href={CREATOR_GUIDELINES_PATH} className="font-medium text-brand underline">
              Read the creator guidelines
            </Link>
          </p>
          <ul className="space-y-2">
            {PUBLISH_CHECKLIST.map((item, index) => {
              const id = `${baseId}-${item.id}`;
              return (
                <li key={item.id}>
                  <label
                    htmlFor={id}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3"
                  >
                    <input
                      ref={index === 0 ? firstRef : undefined}
                      id={id}
                      type="checkbox"
                      checked={ticked.has(item.id)}
                      onChange={(e) => toggle(item.id, e.target.checked)}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-sky-600"
                    />
                    <span className="text-sm text-gray-800">{item.text}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="border-t border-gray-100 p-6 pt-3">
          <p className="mb-3 text-sm font-medium text-gray-800">
            <ResponsibilityLine />
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-11 rounded-md border border-gray-300 px-4 text-sm text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onConfirm(PUBLISH_CHECKLIST.map((item) => item.id).filter((id) => ticked.has(id)))}
              disabled={!allTicked || busy}
              className="min-h-11 rounded-md bg-sky-600 px-4 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"
            >
              Submit for review
            </button>
          </div>
        </div>
      </m.div>
    </m.div>
  );
}
