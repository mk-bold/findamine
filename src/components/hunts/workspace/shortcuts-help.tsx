"use client";

import { useEffect, useRef } from "react";
import { SHORTCUTS } from "@/lib/hunts/workspace/shortcuts";
import { OUTLINE_BUTTON_CLASS } from "./fields";

interface ShortcutsHelpProps {
  lettersOn: boolean;
  onLettersOn: (on: boolean) => void;
  onClose: () => void;
}

/** A native modal dialog: it keeps focus inside, closes on Escape and gives focus back. */
export function ShortcutsHelp({ lettersOn, onLettersOn, onClose }: ShortcutsHelpProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="shortcuts-title"
      onClose={onClose}
      // A click on the dialog element itself is a click on its backdrop.
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-themed-border bg-surface p-0 text-themed-text shadow-raised backdrop:bg-ink/40"
    >
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="shortcuts-title" className="m-0 font-[family-name:var(--font-display)] text-xl font-semibold">Keyboard shortcuts</h2>
          <button type="button" onClick={() => ref.current?.close()} className={OUTLINE_BUTTON_CLASS}>Close</button>
        </div>
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5">
          {SHORTCUTS.map(({ action, key, label }) => (
            <div key={action} className="contents">
              <dt className="flex gap-1">
                {key.split(" ").map((k) => (
                  <kbd key={k} className="min-w-7 rounded-md border border-[#8A8371] bg-themed-bg px-1.5 py-0.5 text-center font-sans text-sm font-semibold">{k}</kbd>
                ))}
              </dt>
              <dd className="m-0 text-[15px]">{label}</dd>
            </div>
          ))}
        </dl>
        <p className="m-0 text-sm text-themed-muted">They work when you aren&apos;t typing in a box. On a Mac, use Command for Ctrl.</p>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[15px]">
          <input type="checkbox" checked={lettersOn} onChange={(e) => onLettersOn(e.target.checked)} className="h-5 w-5 accent-juniper" />
          Use single-key shortcuts
        </label>
      </div>
    </dialog>
  );
}
