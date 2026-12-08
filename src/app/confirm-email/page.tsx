import type { Metadata } from "next";
import Link from "next/link";
import AuthShell from "@/app/login/auth-shell";
import { FROM_APP_PARAM, SIGN_IN_INTENT, SIGN_IN_INTENT_PARAM, isAuthLinkType } from "@/lib/services/auth-emails";
import { safeNextPath } from "@/lib/utils/safe-next-path";

type Param = string | string[] | undefined;

interface PageParams {
  token_hash?: Param;
  type?: Param;
  next?: Param;
  uid?: Param;
  app?: Param;
  intent?: Param;
}

const first = (value: Param): string => (Array.isArray(value) ? value[0] ?? "" : value ?? "");

/** A "sign in with an emailed code" link, as opposed to a confirmation link. */
function isSignInLink(params: PageParams): boolean {
  return first(params.type) === "magiclink" && first(params[SIGN_IN_INTENT_PARAM]) === SIGN_IN_INTENT;
}

// The address of this page carries the one-time token: never pass it on in a Referer.
export async function generateMetadata({ searchParams }: { searchParams: Promise<PageParams> }): Promise<Metadata> {
  const signIn = isSignInLink(await searchParams);
  return {
    title: signIn ? "Sign in" : "Confirm your email",
    robots: { index: false },
    referrer: "no-referrer",
  };
}

const BUTTON_CLASS =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2";

/**
 * Where an emailed confirmation or sign-in link lands. The link itself does
 * nothing: mail systems open links to scan them, and a link that worked on
 * opening would be used up (along with the code in the same email) before the
 * person ever saw it. Pressing the button posts the token to
 * /api/auth/confirm, which is what confirms the address or signs the person
 * in.
 *
 * A plain form, so it works without scripts.
 */
export default async function ConfirmEmailPage({ searchParams }: { searchParams: Promise<PageParams> }) {
  const params = await searchParams;
  const tokenHash = first(params.token_hash);
  const type = first(params.type);
  const valid = Boolean(tokenHash) && isAuthLinkType(type) && type !== "recovery";

  if (!valid) {
    return (
      <AuthShell title="This link didn't work" subtitle="It may be incomplete or out of date.">
        <p className="text-center text-sm text-gray-700">
          <Link href="/login" className="font-medium text-sky-700 underline hover:text-sky-800">
            Sign in
          </Link>{" "}
          to ask for a new email.
        </p>
      </AuthShell>
    );
  }

  const signIn = isSignInLink(params);
  const fromApp = first(params.app) === "1";

  const hidden = (
    <>
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="next" value={safeNextPath(first(params.next), "")} />
      <input type="hidden" name="uid" value={first(params.uid)} />
      {fromApp && <input type="hidden" name={FROM_APP_PARAM} value="1" />}
    </>
  );

  if (signIn) {
    return (
      <AuthShell title="Sign in to findamine" subtitle="One tap and you're in.">
        <form method="post" action="/api/auth/confirm" className="space-y-4 text-center text-sm">
          {hidden}
          <input type="hidden" name={SIGN_IN_INTENT_PARAM} value={SIGN_IN_INTENT} />
          {fromApp && (
            // Pressing the button uses up the code too, so say this first.
            <p className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-amber-800">
              <strong>Asked for this in the Findamine app?</strong> Go back to the app and type the code from
              the same email there. The button below signs in this browser, not the app.
            </p>
          )}
          <button type="submit" className={BUTTON_CLASS}>
            {fromApp ? "Sign in here instead" : "Sign me in"}
          </button>
          {!fromApp && (
            <p className="text-gray-500">
              Using the Findamine app? Type the code from the same email into the app instead.
            </p>
          )}
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Confirm your email" subtitle="One more step to finish setting up your account.">
      <form method="post" action="/api/auth/confirm" className="space-y-4 text-center text-sm">
        {hidden}
        <button type="submit" className={BUTTON_CLASS}>
          Confirm my email
        </button>
        <p className="text-gray-500">
          Signing up in the Findamine app? You can type the code from the same email into the app instead.
        </p>
      </form>
    </AuthShell>
  );
}
