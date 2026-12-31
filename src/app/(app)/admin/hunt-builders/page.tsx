import Link from "next/link";
import { getAdminAreaRole, AdminOnlyNotice } from "../_lib/admin-access";
import InviteManager from "./invite-manager";
import AccessManager from "./access-manager";

/** Hunt building access (migration 104): invite codes, and who can build. Admin only. */
export default async function HuntBuildersPage() {
  const role = await getAdminAreaRole();
  if (role !== "admin") return <AdminOnlyNotice area="Hunt building access" />;

  return (
    <main className="mx-auto max-w-4xl px-4 py-4">
      <Link href="/admin" className="text-sm text-brand hover:underline mb-4 inline-block">
        &larr; Admin
      </Link>
      <h1 className="text-lg font-semibold text-gray-900 mb-1">Hunt Building Access</h1>
      <p className="text-sm text-gray-600 mb-6">
        Hunt building is invite-only. Admins and researchers always have access. Everyone else needs an invite code, or
        access from you below. Changing access never changes someone&apos;s role.
      </p>
      <InviteManager />
      <AccessManager />
    </main>
  );
}
