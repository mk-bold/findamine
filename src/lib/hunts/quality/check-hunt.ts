import { checkGates } from "./gates";
import { questionsForJudge } from "./judge";
import { scorePersonality } from "./personality";
import { scorePlayability } from "./playability";
import type { Finding, HuntDraft, QualityReport, QualityStatus, Score, ScoredRule } from "./types";

function total(rules: readonly ScoredRule[]): Score {
  const measured = rules.filter((r) => r.score !== null);
  const weight = measured.reduce((n, r) => n + r.weight, 0);
  const points = measured.reduce((n, r) => n + (r.score ?? 0) * r.weight, 0);
  return {
    score: weight === 0 ? null : Math.round((points / weight) * 100),
    rules: rules.map(({ rule, score, weight: w, measured: m }) => ({ rule, score, weight: w, measured: m })),
  };
}

function statusOf(findings: readonly Finding[]): QualityStatus {
  if (findings.some((f) => f.severity === "gate")) return "fail";
  const unsettled = findings.some((f) => f.rule === "fact-unverified" || (f.rule === "safety-text" && f.severity === "info"));
  return unsettled ? "needs_review" : "pass";
}

/**
 * Checks a hunt against docs/HUNT_QUALITY_RUBRIC.md. The two scores stay
 * separate on purpose: a hunt that walks well and says nothing should not look
 * average. Same draft in, same report out.
 */
export function checkHunt(draft: HuntDraft): QualityReport {
  const playability = scorePlayability(draft);
  const personality = scorePersonality(draft);
  const gates = checkGates(draft);
  return {
    title: draft.title,
    status: statusOf(gates),
    playability: total(playability),
    personality: total(personality),
    findings: [...gates, ...playability.flatMap((r) => r.findings), ...personality.flatMap((r) => r.findings)],
    needsJudge: questionsForJudge(draft, gates),
  };
}
