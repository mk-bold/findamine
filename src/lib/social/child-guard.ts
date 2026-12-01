/**
 * Social features are off for child accounts (COPPA). Children can't send
 * kudos or shoutouts (blockChildren on the sender), and this guard makes sure
 * nobody can send them to a child either.
 */

import { ApiError } from "@/lib/utils/api-auth";

type Db = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, value: string) => {
        maybeSingle: () => PromiseLike<{ data: { role?: string | null } | null }>;
      };
    };
  };
};

/** Throws 403 when the recipient is a child account. */
export async function assertRecipientNotChild(
  supabase: unknown,
  recipientId: string,
  message: string,
): Promise<void> {
  const { data } = await (supabase as Db)
    .from("users")
    .select("role")
    .eq("id", recipientId)
    .maybeSingle();
  if (data?.role === "child") throw new ApiError(403, message);
}
