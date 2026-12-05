"use client";

import { useState } from "react";
import { Clock, CheckCircle2, XCircle } from "lucide-react";

interface ReviewStatusNoticeProps {
  status: string;
  reviewStatus?: string | null;
  reason?: string | null;
  busy?: boolean;
  onAppeal?: (note: string) => Promise<void> | void;
}

/**
 * Where a published hunt stands in publish review (migration 073), shown to
 * its creator. Drafts and never-submitted hunts show nothing.
 */
export function ReviewStatusNotice({ status, reviewStatus, reason, busy = false, onAppeal }: ReviewStatusNoticeProps) {
  const [appealing, setAppealing] = useState(false);
  const [appealNote, setAppealNote] = useState("");
  if (status === "draft" || !reviewStatus || reviewStatus === "not_submitted") return null;

  if (reviewStatus === "pending") {
    return (
      <div role="status" className="mb-4 flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
        <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Waiting for review.</strong> You and students on your class rosters can play it now
          from its link. It will appear in Discover once a reviewer approves it, and you&apos;ll get a
          notification either way.
        </p>
      </div>
    );
  }

  if (reviewStatus === "rejected") {
    return (
      <div role="status" className="mb-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="flex-1">
          <p>
            <strong>Not approved.</strong> Until a reviewer approves it, only you can open it: it
            isn&apos;t listed publicly, and your students can&apos;t play it.
          </p>
          {reason && <p className="mt-1 break-words">Reviewer note: {reason}</p>}
          <p className="mt-1">To resubmit, unpublish it, make your changes, and submit it for review again.</p>
          {onAppeal && !appealing && (
            <button
              type="button"
              onClick={() => setAppealing(true)}
              disabled={busy}
              className="mt-2 rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50"
            >
              Ask for another look
            </button>
          )}
          {onAppeal && appealing && (
            <div className="mt-2 space-y-2">
              <label htmlFor="hunt-appeal-note" className="block text-xs font-medium text-red-900">
                Note for reviewers (optional)
              </label>
              <textarea
                id="hunt-appeal-note"
                value={appealNote}
                onChange={(e) => setAppealNote(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Explain why the hunt or stop is safe and ready to review again."
                className="w-full rounded-md border border-red-300 bg-white p-2 text-xs text-gray-900"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await onAppeal(appealNote);
                    setAppealing(false);
                    setAppealNote("");
                  }}
                  className="rounded-md bg-red-700 px-3 py-1 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
                >
                  {busy ? "Sending..." : "Send request"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setAppealing(false)}
                  className="rounded-md border border-red-300 bg-white px-3 py-1 text-xs text-red-800 hover:bg-red-100"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div role="status" className="mb-4 flex items-start gap-2 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p>
        <strong>Approved and listed in Discover.</strong> Changing its text or stops sends it back for review.
      </p>
    </div>
  );
}
