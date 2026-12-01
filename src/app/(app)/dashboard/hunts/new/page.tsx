import NewHuntForm from "@/components/hunts/new-hunt-form";
import { getViewerRow } from "@/lib/auth/viewer";
import { canUseAiHuntBuilder } from "@/lib/hunts/ai-builder-access";

export default async function NewHuntPage() {
  // Shared with the (app) layout's lookup for this request: no extra query.
  const viewer = await getViewerRow();

  // "Build with AI" is offered only to accounts the gate allows; POST
  // /api/v1/ai/recommend-hunt enforces the same rule.
  return <NewHuntForm canUseAi={canUseAiHuntBuilder(viewer)} />;
}
