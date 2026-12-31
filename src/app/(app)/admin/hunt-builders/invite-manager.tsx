"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { errorClass, inputClass, plainButton, requestJson } from "./request";

interface Invite {
  id: string;
  label: string | null;
  max_uses: number;
  use_count: number;
  expires_at: string;
  created_at: string;
  status: "active" | "expired" | "used_up" | "revoked";
  creator: { display_name: string | null } | null;
}

interface NewInvite {
  invite: Invite;
  code: string;
  path: string;
}

const LIST_URL = "/api/v1/admin/hunt-invites";
const STATUS: Record<Invite["status"], { label: string; className: string }> = {
  active: { label: "Active", className: "bg-green-100 text-green-800" },
  expired: { label: "Expired", className: "bg-gray-100 text-gray-700" },
  used_up: { label: "Used up", className: "bg-gray-100 text-gray-700" },
  revoked: { label: "Canceled", className: "bg-red-100 text-red-800" },
};
const EMPTY_FORM = { label: "", uses: "1", days: "30" };

export default function InviteManager() {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [created, setCreated] = useState<NewInvite | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await requestJson<{ invites: Invite[] }>(LIST_URL);
    if (result.ok) setInvites(result.data.invites);
    else setError(result.error);
  }, []);

  useEffect(() => {
    let cancelled = false;
    requestJson<{ invites: Invite[] }>(LIST_URL).then((result) => {
      if (cancelled) return;
      if (result.ok) setInvites(result.data.invites);
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await requestJson<NewInvite>(LIST_URL, "POST", {
      label: form.label,
      max_uses: Number(form.uses),
      expires_in_days: Number(form.days),
    });
    if (result.ok) {
      setCreated(result.data);
      setForm(EMPTY_FORM);
      await load();
    } else {
      setError(result.error);
    }
    setBusy(false);
  }

  async function cancel(invite: Invite) {
    if (!window.confirm("Cancel this invite? Its code stops working now. People who already used it keep their access.")) return;
    setBusy(true);
    setError("");
    const result = await requestJson<{ ok: true }>(`${LIST_URL}/${invite.id}`, "DELETE");
    if (result.ok) await load();
    else setError(result.error);
    setBusy(false);
  }

  return (
    <section aria-labelledby="invites-heading" className="mb-10">
      <h2 id="invites-heading" className="text-base font-semibold text-gray-900 mb-3">Invites</h2>

      <form onSubmit={create} className="mb-4 grid items-end gap-3 rounded-lg border border-gray-200 bg-white p-4 sm:grid-cols-[1fr_7rem_9rem_auto]">
        <label className="text-sm text-gray-700">
          Label (optional)
          <input
            className={`${inputClass} mt-1`}
            value={form.label}
            maxLength={80}
            placeholder="Who is it for?"
            onChange={(e) => setForm({ ...form, label: e.target.value })}
          />
        </label>
        <label className="text-sm text-gray-700">
          Uses
          <input
            className={`${inputClass} mt-1`}
            type="number"
            required
            min={1}
            max={500}
            value={form.uses}
            onChange={(e) => setForm({ ...form, uses: e.target.value })}
          />
        </label>
        <label className="text-sm text-gray-700">
          Expires in (days)
          <input
            className={`${inputClass} mt-1`}
            type="number"
            required
            min={1}
            max={365}
            value={form.days}
            onChange={(e) => setForm({ ...form, days: e.target.value })}
          />
        </label>
        <button type="submit" disabled={busy} className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">
          Create invite
        </button>
      </form>

      {error && <p role="alert" className={errorClass}>{error}</p>}
      {created && <CreatedInvite key={created.invite.id} created={created} onClose={() => setCreated(null)} />}

      {!invites && !error && <p className="text-sm text-gray-500">Loading...</p>}
      {invites?.length === 0 && <p className="text-sm text-gray-500">No invites yet.</p>}
      {!!invites?.length && (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
          {invites.map((invite) => (
            <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-gray-900">
                  {invite.label || "No label"}{" "}
                  <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[invite.status].className}`}>
                    {STATUS[invite.status].label}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-gray-600">
                  {invite.use_count} of {invite.max_uses} used · expires {new Date(invite.expires_at).toLocaleDateString()}
                  {invite.creator?.display_name ? ` · made by ${invite.creator.display_name}` : ""}
                </p>
              </div>
              {invite.status === "active" && (
                <button
                  type="button"
                  className={plainButton}
                  disabled={busy}
                  onClick={() => cancel(invite)}
                  aria-label={`Cancel invite ${invite.label || `made ${new Date(invite.created_at).toLocaleDateString()}`}`}
                >
                  Cancel invite
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The one time a code can be seen. */
function CreatedInvite({ created, onClose }: { created: NewInvite; onClose: () => void }) {
  const [note, setNote] = useState("");
  const link = `${window.location.origin}${created.path}`;

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNote(`${what} copied.`);
    } catch {
      setNote("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  return (
    <div role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">
      <p className="font-semibold">Invite created. Copy it now: you won&apos;t be able to see this code again.</p>
      <p className="mt-2 select-all font-mono text-lg tracking-wider">{created.code}</p>
      <p className="mt-1 select-all break-all font-mono text-xs">{link}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={plainButton} onClick={() => copy(created.code, "Code")}>Copy code</button>
        <button type="button" className={plainButton} onClick={() => copy(link, "Link")}>Copy link</button>
        <button type="button" className={plainButton} onClick={onClose}>Done</button>
        <span>{note}</span>
      </div>
    </div>
  );
}
