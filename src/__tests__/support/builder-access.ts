import { ApiError } from "@/lib/utils/api-auth";
import { decideBuilderAccess } from "@/lib/hunts/builder-rules";

/**
 * Stand-in for src/lib/hunts/builder-access.ts in tests about something else:
 * teachers and hunt creators hold an active grant, nobody else does. The real
 * check is tested in hunt-builder-access.test.ts and hunt-builder-guard.test.ts.
 *
 *   vi.mock("@/lib/hunts/builder-access", async () =>
 *     (await import("@/__tests__/support/builder-access")).creatorsHaveAccess());
 */
export function creatorsHaveAccess() {
  const getHuntBuilderAccess = async (user: { role: string } | null | undefined) =>
    decideBuilderAccess(
      user?.role,
      user && ["teacher", "hunt_creator"].includes(user.role) ? { revoked_at: null } : null
    );
  return {
    getHuntBuilderAccess,
    requireHuntBuilder: async <T extends { role: string }>(user: T | null): Promise<T> => {
      if (!user) throw new ApiError(401, "Not authenticated");
      if (!(await getHuntBuilderAccess(user)).canBuild) throw new ApiError(403, "Forbidden");
      return user;
    },
  };
}
