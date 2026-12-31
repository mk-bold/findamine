import type { AnswerSource, PlannedHunt, PlannedStop } from "./types";

/** A plan as text for a person to read. */

function answerText(answer: AnswerSource): string {
  switch (answer.kind) {
    case "open":
      return "any real answer counts";
    case "number":
      return `${answer.value}, from the fact "${answer.factId}"`;
    case "words":
      return `words from the fact "${answer.factId}"`;
    case "order":
      return answer.events.map((e) => `${e.factId} ${e.year}`).join(", then ");
  }
}

function stopLines(stop: PlannedStop): string[] {
  const { file, sight, direction } = stop;
  const walk = direction === null ? "Start" : `Walk ${stop.walkFromPreviousM} m ${direction}`;
  return [
    "",
    `${stop.number}. ${file.place} [${stop.placeId}]`,
    `   ${walk}. Pin ${file.lat}, ${file.lng}, radius ${file.radius} m`,
    `   Challenge: ${file.type}${stop.onSite ? " (needs you there)" : ""}; answer: ${answerText(stop.answer)}`,
    `   Odd detail: ${stop.oddDetail}`,
    ...stop.facts.map((f) => `   Fact ${f.id} (${f.confidence}): ${f.text}${f.note ? ` NOTE: ${f.note}` : ""}`),
    ...(sight ? [`   To ${sight.action}: ${sight.text}${sight.needsWalk ? " (not confirmed)" : ""}`] : []),
    ...(file.safety ? [`   Safety note: ${file.safety}`] : []),
    ...stop.avoid.map((a) => `   Avoid: ${a}`),
    ...stop.walkChecks.map((c) => `   Check on foot: ${c}`),
    `   To write: ${stop.write.map((w) => w.field).join(", ")}`,
  ];
}

export function describePlan(plan: PlannedHunt): string[] {
  return [
    `Plan ${plan.key} (seed ${plan.request.seed})`,
    `${plan.stops.length} stops, about ${plan.minutes} minutes, ${plan.walkM} m on foot. Stops that need you there: ${plan.onSiteStops.join(", ")}.`,
    ...plan.stops.flatMap(stopLines),
    "",
    `The last stop brings back stops ${plan.callBackTo.join(" and ")}.`,
    `Don't mention: ${plan.doNotMention.map((d) => d.name).join("; ") || "nothing listed"}`,
    ...plan.attribution.map((a) => `Credit: ${a.text} (${a.license}, ${a.url})`),
  ];
}
