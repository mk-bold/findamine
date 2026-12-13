# Findamine Research Program, Target Journals & A/B/C Protocol

**Created:** 2026-12-11  
**Companion Document:** [FINDAMINE_RESEARCH_LIBRARY.md](file:///Users/markkeith/dev/findamine-journal/docs/research/FINDAMINE_RESEARCH_LIBRARY.md)  
**App Sync Target:** `findamine` thread (`import:claudeAgent:f800e308-a036-4fe6-aa1e-4efcc3f722ec`)

---

## 1. Three Core Research Contributions

### Contribution 1: Teaching Healthy AI Engagement (AIEM) in Gamified, Privacy-Preserving Ways
* **The Problem:** Unguarded generative AI can boost immediate practice performance (+48%) while harming subsequent unassisted exam performance (**-17%**; Bastani et al., 2025) and inducing metacognitive laziness (Fan et al., 2025). Meanwhile, most AI ed-tech tools either ban AI outright or collect invasive prompt/chat telemetry on minors.
* **The Findamine Solution:** Use Mark Keith's **AI Engagement Model (AIEM)** as both *curriculum content* and *interaction architecture* across age bands (children, teens, adults):
  1. **Productive Struggle Gate (PS-I):** Players must submit an initial physical-world observation before unlocking a Socratic Trail Sprite nudge (`Pure Discovery` vs. `Teamwork Assist`).
  2. **AI Reality-Check Challenges:** The Sprite occasionally presents a plausible-but-flawed hypothesis about a physical landmark; players must verify or refute it using real-world evidence—training critical AI evaluation rather than blind trust.
  3. **Privacy-Preserving Architecture:** COPPA-compliant age-band gating (child accounts have no open-ended LLM chat or contact collection), owner-only private **Discovery Journal** (`097_discovery_journal.sql`) with zero silent AI rewriting, and experimental **Privacy Choice-Architecture** treatments (`simple` / `moderate` / `complex`) to measure how UI design affects privacy-preserving behavior.

### Contribution 2: Automated Demonstration of Ed-Tech Efficacy ("Self-Proving App")
* **The Problem:** Parents, teachers, and school leaders rarely have transparent, rigorous proof that an ed-tech product actually improves learning without harming motivation or safety.
* **Design of the Automated Efficacy Engine:** Build continuous, privacy-preserving efficacy reporting directly into Findamine for four stakeholders:
  1. **Students ("My Growth"):** `Pure Discovery` vs. `Teamwork Assist` mastery ratio, delayed "Echo" spaced-retrieval retention score (3-day / 14-day), and brief autonomy/competence check-ins.
  2. **Instructors ("Class Evidence"):** Pre/post concept mastery, **unassisted transfer score** (explicitly separating AI-assisted practice from unassisted recall so Bastani et al.'s $-17\%$ crutch penalty is detected automatically), and co-op participation balance.
  3. **Parents ("Safe & Worthwhile"):** Zero-PII summary showing outdoor activity, *heads-up* vs. *screen-down* ratio, zero dark-pattern/punitive-loss exposure, and concepts mastered.
  4. **Researchers & Public ("Live Efficacy Ledger"):** De-identified, pre-registered A/B/C experiment readouts ($N$, $g/d$, 95% CI, **including null and negative results**) published transparently alongside `/research`.

### Contribution 3: Closing Ed-Tech & Game-Mechanics Gaps via Impact-Ranked Field RCTs
Prioritized by **biggest impact on learners, children, and ed tech first**:

| Priority | Experiment (A/B or A/B/C) | Core Research Gap Addressed | Primary Outcomes |
|---|---|---|---|
| **1 (Highest)** | **AIEM Socratic Nudges** (`No AI` vs. `Socratic Sprite` vs. `Direct Explanation`) | Does safeguarded AI tutoring prevent Bastani et al.'s $-17\%$ unassisted penalty in outdoor fieldwork? | Unassisted delayed recall, transfer score, metacognitive self-regulation |
| **2** | **Heads-Up Transit UX** (`Audio/Haptic Minimal` vs. `Standard Map` vs. `Rich 3D Companion Transit`) | Does minimizing transit screen UI reduce outdoor distraction (Ayers et al., 2016) & cognitive load (Dunleavy et al., 2009)? | Stop recall, time-on-screen while walking, NASA-TLX / cognitive load |
| **3** | **Informational Mastery vs. Extrinsic Loops** (`Pure Discovery/Assist` vs. `Points + Leaderboard` vs. `Control`) | Does non-punitive mastery framing prevent Hanus & Fox's motivation erosion & Rodrigues et al.'s 4-week novelty drop? | 8–12 week voluntary play, SDT/PENS scores, retention |
| **4** | **Task-Integrated Embodiment** (`Landmark-Dependent Challenge` vs. `Location-Triggered Generic Trivia`) | Field RCT of Skulmowski & Rey's (2018) $2 \times 2$ embodied learning taxonomy | Delayed recall, conceptual transfer, engagement |
| **5** | **Structured Co-op Roles** (`Assigned Team Roles` vs. `Unstructured Group`) | Operationalizing Kyndt et al.'s (2013, $g = 0.54$) co-op advantage in mobile hunts | Group achievement, relatedness, equity of contribution |
| **6** | **Spaced Retrieval "Echo" Prompts** (`3d + 14d Echo` vs. `No Follow-Up`) | Operationalizing Cepeda et al. (2006) & Adesope et al. (2017, $g = 0.61$) | 30-day retention |

---

## 2. Standard Research-to-App Sync Protocol (A/B/C & Feature Graduation)

1. **Pre-Registration & Instrumentation:** Every new major feature ships behind a `treatment_studies` / `treatment_dimensions` experiment flag (`lib/services/randomization.ts`), logging `behavioral_events` and `surveys` without breaking core gameplay.
2. **Feature Graduation Gate (Keep Only What Works):**
   * **Empirical Gate:** Must show positive or non-inferior learning/retention ($g$ or $d$ with 95% CI) **and** zero harm to intrinsic motivation, well-being, or outdoor safety.
   * **Theoretical Gate:** Must align with SDT (autonomy/competence/relatedness), Cognitive Load Theory (low extraneous load), and AIEM (learner agency).
   * **Sunset Rule:** Features that show null or negative effects (e.g., if a leaderboard or 3D animation increases distraction or lowers unassisted recall) are **retired or redesigned**, never kept for vanity metrics.
3. **Sync Cadence with Findamine App:** After each monthly review or experiment milestone, Findamine Research sends a prioritized feature/experiment brief to the `findamine` agent thread and updates the public `/research` Feature-to-Research map.

---

## 3. Target Journal Rankings & Fit Matrix

*Note: Metrics below are verified from Clarivate JCR, Google Scholar Metrics, and ABDC lists as of 2025/2026 lookups. Most Elsevier/Springer/Sage education journals do not officially publish acceptance rates; where official rates are unavailable, we note that explicitly rather than guessing.*

| Journal | JCR Impact Factor | Google Scholar h5-index (h5-median) | ABDC / Tier | Acceptance Rate | Best Findamine Paper Fit |
|---|---|---|---|---|---|
| **Computers & Education** (Elsevier) | **13.2** | **152** (244) — #1 in Ed Tech | Q1 (Ed & CS); not on ABDC (non-business) | Not officially published (est. <10%) | **Contributions 1 & 3:** AIEM Socratic nudges RCT; Heads-Up vs. 3D/Leaderboard longitudinal RCT |
| **Int. J. of Educational Technology in Higher Education (ETHE)** (Springer) | **16.7** | **95** (190) | Q1 (Ed Tech), Open Access | Not officially published | **Contribution 1 & 2:** College-campus AIEM hunts & automated efficacy (novelty decay / familiarization) |
| **British Journal of Educational Technology (BJET)** (Wiley/BERA) | **13.0** | **97** (155) — Top 4 in Ed Tech | Q1 (6th/760 in Ed); SJR 3.83; not on ABDC | **~4%** (reported) | **Contributions 1, 2 & 3:** Metacognitive laziness / AIEM fieldwork; Automated efficacy architecture |
| **Educational Psychology Review** (Springer) | **11.9** | **85** (171) — #1 in Ed Psych | Q1 | Not officially published | **Theory / Synthesis:** Integrating SDT, CLT, and AIEM into a unified outdoor GBL framework |
| **The Internet and Higher Education** (Elsevier) | **10.6** | **~43–54** | Q1; SJR 2.97 | Not officially published | **Contribution 1:** University-level AIEM + co-op hybrid learning |
| **Computers in Human Behavior** (Elsevier) | **12.2** (8.9 in 2024) | **140–150+** | **ABDC: A** | Not officially published | **Contributions 1 & 3:** Gamification need-satisfaction, avatar/sprite effects, & privacy behavior |
| **MIS Quarterly (MISQ)** | **~7.3** | **72** | **ABDC: A\*** (FT50 / AIS Basket) | Highly selective (~5–8% est.) | **Privacy & AIEM:** Privacy choice-architecture (`simple`/`moderate`/`complex`) + referral/incentive erosion in Ed Tech |
| **Information Systems Research (ISR)** | **~7.8** | **72** | **ABDC: A\*** (FT50 / AIS Basket) | Highly selective | **Privacy & Efficacy:** Field experiment on privacy control complexity & automated efficacy transparency |
| **Review of Educational Research (RER)** (SAGE/AERA) | **~7.4** | **60** (145) | Q1 | Not officially published | **Meta-Analysis / Systematic Review:** Outdoor/mobile GBL + AI scaffolding synthesis |
| **ETR&D** (Springer/AECT) | **~5.6–7.97** (CiteScore/JIF) | **83** (145) — Top 10 in Ed Tech | Q1; SJR h-index 128 | Not officially published | **Contribution 2 & Design:** Design & Development paper on the Automated Efficacy Engine & Heads-Up UX |
| **Journal of Educational Psychology** (APA) | **6.4** | **75** (114) | Q1 | Not officially published | **Contribution 3:** Task-integrated embodiment + PS-I timing field RCT |
| **Journal of Computer Assisted Learning (JCAL)** (Wiley) | **5.7** | **75** (116) | Q1; SJR 2.155 | Not officially published | **Contribution 3:** Co-op team roles & spaced retrieval "Echo" prompts |
| **Journal of the Learning Sciences (JLS)** (Taylor & Francis) | **~4.7** | Cumulative h-index 120+ | Q1 | Not officially published | **Contribution 1 & 3:** Place-based embodied AI literacy & collaborative sensemaking |

**Continual Journal-Fit Refinement Rule:** At every monthly review and after every pilot/RCT readout, re-score our active manuscripts against this matrix (e.g., if privacy + referral effects dominate → target **MISQ / ISR [ABDC A\*]**; if learning retention + AIEM scaffolding dominates → target **Computers & Education / BJET**; if design-based efficacy architecture dominates → target **ETR&D**).

---

## 4. Monthly Literature Review Protocol (Peer-Reviewed + Pre-Prints)

Scheduled monthly (1st of each month) to prevent stale assumptions:
1. **Sources to Scan:**
   * **Pre-prints:** arXiv (`cs.CY`, `cs.HC`), EdArXiv, PsyArXiv, OSF Preprints, SSRN (IS/Education).
   * **Conferences & Journals:** CHI, CHI PLAY, SIGCSE, LAK, AERA, ISLS; *Computers & Education*, *BJET*, *ETR&D*, *Educational Psychology Review*, *J. of Educational Psychology*, *CHB*, *MISQ*, *ISR*.
2. **Search Queries:**
   * `(gamification OR "game-based learning") AND ("meta-analysis" OR "randomized controlled" OR "novelty effect")`
   * `("generative AI" OR "LLM") AND ("scaffolding" OR "metacognitive" OR "K-12" OR "agency") AND learning`
   * `("location-based" OR "outdoor" OR "place-based") AND ("cognitive load" OR "mobile learning" OR "embodied")`
   * `("privacy" OR "COPPA") AND ("gamified" OR "children" OR "edtech")`
3. **Outputs:**
   * Append verified new findings (negative/null first, with $N$, $g/d$, and DOIs/URLs) to `FINDAMINE_RESEARCH_LIBRARY.md`.
   * Re-rank the **Impact-Ranked Experimentation Queue** and **Target Journal Fit**.
   * Send a concise delta brief to the `findamine` app thread.
