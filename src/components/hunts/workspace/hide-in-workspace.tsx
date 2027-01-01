"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { isWorkspacePath } from "@/lib/hunts/workspace/defaults";

/** Leaves its contents out of the page while the hunt builder workspace, which fills the screen, is open. */
export function HideInWorkspace({ children }: { children?: ReactNode }) {
  return isWorkspacePath(usePathname()) ? null : <>{children}</>;
}
