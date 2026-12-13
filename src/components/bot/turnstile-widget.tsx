"use client";

import Script from "next/script";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { cn } from "@/lib/utils/cn";

/**
 * Cloudflare Turnstile on a form: the "are you a person" check that goes with
 * src/lib/bot/turnstile.ts on the server.
 *
 * OFF unless NEXT_PUBLIC_TURNSTILE_SITE_KEY is set when the site is built.
 * When off this renders nothing, loads nothing from Cloudflare, and
 * `humanToken` answers at once with no token, so a form behaves as before.
 *
 * When on, the check runs by itself as soon as the form is on screen. Most
 * people never see it. Cloudflare shows a box to tick only when it is unsure.
 * A form does not wait for the check before it lets someone type or tap: the
 * wait happens on submit, inside `humanToken`.
 */

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** How long a submit waits for the check before giving up. */
export const HUMAN_CHECK_WAIT_MS = 45_000;

export const HUMAN_CHECK_FAILED_MESSAGE =
  "We couldn't run the check that you're a person. Check your connection, turn off any ad blocker for this page, then try again.";
export const HUMAN_CHECK_SLOW_MESSAGE =
  "The check that you're a person is taking too long. Please try again.";
export const HUMAN_CHECK_UNSUPPORTED_MESSAGE =
  "This browser can't run the check that you're a person. Please update it or try another browser.";

/** Must match TurnstileAction in src/lib/bot/turnstile.ts. */
export type HumanCheckAction = "signup" | "resend_confirmation" | "password_reset" | "email_sign_in";

export type HumanCheckResult =
  /** `token` is absent when the check is off on this build. */
  | { ok: true; token?: string }
  | { ok: false; message: string };

export interface HumanCheckHandle {
  /** Resolves once there is a token, or with a message to show. Never rejects. */
  getToken: () => Promise<HumanCheckResult>;
  /** Call after every submit: a token is good for one request. */
  reset: () => void;
}

/** For a form's submit handler. Safe when the widget is not on the page. */
export function humanToken(ref: { current: HumanCheckHandle | null }): Promise<HumanCheckResult> {
  return ref.current ? ref.current.getToken() : Promise.resolve({ ok: true });
}

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

interface TurnstileWidgetProps {
  action: HumanCheckAction;
  ref?: Ref<HumanCheckHandle>;
  /** "inherit" when the widget sits inside a coloured notice. */
  tone?: "card" | "inherit";
  className?: string;
}

export function TurnstileWidget({ action, ref, tone = "card", className }: TurnstileWidgetProps) {
  const box = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  // Set when Cloudflare reported an error and has not produced a token since.
  const failed = useRef(false);
  const waiters = useRef<Array<(result: HumanCheckResult) => void>>([]);
  const [scriptReady, setScriptReady] = useState(false);
  const [scriptFailed, setScriptFailed] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [waiting, setWaiting] = useState(false);

  const settle = useCallback((result: HumanCheckResult) => {
    const pending = waiters.current;
    waiters.current = [];
    setWaiting(false);
    for (const resolve of pending) resolve(result);
  }, []);

  useEffect(() => {
    if (!SITE_KEY || !scriptReady || !box.current) return;
    const api = window.turnstile;
    if (!api) return;

    widgetId.current = api.render(box.current, {
      sitekey: SITE_KEY,
      action,
      theme: "light",
      size: "flexible",
      // Hidden unless Cloudflare needs the person to tick the box.
      appearance: "interaction-only",
      // The token goes in the JSON body, not in a hidden form field.
      "response-field": false,
      callback: (value: string) => {
        token.current = value;
        failed.current = false;
        setNeedsTap(false);
        settle({ ok: true, token: value });
      },
      // Cloudflare makes a new token by itself; the callback above brings it.
      "expired-callback": () => {
        token.current = null;
      },
      "timeout-callback": () => {
        token.current = null;
      },
      "error-callback": () => {
        token.current = null;
        failed.current = true;
        settle({ ok: false, message: HUMAN_CHECK_FAILED_MESSAGE });
      },
      "unsupported-callback": () => {
        token.current = null;
        failed.current = true;
        settle({ ok: false, message: HUMAN_CHECK_UNSUPPORTED_MESSAGE });
      },
      "before-interactive-callback": () => setNeedsTap(true),
      "after-interactive-callback": () => setNeedsTap(false),
    });

    return () => {
      if (widgetId.current) {
        try {
          api.remove(widgetId.current);
        } catch {
          // Already gone.
        }
        widgetId.current = null;
      }
      token.current = null;
    };
  }, [action, scriptReady, settle]);

  // Nobody is left waiting if the form goes away mid-check.
  useEffect(() => () => settle({ ok: false, message: HUMAN_CHECK_SLOW_MESSAGE }), [settle]);

  useImperativeHandle(
    ref,
    () => ({
      getToken() {
        if (!SITE_KEY) return Promise.resolve({ ok: true });
        if (token.current) return Promise.resolve({ ok: true, token: token.current });
        if (scriptFailed) return Promise.resolve({ ok: false, message: HUMAN_CHECK_FAILED_MESSAGE });

        // An earlier error: ask Cloudflare to try again now instead of
        // waiting for its own retry.
        if (failed.current && widgetId.current && window.turnstile) {
          failed.current = false;
          window.turnstile.reset(widgetId.current);
        }

        setWaiting(true);
        return new Promise<HumanCheckResult>((resolve) => {
          const done = (result: HumanCheckResult) => {
            window.clearTimeout(timer);
            resolve(result);
          };
          const timer = window.setTimeout(() => {
            waiters.current = waiters.current.filter((w) => w !== done);
            if (waiters.current.length === 0) setWaiting(false);
            resolve({ ok: false, message: HUMAN_CHECK_SLOW_MESSAGE });
          }, HUMAN_CHECK_WAIT_MS);
          waiters.current.push(done);
        });
      },
      reset() {
        token.current = null;
        failed.current = false;
        if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
      },
    }),
    [scriptFailed]
  );

  if (!SITE_KEY) return null;

  const noteColour = tone === "inherit" ? "opacity-90" : "text-gray-500";

  return (
    <div className={cn("space-y-1", className)} data-human-check={action}>
      <Script
        id="cf-turnstile"
        src={SCRIPT_SRC}
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onError={() => {
          setScriptFailed(true);
          settle({ ok: false, message: HUMAN_CHECK_FAILED_MESSAGE });
        }}
      />
      <div ref={box} />
      {needsTap && (
        <p role="status" className="text-sm font-medium">
          One more step: tick the box above to show you&apos;re a person.
        </p>
      )}
      {waiting && !needsTap && (
        <p role="status" className={cn("text-xs", noteColour)}>
          Checking that you&apos;re a person. This takes a few seconds.
        </p>
      )}
      <p className={cn("text-xs", noteColour)}>
        This form checks that you&apos;re a person, not a robot. Cloudflare runs the check and sees your IP
        address and browser details to do it.
      </p>
    </div>
  );
}
