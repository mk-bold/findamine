import Link from "next/link";
import { getAdminAreaRole, AdminOnlyNotice } from "../_lib/admin-access";
import { isFeedbackKind, isFeedbackStatus } from "@/lib/feedback/app-feedback";
import FeedbackList from "./feedback-list";

/**
 * App feedback (migration 095): "Something's broken", ideas, questions and
 * end-of-hunt ratings. Admin only, because messages are people's own words
 * and may name a contact-me account.
 */
export default async function AppFeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string }>;
}) {
  const role = await getAdminAreaRole();
  const { type, status } = await searchParams;
  if (role !== "admin") return <AdminOnlyNotice area="App feedback" />;

  return (
    <main className="mx-auto max-w-4xl px-4 py-4">
      <Link href="/admin" className="text-sm text-brand hover:underline mb-4 inline-block">
        &larr; Admin
      </Link>
      <h1 className="text-lg font-semibold text-gray-900 mb-1">App Feedback</h1>
      <p className="text-sm text-gray-600 mb-4">
        What players, parents, teachers and creators sent from Send feedback, error screens and the end of a hunt.
        Mark an item Seen once you have read it and Fixed once it is dealt with.
      </p>
      <FeedbackList
        initialType={isFeedbackKind(type) ? type : ""}
        initialStatus={isFeedbackStatus(status) ? status : "new"}
      />
    </main>
  );
}
