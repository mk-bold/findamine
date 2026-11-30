import { MIDWEEK_FALLBACK_DAY } from "@/lib/research/qualtrics";
import type { StudyPulse } from "@/lib/services/research-pulse";

interface StudyPulsePanelProps {
  pulse: StudyPulse;
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Denver",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function TwoWaveBanner({ status }: { status: StudyPulse["twoWave"] }) {
  const problems: string[] = [];
  if (!status.on) problems.push("QUALTRICS_TWO_WAVE_FROM is not set, so new students get the old four-survey plan");
  if (status.on && !status.startSurveySet) problems.push("QUALTRICS_START_SURVEY_ID is missing, so START never opens");
  if (status.on && !status.midweekSurveySet)
    problems.push("QUALTRICS_MIDWEEK_SURVEY_ID is missing, so the mid-week check-in (MIDWEEK) never opens");
  if (status.on && !status.endSurveySet) problems.push("QUALTRICS_END_SURVEY_ID is missing, so END never opens");
  if (status.on && status.midweekOpensAt && status.endOpensAt && status.midweekOpensAt >= status.endOpensAt)
    problems.push("QUALTRICS_MIDWEEK_OPENS_AT is not before QUALTRICS_END_OPENS_AT, so MIDWEEK would open with or after END");
  const ok = problems.length === 0;
  return (
    <div
      className={`rounded-lg border px-4 py-3 mb-4 text-sm ${
        ok ? "border-green-200 bg-green-50 text-green-900" : "border-amber-300 bg-amber-50 text-amber-900"
      }`}
      role={ok ? "status" : "alert"}
    >
      <p className="font-semibold">Two-week survey plan (START, MIDWEEK, END): {ok ? "ready" : status.on ? "on, but incomplete" : "OFF"}</p>
      {status.from && <p>Applies to enrollments from {shortDate(status.from)} (Mountain).</p>}
      {status.on && (
        <p>
          MIDWEEK opens{" "}
          {status.midweekOpensAt ? `for everyone at ${shortDate(status.midweekOpensAt)}` : `${MIDWEEK_FALLBACK_DAY} days after each enrollment`}.
        </p>
      )}
      {status.on && (
        <p>END opens {status.endOpensAt ? `for everyone at ${shortDate(status.endOpensAt)}` : "10 days after each enrollment"}.</p>
      )}
      {problems.map((p) => (
        <p key={p}>⚠ {p}. Set it in Vercel and redeploy.</p>
      ))}
    </div>
  );
}

export default function StudyPulsePanel({ pulse }: StudyPulsePanelProps) {
  const max = Math.max(1, ...pulse.enrollmentsByDay.map((d) => d.count));
  return (
    <section className="mb-8" aria-labelledby="pulse-heading">
      <h2 id="pulse-heading" className="text-sm font-semibold text-gray-900 mb-2">
        Study pulse
      </h2>
      <TwoWaveBanner status={pulse.twoWave} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-4 text-sm">
        <Cell label="Two-week cohort" value={pulse.cohorts.twoWave} hint={`${pulse.cohorts.earlier} earlier enrollees`} />
        <Cell label="Opened app (24h)" value={pulse.active24h.inApp} />
        <Cell label="Finished a stop (24h)" value={pulse.active24h.played} />
        <Cell
          label="Follows made · crew links (by participants)"
          value={`${pulse.social.follows} · ${pulse.social.crewLinks}`}
          hint={`${pulse.social.crewApproved} crew approved`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-gray-200 p-3">
          <h3 className="text-xs font-medium text-gray-500 mb-2">Enrollments per day (Mountain, last 14 days)</h3>
          <ul className="space-y-1">
            {pulse.enrollmentsByDay.map((d) => (
              <li key={d.date} className="flex items-center gap-2 text-xs">
                <span className="w-20 shrink-0 font-mono text-gray-500">{d.date.slice(5)}</span>
                <span className="h-3 rounded-sm bg-brand/70" style={{ width: `${(d.count / max) * 70}%` }} aria-hidden />
                <span className="text-gray-900">{d.count}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <caption className="text-left text-xs font-medium text-gray-500 px-3 pt-3 pb-1">
              Qualtrics links (from the app; check completions in Qualtrics)
            </caption>
            <thead className="bg-gray-50 text-gray-500 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Wave</th>
                <th className="px-3 py-2 font-medium text-right">Assigned</th>
                <th className="px-3 py-2 font-medium text-right">Opened link</th>
                <th className="px-3 py-2 font-medium text-right">Tapped done</th>
              </tr>
            </thead>
            <tbody>
              {pulse.waves.map((w) => (
                <tr key={w.wave} className="border-t border-gray-100">
                  <td className="px-3 py-2 font-medium text-gray-900">{w.wave}</td>
                  <td className="px-3 py-2 text-right text-gray-700">{w.assigned}</td>
                  <td className="px-3 py-2 text-right text-gray-900">{w.launched}</td>
                  <td className="px-3 py-2 text-right text-gray-900">{w.markedDone}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function Cell({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-xl font-semibold text-gray-900">{value}</p>
      {hint && <p className="text-xs text-gray-400">{hint}</p>}
    </div>
  );
}
