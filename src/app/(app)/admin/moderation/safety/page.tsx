import Link from "next/link";
import { getAdminAreaRole, AdminOnlyNotice } from "../../_lib/admin-access";
import SafetyQueue from "./safety-queue";

/**
 * Stop safety queue (plan 8.6 and 9, decisions D13 and D19): stops hidden for
 * a safety check, stop safety reports and property-owner removal requests.
 * Admin only, because removal requests carry the requester's name and email.
 */
export default async function StopSafetyPage() {
  const role = await getAdminAreaRole();
  if (role !== "admin") return <AdminOnlyNotice area="Stop safety queue" />;

  return (
    <main className="mx-auto max-w-4xl px-4 py-4">
      <Link href="/admin/moderation" className="text-sm text-brand hover:underline mb-4 inline-block">
        &larr; Moderation
      </Link>
      <h1 className="text-lg font-semibold text-gray-900 mb-1">Stop Safety</h1>
      <p className="text-sm text-gray-600 mb-4">
        A stop is hidden from players as soon as two different players report it as unsafe or private property.
        Players who already finished it keep their points. Hide a stop for a removal request by its respond-by
        date, which is two business days after the request.
      </p>
      <SafetyQueue />
    </main>
  );
}
