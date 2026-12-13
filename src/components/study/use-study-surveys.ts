"use client";

import { useCallback, useEffect, useState } from "react";
import { eventEnvelope, type EventEnvelope } from "@/lib/telemetry/envelope";
import { nativePlatform } from "@/lib/native/platform";
import type { QualtricsWave } from "@/lib/research/qualtrics";
import { getOutbox } from "@/lib/offline/outbox-client";
import type { OutboxRequest } from "@/lib/offline/outbox";

const SURVEY_ACTION_URL = "/api/v1/research/qualtrics";

/** What became of "I finished it": saved, saved on the phone to send later, or refused. */
export type MarkDoneResult = "saved" | "queued" | "failed";

export type WaveStatus = "not_yet" | "open" | "done" | "not_assigned";

export interface StudyWave {
  wave: QualtricsWave;
  title: string;
  minutes: number;
  status: WaveStatus;
  opens_at: string | null;
  url: string | null;
}

export type StudySurveysState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "not_enrolled" }
  | {
      kind: "enrolled";
      participantCode: string;
      /** Survey 2 and 3 open on finds (enrolled on or after 2026-12-01); earlier enrollees: by day. */
      findGated: boolean;
      waves: StudyWave[];
    };

/**
 * The signed-in participant's Study ID and Qualtrics surveys. With `notify`,
 * each check also posts the bell item for any survey that just opened (the
 * play screen uses this right after a find; the daily job is the backstop).
 */
export function useStudySurveys({ notify = false }: { notify?: boolean } = {}) {
  const [state, setState] = useState<StudySurveysState>({ kind: "loading" });
  const [envelope, setEnvelope] = useState<EventEnvelope | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // Resolved ahead of the tap, so the link can open synchronously in the
    // click handler (browsers block pop-ups opened after an await).
    void eventEnvelope().then((e) => {
      if (!cancelled) setEnvelope(e);
    });
    fetch(notify ? "/api/v1/research/qualtrics?notify=1" : "/api/v1/research/qualtrics")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: { enrolled: boolean; participant_code?: string; find_gated?: boolean; waves?: StudyWave[] }) => {
        if (cancelled) return;
        setState(
          data.enrolled && data.participant_code
            ? {
                kind: "enrolled",
                participantCode: data.participant_code,
                findGated: data.find_gated === true,
                waves: data.waves ?? [],
              }
            : { kind: "not_enrolled" }
        );
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, notify]);

  const reload = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  // A survey tap saved during a lost signal was sent (or refused) later: show
  // the server's state again, so "Finished. Thank you!" appears on its own.
  useEffect(
    () =>
      getOutbox().subscribe((e) => {
        if ((e.type === "sent" || e.type === "rejected") && e.item.kind === "survey" && e.item.tag?.action === "marked_done") {
          reload();
        }
      }),
    [reload]
  );

  /** Open a wave's Qualtrics link (and log the launch). Must be called from a tap. */
  const openWave = useCallback(
    (wave: StudyWave) => {
      if (!wave.url) return;
      const url = new URL(wave.url);
      const platform = envelope?.platform ?? nativePlatform();
      url.searchParams.set("platform", platform);
      if (envelope?.app_version) url.searchParams.set("app_version", envelope.app_version);
      // Saved on the phone first, so the tap is kept even if the page leaves
      // before it is sent; the outbox retries it until the server has it.
      const outbox = getOutbox();
      outbox.enqueue(actionRequest(wave.wave, "launched", platform, envelope?.app_version ?? null));
      void outbox.flush(true);

      if (platform === "web") {
        const win = window.open(url.toString(), "_blank", "noopener,noreferrer");
        if (win) return;
      }
      // Inside the app wrapper, a link to another site opens in the phone's browser.
      window.location.href = url.toString();
    },
    [envelope]
  );

  /**
   * Record that the participant says they finished a wave, then refresh. With
   * no signal it is saved on the phone and sent automatically later.
   */
  const markDone = useCallback(
    async (wave: StudyWave): Promise<MarkDoneResult> => {
      const result = await getOutbox().send(
        actionRequest(wave.wave, "marked_done", envelope?.platform ?? nativePlatform(), envelope?.app_version ?? null)
      );
      if (result.status === "sent") {
        reload();
        return "saved";
      }
      return result.status === "queued" ? "queued" : "failed";
    },
    [envelope, reload]
  );

  return { state, openWave, markDone, reload };
}

function actionRequest(
  wave: StudyWave["wave"],
  action: "launched" | "marked_done",
  platform: string,
  appVersion: string | null
): OutboxRequest {
  return {
    kind: "survey",
    url: SURVEY_ACTION_URL,
    body: { wave, action, platform, app_version: appVersion },
    tag: { wave, action },
  };
}
