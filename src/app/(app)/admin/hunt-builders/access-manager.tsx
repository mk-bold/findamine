"use client";

import { useEffect, useState } from "react";
import type { BuilderGrantSource } from "@/lib/hunts/builder-rules";
import { errorClass, inputClass, plainButton, requestJson } from "./request";

interface Grant {
  source: BuilderGrantSource;
  granted_at: string;
  revoked_at: string | null;
}

interface Person {
  id: string;
  display_name: string | null;
  email: string | null;
  role: string;
  status: string;
  grant: Grant | null;
}

interface PeoplePage {
  people: Person[];
  total: number;
  page: number;
  page_size: number;
}

const URL_BASE = "/api/v1/admin/hunt-builders";
const SEARCH_DELAY_MS = 300;
const SOURCE_LABEL: Record<BuilderGrantSource, string> = {
  existing_creator: "already a creator",
  invite: "invite code",
  admin: "given by an admin",
  plan: "paid plan",
};

const nameOf = (person: Person) => person.display_name || person.email || "this person";
const hasAccess = (person: Person) => !!person.grant && !person.grant.revoked_at;

function accessLine({ grant }: Person): string {
  if (!grant) return "No access";
  if (grant.revoked_at) return `Access turned off ${new Date(grant.revoked_at).toLocaleDateString()}`;
  return `Can build since ${new Date(grant.granted_at).toLocaleDateString()} (${SOURCE_LABEL[grant.source] ?? grant.source})`;
}

export default function AccessManager() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PeoplePage | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const query = search.trim();

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(query ? { q: query } : { page: String(page) });
    const timer = setTimeout(async () => {
      const loaded = await requestJson<PeoplePage>(`${URL_BASE}?${params}`);
      if (cancelled) return;
      if (loaded.ok) {
        setResult(loaded.data);
        setError("");
      } else {
        setError(loaded.error);
      }
    }, query ? SEARCH_DELAY_MS : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, page]);

  async function change(person: Person) {
    const turningOff = hasAccess(person);
    if (
      turningOff &&
      !window.confirm(
        `Turn off hunt building for ${nameOf(person)}? They can still view, unpublish and delete their hunts, and published hunts stay playable.`
      )
    ) {
      return;
    }
    setBusyId(person.id);
    setError("");
    setNote("");
    const changed = await requestJson<{ grant: Grant }>(`${URL_BASE}/${person.id}`, turningOff ? "DELETE" : "PUT");
    if (changed.ok) {
      setResult((prev) =>
        prev && {
          ...prev,
          people: prev.people.map((p) => (p.id === person.id ? { ...p, grant: changed.data.grant } : p)),
        }
      );
      setNote(`${nameOf(person)} ${turningOff ? "can no longer" : "can now"} build hunts.`);
    } else {
      setError(changed.error);
    }
    setBusyId(null);
  }

  const pages = result ? Math.max(1, Math.ceil(result.total / result.page_size)) : 1;

  return (
    <section aria-labelledby="access-heading">
      <h2 id="access-heading" className="text-base font-semibold text-gray-900 mb-3">People</h2>
      <label className="mb-4 block max-w-sm text-sm text-gray-700">
        Find anyone by name or email
        <input
          type="search"
          className={`${inputClass} mt-1`}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </label>

      {error && <p role="alert" className={errorClass}>{error}</p>}
      <p role="status" className={note ? "mb-3 text-sm text-green-800" : "sr-only"}>{note}</p>

      {!result && !error && <p className="text-sm text-gray-500">Loading...</p>}
      {result?.people.length === 0 && (
        <p className="text-sm text-gray-500">{query ? "No adult accounts match." : "Nobody has been given access yet."}</p>
      )}
      {!!result?.people.length && (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
          {result.people.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-gray-900">{nameOf(person)}</p>
                <p className="mt-0.5 break-all text-xs text-gray-600">
                  {[person.email, person.role.replace(/_/g, " "), person.status !== "active" ? person.status : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="mt-0.5 text-xs text-gray-600">{accessLine(person)}</p>
              </div>
              <button
                type="button"
                className={plainButton}
                disabled={busyId !== null}
                onClick={() => change(person)}
                aria-label={`${hasAccess(person) ? "Turn off" : "Give"} access for ${nameOf(person)}`}
              >
                {hasAccess(person) ? "Turn off" : "Give access"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {!query && pages > 1 && (
        <nav aria-label="People pages" className="mt-3 flex items-center gap-3 text-sm text-gray-700">
          <button type="button" className={plainButton} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          Page {page} of {pages}
          <button type="button" className={plainButton} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </nav>
      )}
    </section>
  );
}
