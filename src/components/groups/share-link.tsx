"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Copy, Share } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FIELD } from "./group-screen";

const noopSubscribe = () => () => {};
const canShareNow = () => typeof navigator.share === "function";
const canShareOnServer = () => false;

/**
 * An invite link with the ways to send it: the device's own share sheet where
 * there is one, and copying always. The text sent with it leaves the group's
 * name out, as the link's preview does.
 */
export function ShareLink({ url }: { url: string }) {
  const canShare = useSyncExternalStore(noopSubscribe, canShareNow, canShareOnServer);
  const [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  async function copy() {
    if (timer.current) clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link copied. Paste it in a message.");
      timer.current = setTimeout(() => setNotice(""), 6000);
    } catch {
      input.current?.focus();
      setNotice("Your browser didn't let us copy. The link is selected, so you can copy it yourself.");
    }
  }

  async function share() {
    try {
      await navigator.share({ title: "Findamine group invite", text: "Join my group on Findamine", url });
    } catch (error) {
      // Closing the share sheet is a choice, not a failure.
      if (error instanceof DOMException && error.name === "AbortError") return;
      await copy();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <label htmlFor={id} className="mb-1 block text-sm font-semibold text-themed-text">
          Invite link
        </label>
        <input ref={input} id={id} readOnly value={url} onFocus={(e) => e.currentTarget.select()} className={`${FIELD} text-ellipsis`} />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        {canShare && (
          <Button onClick={share} size="lg" className="sm:flex-1">
            <Share className="h-5 w-5" aria-hidden="true" />
            Share link
          </Button>
        )}
        <Button onClick={copy} size="lg" variant={canShare ? "secondary" : "primary"} className="sm:flex-1">
          <Copy className="h-5 w-5" aria-hidden="true" />
          Copy link
        </Button>
      </div>
      <p role="status" className="m-0 text-sm font-medium text-juniper empty:hidden">
        {notice}
      </p>
    </div>
  );
}
