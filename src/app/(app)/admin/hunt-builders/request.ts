import { NETWORK_ERROR_MESSAGE } from "@/app/login/auth-client";

export type RequestResult<T> = { ok: true; data: T } | { ok: false; error: string };

export const plainButton =
  "rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50";
export const inputClass =
  "block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500";
export const errorClass = "mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800";

/** Call an admin API and always come back with its data or a message to show. */
export async function requestJson<T>(url: string, method = "GET", body?: unknown): Promise<RequestResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      cache: "no-store",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (res.ok && data) return { ok: true, data };
    return { ok: false, error: data?.error || `The request failed (${res.status}). Please try again.` };
  } catch {
    return { ok: false, error: NETWORK_ERROR_MESSAGE };
  }
}
