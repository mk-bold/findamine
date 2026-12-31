import { cache } from "react";
import { getViewerRow } from "@/lib/auth/viewer";
import { getHuntBuilderAccess } from "./builder-access";
import type { BuilderAccess } from "./builder-rules";

/**
 * The signed-in viewer's hunt building access, for pages and the app shell.
 * Shared within one render (React cache), read fresh on the next request. API
 * routes use requireHuntBuilder instead.
 */
export const getViewerBuilderAccess = cache(
  async (): Promise<BuilderAccess> => getHuntBuilderAccess(await getViewerRow())
);
