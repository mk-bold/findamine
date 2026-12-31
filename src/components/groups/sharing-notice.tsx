import { Eye } from "lucide-react";
import { GROUP_SHARING_NOTICE } from "@/lib/groups/sharing-notice";

/** What someone agrees to by joining or creating a group. The button beside it has to say that it agrees. */
export function SharingNotice({ as: Heading = "h2", title = "What the group sees" }: { as?: "h2" | "h3"; title?: string }) {
  return (
    <section aria-labelledby="sharing-heading" className="rounded-xl border border-sky-100 bg-sky-50 p-3 text-sm text-sky-900">
      <Heading id="sharing-heading" className="flex items-center gap-2 font-semibold">
        <Eye aria-hidden="true" className="h-4 w-4 shrink-0" />
        {title}
      </Heading>
      <p id="sharing-text" className="mt-1">
        {GROUP_SHARING_NOTICE}
      </p>
    </section>
  );
}
