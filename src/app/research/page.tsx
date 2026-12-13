import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BackButton } from "@/components/ui/back-button";
import LegalLinks from "@/components/legal/legal-links";
import { getViewerRow } from "@/lib/auth/viewer";
import { feedbackHref } from "@/lib/feedback/app-feedback";
import { getPublicProvenanceSummary } from "@/lib/services/provenance-summary";

export const metadata: Metadata = {
  title: "Research & Design",
  description:
    "How educational psychology, video-game motivation research, and outdoor learning science shape every feature in Findamine.",
  alternates: { canonical: "https://findamine.app/research" },
};

const FEATURE_MAPPINGS = [
  {
    feature: "Hot/Cold Proximity Meter + Haptics",
    category: "Heads-Up Transit",
    citation: "Dunleavy et al. (2009); Ayers et al. (2016); Sweller et al. (2019)",
    rationale:
      "Glanceable, tactile cues keep players' eyes up on parks, buildings, and teammates instead of staring at a map while walking.",
  },
  {
    feature: "Arrival Celebration Beat",
    category: "Informational Feedback",
    citation: "Deci et al. (1999); Ryan et al. (2006)",
    rationale:
      "Marks the physical discovery moment with immediate informational feedback before the learning challenge begins.",
  },
  {
    feature: "Varied Stop Challenges",
    category: "Active Retrieval & Embodiment",
    citation: "Adesope et al. (2017, g = 0.61); Skulmowski & Rey (2018)",
    rationale:
      "Multiple-choice, numeric, sorting, photo, sketch, and audio prompts require active recall and real-world observation rather than location-irrelevant trivia.",
  },
  {
    feature: "Tiered Hints: Pure Discovery vs. Teamwork Assist",
    category: "Productive Struggle & Guardrailed AI",
    citation: "Bastani et al. (2025); Sinha & Kapur (2021, g = 0.36); Belland et al. (2017, g = 0.46)",
    rationale:
      "Encourages productive struggle first, then offers Socratic AI nudges without giving away answers or punishing help-seeking.",
  },
  {
    feature: "Discovery Journal",
    category: "Learner Agency",
    citation: "Fan et al. (2025); Mayer (2014)",
    rationale:
      "Private, learner-owned reflection space where AI never overwrites the player's own words—preserving metacognitive ownership.",
  },
  {
    feature: "Age-Band Looks & Reduced Motion",
    category: "Cognitive Load & Accessibility",
    citation: "Sweller et al. (2019); WCAG 2.2 AA",
    rationale:
      "Tunes visual density and celebration intensity across Explorer (<=12), Pulse (13–17), and Field Guide (18+), while honoring prefers-reduced-motion.",
  },
  {
    feature: "Lightweight 3D Trail Sprites & Clear Milestones",
    category: "Anti-Extractive Companions",
    citation: "Birk et al. (2016); Sailer et al. (2017); Petrovskaya & Zendle (2022)",
    rationale:
      "Builds companion relatedness and autonomy with deterministic milestone unlocks—zero loot boxes, zero pay-to-win, and zero punitive streak loss.",
  },
  {
    feature: "Co-op Teams, Shout-Outs & Campfire Wrap-Up",
    category: "Cooperative Learning",
    citation: "Kyndt et al. (2013, g = 0.54); Sailer & Homner (2020); Howard et al. (2021)",
    rationale:
      "Channels social play into face-to-face cooperation and peer encouragement rather than ego-threatening individual rank-shaming.",
  },
  {
    feature: "Safety Checklists & Creator Review",
    category: "Outdoor Safety",
    citation: "Ayers et al. (2016); Dunleavy et al. (2009)",
    rationale:
      "Screens every stop for traffic and physical hazards before a community hunt goes live.",
  },
  {
    feature: "Public Feature & Idea Portal",
    category: "Participatory Design",
    citation: "Mayer (2014)",
    rationale:
      "Lets players, teachers, and families across web, iOS, and Android shape what we build next.",
  },
] as const;

const PLANNED_FEATURES = [
  {
    priority: "P1",
    title: "Audio-First / Heads-Up Transit Mode",
    detail:
      "Spoken and haptic proximity cues so players can keep phones pocketed while walking between stops (Ayers et al., 2016; Mayer, 2014).",
  },
  {
    priority: "P1",
    title: "Spaced Retrieval 'Echo' Prompts",
    detail:
      "Optional 3-day and 14-day follow-up micro-questions tied to places you visited to strengthen long-term retention (Cepeda et al., 2006; Adesope et al., 2017).",
  },
  {
    priority: "P1",
    title: "Structured Co-op Team Roles",
    detail:
      "Complementary team roles at stops (Navigator, Observer, Recorder) to deepen face-to-face interdependence (Kyndt et al., 2013).",
  },
  {
    priority: "P2",
    title: "Landmark-Grounded Challenge Linter",
    detail:
      "Creator tooling that checks whether each clue requires observing the physical landmark rather than generic trivia (Skulmowski & Rey, 2018).",
  },
] as const;

const EXPERIMENT_QUEUE = [
  {
    rank: "#1",
    title: "AIEM Socratic Nudges vs. Direct AI Answers",
    arms: "No AI vs. Attempt-First Socratic Nudges vs. Direct Explanation",
    outcome: "Unassisted delayed recall & AI-dependency check",
  },
  {
    rank: "#2",
    title: "Heads-Up Audio/Haptic Transit vs. Screen Transit",
    arms: "Audio/Haptic Minimal vs. Standard Map vs. Rich Companion Transit",
    outcome: "Stop recall, walking screen-time & cognitive load",
  },
  {
    rank: "#3",
    title: "Informational Mastery vs. Extrinsic Points (8+ Weeks)",
    arms: "Pure Discovery / Teamwork Assist vs. Points + Leaderboard vs. Control",
    outcome: "Longitudinal intrinsic motivation & 4-week novelty decay",
  },
  {
    rank: "#4",
    title: "Landmark-Integrated Observation vs. Generic Trivia",
    arms: "Physical Landmark Observation vs. Location-Triggered Trivia",
    outcome: "Embodied encoding & transfer",
  },
  {
    rank: "#5",
    title: "Structured Co-op Roles vs. Unstructured Groups",
    arms: "Navigator / Observer / Recorder Roles vs. Unstructured Group",
    outcome: "Peer interdependence & completion equity",
  },
  {
    rank: "#6",
    title: "Spaced Retrieval 'Echo' Prompts",
    arms: "3-Day & 14-Day Follow-Up Recall vs. No Follow-Up",
    outcome: "Delayed concept retention",
  },
] as const;

export const dynamic = "force-dynamic";

export default async function ResearchPage() {
  const [viewer, summary] = await Promise.all([
    getViewerRow().catch(() => null),
    getPublicProvenanceSummary(),
  ]);
  const signedIn = !!viewer && !["suspended", "banned", "inactive", "pending_consent"].includes(viewer.status);

  return (
    <main className="min-h-screen bg-[#FEFCF6] px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-3xl">
        <div className="mb-6">
          <BackButton fallbackHref={signedIn ? "/dashboard" : "/"} />
        </div>

        <Link href="/" className="mb-6 inline-block">
          <Image
            src="/logo-findamine.png"
            alt="findamine home"
            width={160}
            height={33}
            className="h-auto"
            style={{ objectFit: "contain" }}
          />
        </Link>

        <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold text-gray-900">
          Research &amp; Design
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-gray-700">
          Findamine is built at the intersection of <strong>educational pedagogy</strong>,{" "}
          <strong>effective ed-tech</strong>, and <strong>video-game motivation science</strong>. Here is the
          peer-reviewed research behind every feature—and where we are heading next.
        </p>

        {/* Feature Suggestion Banner */}
        <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-bold text-gray-900">Have an idea to make Findamine better?</div>
            <p className="mt-0.5 text-xs text-gray-700">
              Players, teachers, and families can suggest features directly from web, iOS, or Android.
            </p>
          </div>
          <Link
            href={feedbackHref({ type: "idea", from: "/research" })}
            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-gray-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-gray-800"
          >
            Suggest a Feature
          </Link>
        </div>

        {/* Feature-to-Research Mapping */}
        <section className="mt-8">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-gray-900">
            Why We Built Each Feature
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {FEATURE_MAPPINGS.map((item) => (
              <div key={item.feature} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                  {item.category}
                </div>
                <h3 className="mt-1 text-sm font-bold text-gray-900">{item.feature}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-gray-700">{item.rationale}</p>
                <p className="mt-2 text-[11px] font-medium text-gray-500">Basis: {item.citation}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Future Planned Features */}
        <section className="mt-10">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-gray-900">
            Future Planned Features Grounded in Research
          </h2>
          <p className="mt-1 text-xs text-gray-600">
            We prioritize outdoor attention, spaced memory, and teamwork ahead of purely cosmetic extras.
          </p>
          <div className="mt-4 space-y-3">
            {PLANNED_FEATURES.map((item) => (
              <div key={item.title} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-gray-900 px-2 py-0.5 text-[10px] font-bold text-white">
                    {item.priority}
                  </span>
                  <h3 className="text-sm font-bold text-gray-900">{item.title}</h3>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-gray-700">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Open Experimentation & Self-Proving Efficacy Ledger */}
        <section className="mt-10">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-gray-900">
            Open Experimentation &amp; Self-Proving Efficacy Ledger
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-gray-600">
            Every major feature is backed by our Epistemic Provenance Ledger and tested in randomized field trials.
            Features only graduate if they pass both our <strong>Empirical Gate</strong> (learning &amp; safety) and{" "}
            <strong>Theoretical Gate</strong> (SDT, Cognitive Load, AIEM). Null and negative results will be published
            here openly.
          </p>

          {/* Aggregate Live Outcomes Over Time */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-900">Hunts Completed</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-gray-900">
                {summary.completedHunts != null ? summary.completedHunts.toLocaleString() : "—"}
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-900">Stops Discovered</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-gray-900">
                {summary.completedStops != null ? summary.completedStops.toLocaleString() : "—"}
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-900">Pure Discovery Rate</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-gray-900">
                {summary.pureDiscoveryRatePct != null ? `${summary.pureDiscoveryRatePct}%` : "—"}
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-900">Active Field Studies</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-gray-900">
                {summary.activeExperiments != null ? summary.activeExperiments.toLocaleString() : "—"}
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-gray-500">
            Zero-PII aggregate telemetry updated {summary.updatedAt}. Individual reflection journals and minor accounts
            are never exposed in public analytics.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {EXPERIMENT_QUEUE.map((exp) => (
              <div key={exp.rank} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Study {exp.rank}
                  </span>
                  <span className="text-[10px] font-semibold text-gray-500">Planned RCT</span>
                </div>
                <h3 className="mt-1.5 text-sm font-bold text-gray-900">{exp.title}</h3>
                <p className="mt-1 text-[11px] text-gray-700">
                  <strong>Arms:</strong> {exp.arms}
                </p>
                <p className="mt-1 text-[11px] text-gray-500">
                  <strong>Primary Outcome:</strong> {exp.outcome}
                </p>
              </div>
            ))}
          </div>
        </section>

        <footer className="mt-10 border-t border-gray-200 pt-6">
          <LegalLinks />
        </footer>
      </div>
    </main>
  );
}
