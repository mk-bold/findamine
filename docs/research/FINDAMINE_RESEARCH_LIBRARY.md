# Findamine Research Library

**Purpose:** Structured, citation-backed empirical knowledge base across Findamine's three foundational pillars—**Effective Video Games**, **Effective Ed Tech**, and **Educational Pedagogy**—designed to:
1. Organize theoretical frameworks and empirical findings by **design type** (Feature Design, Process/Loop Design, Reward & Feedback Design).
2. Feed Findamine's public **About / Research** page (alongside `/mission`), mapping every Findamine feature to the research that motivated it.
3. Identify **open research gaps** that Findamine can test empirically and publish around.
4. Guide **future planned features** and invite player/educator feature suggestions across Web and Native apps.

**Research Norms:**
1. **Negative, null, and boundary findings first.** Every design lever has failure modes; we document where interventions backfire before summarizing positive effects.
2. **Quantify, don't adjectivize.** Effect sizes ($g$, $d$), study counts ($k$), and sample sizes ($N$) are reported wherever available.
3. **Separate empirical evidence from product recommendations.** Published findings describe what the data show; Findamine implications are explicitly labeled as design judgments.
4. **No fabricated citations or DOIs.** Only verified bibliographic details are listed.

---

## Part I: Theoretical Frameworks Organizing App & Game Features

To avoid treating "gamification" as a monolith, Findamine synthesizes nine complementary frameworks from game design, instructional psychology, and human-computer interaction:

| Framework | Core Citation | How It Organizes Features & Mechanics | Relevance to Findamine |
|---|---|---|---|
| **MDA (Mechanics–Dynamics–Aesthetics)** | Hunicke, LeBlanc, & Zubek (2004) | Separates **Mechanics** (rules/code), **Dynamics** (runtime behavior), and **Aesthetics** (emotional experience: discovery, fellowship, challenge). Designers build Mechanics → Aesthetics; players experience Aesthetics → Mechanics. | Prevents building surface aesthetics (3D animations/emotes) that do not emerge from core spatial/learning mechanics. |
| **Taxonomy of Intrinsic Motivations** | Malone & Lepper (1987) | Categorizes individual drivers (**Challenge, Curiosity [Sensory/Cognitive], Control, Fantasy**) and interpersonal drivers (**Cooperation, Competition, Recognition**). Distinguishes **endogenous** (skill-tied) vs. **exogenous** (superficial wrapper) fantasy. | Requires challenges to be *endogenously* tied to real-world landmarks rather than generic trivia wrapped in a theme. |
| **Gamefulness vs. Playfulness** | Deterding et al. (2011) | Defines gamification as "the use of game design elements in non-game contexts" and distinguishes rule-bound **gamefulness** from open-ended **playfulness**. | Balances structured hunt goals (gamefulness) with open-ended Discovery Journal reflection (playfulness). |
| **Theory of Gamified Learning** | Landers (2014); Bedwell et al. (2012) | Links specific game attributes to learning via two pathways: **Moderation** (strengthening the effect of good instruction) and **Mediation** (driving learning-relevant behaviors/attitudes). | Game elements cannot rescue weak pedagogy; they must amplify active observation, effort, and discussion. |
| **Value-Added Game Research** | Mayer (2014) | Tests adding *one* theory-grounded feature (modality, personalization, pretraining, coaching, self-explanation) to a base game vs. stripping extraneous "bells and whistles." | Guides A/B testing in Findamine: every new UI or AI feature must prove value over the base play loop. |
| **Four Foundations of GBL** | Plass, Homer, & Kinzer (2015) | Evaluates game-based learning across **Cognitive**, **Motivational**, **Affective**, and **Sociocultural** foundations simultaneously. | Ensures motivation features never violate cognitive load or sociocultural safety. |
| **36 Learning Principles in Games** | Gee (2003/2007) | Identifies mechanics like **Just-in-Time / On-Demand** information, **Pleasantly Frustrating** challenge, and **Fishbowl Before Water** onboarding. | Shapes Findamine's tiered hint timing and gentle first-hunt onboarding. |
| **Need-Satisfaction Feature Mapping** | Sailer et al. (2017); Xi & Hamari (2019); Toda et al. (2019) | Maps game elements (Performance/Achievement, Ecological, Social, Personal/Immersion, Fictional) to **Self-Determination Theory** needs (**Autonomy, Competence, Relatedness**). | Shows *which* elements satisfy *which* needs (e.g., avatars/teammates → relatedness; badges/graphs → competence). |
| **Embodied Learning $2 \times 2$ Taxonomy** | Skulmowski & Rey (2018) | Crosses **Bodily Engagement** (low–high) with **Task Integration** (incidental vs. integrated). | Explains why walking outdoors only helps learning when the physical environment is *integrated* into the challenge. |
| **Cognitive Load Theory (CLT)** | Sweller, van Merriënboer, & Paas (2019) | Separates **Intrinsic**, **Extraneous**, and **Germane** load; warns against **Split-Attention** and **Redundancy** in working memory. | Governs outdoor mobile UX: keep transit screens minimal and single-purpose. |

---

## Part II: Empirical Findings Organized by Design Type

### A. Feature Design (What the App Contains)

#### A1. Avatars, Companions & Customization
* **Negative / Boundary Findings First:**
  * Cosmetic/avatar systems that demand continuous screen attention or social-status competition risk **split-attention** (Sweller et al., 2019) and extrinsic status comparison (Hanus & Fox, 2015).
  * **Predatory Monetization:** Petrovskaya and Zendle (2021/2022; $N = 1,104$ players) identified 35 monetization techniques across 8 domains (e.g., pay-to-win, currency obfuscation, monetizing quality-of-life, spend-driving dynamics) that players experience as unfair or misleading.
* **Positive Empirical Evidence:**
  * **Avatar Identification:** Birk et al. (2016; $N = 126$) found similarity, embodied, and wishful avatar identification significantly increased autonomy, immersion, invested effort, enjoyment, and voluntary play time.
  * **Relatedness:** Sailer et al. (2017) found avatars, meaningful stories, and teammates primarily foster **social relatedness** (rather than competence).
* **Findamine Design Judgment:** Keep 3D Trail Sprites lightweight, non-monetized, and earned deterministically through exploration—supporting identity and warmth without competing for outdoor visual attention.

#### A2. AI Hints, Coaching & Learner Agency
* **Negative / Boundary Findings First:**
  * **The AI Crutch Penalty:** Bastani et al. (2025; RCT with $N \approx 1,000$ high school math students across ~50 classes) found unguided generative AI ("GPT Base") boosted practice scores by **+48%** ($+0.137$, $SE = 0.031$), but when AI was removed on unassisted exams, those students performed **17% worse** than controls who never had AI.
  * **Metacognitive Laziness:** Fan et al. (2025; $N = 117$ university students, 4-group RCT) showed unguided generative AI induces metacognitive laziness, eroding self-regulated learning processes.
* **Positive Empirical Evidence:**
  * **Safeguarded AI Tutoring:** In Bastani et al. (2025), a safeguarded "GPT Tutor" (scaffolding without giving answers) boosted practice scores by **+127%** ($+0.361$) and **mitigated the unassisted exam penalty**.
  * **Computer-Based Scaffolding:** Belland, Walker, Kim, and Lefler (2017; $k = 144$ studies, 333 outcomes) found $g = 0.46$ for STEM scaffolding.
  * **Value-Added Coaching & Self-Explanation:** Mayer (2014) identifies on-demand coaching/hints and self-explanation prompts as core value-added features that improve game-based learning.
* **Findamine Design Judgment:** AI must never hand out stop answers. Hints should be learner-requested, tiered Socratic nudges ("Teamwork Assist"), while the Discovery Journal remains AI-optional and preserves the learner's own words.

#### A3. Mobile, GPS, Spatial & AR Mechanics
* **Negative / Boundary Findings First:**
  * **Outdoor Distraction & Safety:** Ayers et al. (2016; $n = 4,000$ tweets in 10 days) found 33% of sampled *Pokémon GO* tweets involved active driver, passenger, or pedestrian distraction (18% driving, 4% pedestrians in traffic), alongside 14 attributed crashes.
  * **Outdoor Cognitive Overload:** Dunleavy, Dede, and Mitchell (2009) documented that mobile AR simulations frequently overwhelm learners who must manage complex rules, GPS/interface navigation, and team coordination while moving through physical space.
* **Positive Empirical Evidence:**
  * **Mobile Learning Meta-Analysis:** Sung, Chang, and Liu (2016) reported a moderate positive overall effect of mobile devices on learning performance ($g = 0.523$).
  * **AR Learning Gains:** Garzón and Acevedo (2019; $k = 64$ studies, $N = 4,705$) found $d = 0.68$ for AR on student learning gains.
  * **Nature & Outdoor Attention Restoration:** Kuo, Barnes, and Jordan (2019) synthesized converging causal evidence that nature/outdoor experiences improve learning, attention restoration, stress reduction, and cooperative social behavior.
* **Findamine Design Judgment:** Build **"heads-up" outdoor UX**—relying on haptics, glanceable hot/cold cues, and arrival pauses during transit, and reserving rich reading/typing for stationary arrival at safe, geofenced stops.

#### A4. Active Retrieval Challenges & Reflection
* **Negative / Boundary Findings First:**
  * Retrieval fails to help when learners cannot retrieve anything and receive no corrective feedback, or when testing feels punitive rather than formative.
* **Positive Empirical Evidence:**
  * **Retrieval Practice Meta-Analysis:** Adesope, Trevisan, and Sundararajan (2017) found $g = 0.61$ overall for practice testing ($g = 0.51$ vs. restudying; $g = 0.93$ vs. filler/no-activity controls).
* **Findamine Design Judgment:** Every stop should pair physical observation with an active retrieval or reasoning prompt (MC, numeric, sorting, sketch, audio, or photo) plus immediate explanatory feedback.

---

### B. Process / Loop Design (How Play Unfolds Over Time)

#### B1. Productive Struggle (Problem-Solving Before Instruction)
* **Negative / Boundary Findings First:**
  * Unguided struggle without subsequent consolidation stalls novices; timing matters.
* **Positive Empirical Evidence:**
  * **Productive Failure Meta-Analysis:** Sinha and Kapur (2021; $k = 53$ studies, 166 comparisons) found Hedges' $g = 0.36$ (95% CI $[0.20, 0.51]$) favoring problem-solving followed by instruction (PS-I) over instruction-first (I-PS).
  * **Instructional Support in Games:** Wouters and van Oostendorp (2013; $k = 107$ comparisons) found instructional support in game-based learning yields $d = 0.34$ ($p < 0.001$).
* **Findamine Design Judgment:** Present the stop's observation challenge *before* offering hints or explanations (PS-I), then consolidate with clear feedback immediately after submission.

#### B2. Cooperative vs. Competitive Team Dynamics
* **Negative / Boundary Findings First:**
  * Purely individual, zero-sum leaderboards can trigger counterproductive social comparison and erode intrinsic motivation (Hanus & Fox, 2015).
* **Positive Empirical Evidence:**
  * **Cooperative Learning Meta-Analysis:** Kyndt et al. (2013) found $g = 0.54$ for face-to-face cooperative learning on academic achievement (and $0.15$ on learner attitudes).
  * **Combined Social Structures:** Sailer and Homner (2020) found combining **competition with collaboration** (plus game fiction) significantly moderated behavioral learning gains.
  * **Social Features & SDT:** Xi and Hamari (2019; $N = 824$) showed social-related gamification features positively predicted all three SDT needs (autonomy, competence, relatedness).
* **Findamine Design Judgment:** Prioritize face-to-face team co-op, shared roles, and encouraging shout-outs over individual rank-shaming.

#### B3. Spaced Repetition & Longitudinal Novelty Decay
* **Negative / Boundary Findings First:**
  * **Novelty Drop-Off:** Rodrigues et al. (2022) tracked a 14-week gamified course and found engagement dropped after ~4 weeks (novelty decay) before recovering around weeks 6–10 (familiarization). Koivisto and Hamari (2019) warn that short-term studies routinely overestimate durable engagement.
  * **Massed Cramming:** Single-session exposure decays rapidly compared to distributed retrieval.
* **Positive Empirical Evidence:**
  * **Distributed Practice:** Cepeda et al. (2006; 184 articles, 317 experiments, 839 comparisons) showed spaced practice reliably outperforms massed practice (47.3% vs. 36.7% recall in matched study-time comparisons), with optimal spacing scaling with retention interval.
  * **Overall Serious Games & Gamification:** Wouters et al. (2013; $k = 77$, $N = 5,547$) found $d = 0.29$ for learning and $d = 0.36$ for retention, though motivation ($d = 0.26$, $k = 31$, $N = 2,216$) was **not statistically significant** ($p > .05$). Clark, Tanner-Smith, and Killingsworth (2016) found $g = 0.33$ ($k = 57$) for games vs. nongame conditions and $g = 0.34$ ($k = 20$) for value-added game designs. Bai, Hew, and Huang (2020; $k = 30$, $N = 3,202$) found $g = 0.504$ (95% CI $[0.284, 0.723]$).
* **Findamine Design Judgment:** Build multi-hunt spaced recall callbacks and non-punitive return loops that survive past the 4-week novelty cliff.

---

### C. Reward & Feedback Design (How Effort & Progress Are Recognized)

#### C1. Informational Feedback vs. Extrinsic / Controlling Rewards
* **Negative / Boundary Findings First:**
  * **Overjustification Effect:** Deci et al. (1999; $k = 128$) demonstrated tangible, expected rewards undermine free-choice intrinsic motivation ($d = -0.28$ to $-0.40$), especially in children.
  * **Points/Levels/Leaderboards Alone Fail Intrinsic Motivation:** Mekler et al. (2017) tested points, levels, and leaderboards individually and found **no significant increase in intrinsic motivation or perceived competence**, only higher output quantity—acting purely as extrinsic incentives.
  * **External & Introjected Regulation Harm:** Howard et al. (2021; $k = 344$ samples, $N = 223,209$) showed **external regulation** had little to no link to performance/persistence and correlated with **lower well-being**, while **introjected regulation** (guilt/ego) correlated with **ill-being** (anxiety, stress).
* **Positive Empirical Evidence:**
  * **Informational Feedback:** Verbal/informational positive feedback *increased* intrinsic motivation ($d = +0.33$ free-choice, $d = +0.31$ interest; Deci et al., 1999).
  * **Intrinsic & Identified Regulation:** Howard et al. (2021; $N = 223,209$) confirmed **intrinsic motivation** strongly predicts achievement and well-being, and **identified regulation** (personal value) strongly predicts persistence.
  * **Performance & Achievement Features:** Sailer et al. (2017) and Xi and Hamari (2019; $N = 824$) found well-framed achievement feedback (badges, performance graphs) supports competence and autonomy when not controlling.
* **Findamine Design Judgment:** Reward **effort and mastery** via immediate informational feedback (`Pure Discovery` vs. `Teamwork Assist`), celebrate arrival and completion without punitive "hearts/lives" or guilt-tripping streak loss, and keep all unlocks deterministic.

---

## Part III: Findamine Feature-to-Research Mapping (For Public About / Research Page)

Every core feature in Findamine maps to specific empirical findings and design guardrails:

| Findamine Feature (Current Codebase) | Design Type | Primary Research Basis | Why We Built It This Way |
|---|---|---|---|
| **Hot/Cold Proximity Meter + Haptics** (`hot-cold-meter.tsx`) | Feature & Process | Dunleavy et al. (2009); Ayers et al. (2016); Sweller et al. (2019) | Glanceable, tactile cues keep players' eyes **heads-up** on the real world instead of staring at a map while walking. |
| **Arrival Celebration Beat** (`play/[huntId]/page.tsx`, `celebration.ts`) | Reward & Feedback | Deci et al. (1999); Ryan et al. (2006) | Marks the physical discovery moment ("You found it!") with immediate informational feedback before the challenge starts. |
| **Varied Stop Challenges** (MC, numeric, sorting, photo, sketch, audio) | Feature Design | Adesope et al. (2017, $g = 0.61$); Skulmowski & Rey (2018) | Requires active retrieval and physical landmark observation rather than passive reading or location-irrelevant trivia. |
| **Tiered Hints: Pure Discovery vs. Teamwork Assist** (`api/v1/hints`) | Feature & Process | Bastani et al. (2025); Sinha & Kapur (2021, $g = 0.36$); Belland et al. (2017, $g = 0.46$) | Encourages productive struggle first (PS-I), then provides Socratic AI nudges without giving away answers or punishing help-seeking. |
| **Discovery Journal** (`/journal`, `097_discovery_journal.sql`) | Feature Design | Fan et al. (2025); Mayer (2014) | Private, learner-owned reflection space with no AI overwriting the player's words—preserving metacognitive agency. |
| **Age-Band Looks & Reduced Motion** (`looks.ts`, `use-reduced-motion.ts`) | Feature Design | Sweller et al. (2019); WCAG accessibility | Tunes visual density and celebration intensity by age band and respects `prefers-reduced-motion` to prevent sensory overload. |
| **Lightweight 3D Trail Sprites & Deterministic Unlocks** (`SPRITE_PROGRESSION_AND_GAMIFICATION.md`) | Feature & Reward | Birk et al. (2016); Sailer et al. (2017); Petrovskaya & Zendle (2021) | Fosters companion relatedness and autonomy with clear milestone unlocks—zero loot boxes, zero pay-to-win, zero punitive loss. |
| **Co-op Teams, Shout-Outs & Campfire Wrap-Up** (`teams`, `social`) | Process & Reward | Kyndt et al. (2013, $g = 0.54$); Sailer & Homner (2020); Howard et al. (2021) | Channels social energy into face-to-face cooperation and encouragement rather than ego-threatening individual rank-shaming. |
| **Safety Checklists & Creator Review** (`safety-checklists.ts`, `hazards.ts`) | Feature & Process | Ayers et al. (2016); Dunleavy et al. (2009) | Screens stop locations for traffic/physical hazards before hunts go live. |
| **Public Idea & Feedback Portal** (`/feedback?type=idea`, `api/v1/app-feedback`) | Process Design | Participatory / Value-Added Design (Mayer, 2014) | Lets players, teachers, and families on both web and native apps suggest improvements directly. |

---

## Part IV: Research Gaps Findamine Can Test & Publish Around

Findamine's architecture (`treatment_studies`, `dimension_assignments`, `behavioral_events`, `privacy_events`, `surveys`) makes it uniquely suited to run field RCTs on six under-studied gaps in the literature:

1. **Heads-Up vs. Heads-Down Outdoor UX (Field RCT):**
   * *Gap:* Dunleavy et al. (2009) and Ayers et al. (2016) identify outdoor distraction and cognitive overload, but few RCTs isolate **haptic/audio-minimal transit** vs. **rich visual/3D-companion transit** on both *learning retention* and *situational awareness*.
   * *Findamine Test:* Randomly assign classes/players to minimal haptic transit vs. rich visual/animated transit; measure stop recall, time-on-screen while walking, and self-reported cognitive load.
2. **Safeguarded AI Socratic Hints in Outdoor Place-Based Learning:**
   * *Gap:* Bastani et al. (2025) and Fan et al. (2025) studied classroom/lab math and writing—not mobile outdoor fieldwork where physical observation is the primary data source.
   * *Findamine Test:* Compare `No AI` vs. `Socratic Sprite Nudges` vs. `Direct Explanation` on delayed unassisted recall of landmark concepts.
3. **Informational Mastery Tiers vs. Extrinsic Points/Leaderboards Beyond 4 Weeks:**
   * *Gap:* Rodrigues et al. (2022) and Hanus & Fox (2015) highlight 4-week novelty decay and motivation erosion, yet few multi-week field experiments test **non-punitive mastery framing (`Pure Discovery` / `Teamwork Assist`)** against standard point/leaderboard loops.
   * *Findamine Test:* Longitudinal 8–12 week trial tracking voluntary hunt starts, intrinsic motivation (SDT/PENS), and retention.
4. **Task-Integrated vs. Incidental Embodiment in GPS Hunts:**
   * *Gap:* Skulmowski and Rey (2018) proposed the $2 \times 2$ taxonomy, but empirical tests in real-world GPS scavenger hunts are scarce.
   * *Findamine Test:* Compare landmark-dependent observation challenges against location-triggered generic trivia at the same physical stops.
5. **Productive Failure (PS-I) Timing in Mobile Fieldwork:**
   * *Gap:* Sinha and Kapur (2021) meta-analyzed classroom/lab PS-I ($g = 0.36$), but optimal timing of struggle vs. pretraining in outdoor mobile hunts is untested.
   * *Findamine Test:* Compare `Attempt-First → Hint` vs. `Pre-Hint → Attempt` on transfer questions.
6. **Privacy Choice-Architecture & Incentive-Erosion in Gamified Ed Tech:**
   * *Gap:* Findamine's existing core research program (`RESEARCH_READINESS_PLAN.md`): how privacy UI complexity (`simple` / `moderate` / `complex`) interacts with social/referral incentives over time.

---

## Part V: Future Planned Features Grounded in Research

Based on this review, future Findamine development should prioritize:

1. **Audio-First / Heads-Up Transit Mode (P1):** Spoken/haptic proximity and arrival cues so players keep phones pocketed while walking (Ayers et al., 2016; Mayer, 2014 modality principle; Sweller et al., 2019).
2. **Spaced Retrieval "Echo" Prompts (P1):** Optional 3-day / 14-day follow-up micro-questions tied to past hunts (Cepeda et al., 2006; Adesope et al., 2017).
3. **Structured Co-op Team Roles at Stops (P1):** Assign complementary roles (e.g., *Navigator*, *Observer*, *Recorder*) to maximize face-to-face interdependence (Kyndt et al., 2013, $g = 0.54$).
4. **Landmark-Grounded Challenge Linter for Creators (P2):** Help hunt creators ensure every stop requires observing the physical environment rather than generic trivia (Skulmowski & Rey, 2018; Malone & Lepper, 1987).
5. **Public `/about/research` (or `/research`) Page + In-App Feature Suggestion Entry Points (P1):** Publish the Feature-to-Research map above, list planned research-backed features, and surface **"Suggest a Feature"** (`/feedback?type=idea`) prominently in both the **Web** navigation/footer and **Native iOS/Android** app menus.
6. **Deferred (Low Priority):** Fortnite-style emote wheels and complex 3D avatar builders remain deferred until core outdoor UX, co-op, and spaced retrieval are validated.

---

## Part VI: Verified Bibliography

* Adesope, O. O., Trevisan, D. A., & Sundararajan, N. (2017). Rethinking the use of tests: A meta-analysis of practice testing. *Review of Educational Research*, 87(3), 659–701.
* Ayers, J. W., Leas, E. C., Dredze, M., Allem, J.-P., Grabowski, J. G., & Hill, L. (2016). Pokémon GO—A new distraction for drivers and pedestrians. *JAMA Internal Medicine*, 176(12), 1865–1866.
* Bai, S., Hew, K. F., & Huang, B. (2020). Does gamification improve student learning outcome? Evidence from a meta-analysis and synthesis of qualitative data in educational contexts. *Educational Research Review*, 30, 100322.
* Bastani, H., Bastani, O., Sungu, A., Ge, H., Kabakcı, Ö., & Mariman, R. (2025). Generative AI without guardrails can harm learning: Evidence from high school mathematics. *Proceedings of the National Academy of Sciences (PNAS)*.
* Bedwell, W. L., Pavlas, D., Heyne, K., Lazzara, E. H., & Salas, E. (2012). Toward a taxonomy linking game attributes to learning: An empirical study. *Simulation & Gaming*, 43(6), 729–760. https://doi.org/10.1177/1046878112439444
* Belland, B. R., Walker, A. E., Kim, N. J., & Lefler, M. (2017). Synthesizing results from empirical research on computer-based scaffolding in STEM education: A meta-analysis. *Review of Educational Research*, 87(2), 309–344.
* Birk, M. V., Atkins, C., Bowey, J. T., & Mandryk, R. L. (2016). Fostering intrinsic motivation through avatar identification in digital games. *Proceedings of the 2016 CHI Conference on Human Factors in Computing Systems*, 2982–2995.
* Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). Distributed practice in verbal recall tasks: A review and quantitative synthesis. *Psychological Bulletin*, 132(3), 354–380.
* Clark, D. B., Tanner-Smith, E. E., & Killingsworth, S. S. (2016). Digital games, design, and learning: A systematic review and meta-analysis. *Review of Educational Research*, 86(1), 79–122.
* Deci, E. L., Koestner, R., & Ryan, R. M. (1999). A meta-analytic review of experiments examining the effects of extrinsic rewards on intrinsic motivation. *Psychological Bulletin*, 125(6), 627–668.
* Deterding, S., Dixon, D., Khaled, R., & Nacke, L. (2011). From game design elements to gamefulness: Defining "gamification." *Proceedings of the 15th International Academic MindTrek Conference (MindTrek '11)*, 9–15.
* Dunleavy, M., Dede, C., & Mitchell, R. (2009). Affordances and limitations of immersive participatory augmented reality simulations for teaching and learning. *Journal of Science Education and Technology*, 18(1), 7–22.
* Fan, Y., Tang, L., Le, H., Shen, K., Tan, S., Zhao, Y., ... & Gašević, D. (2025). Beware of metacognitive laziness: Effects of generative artificial intelligence on learning motivation, processes, and performance. *British Journal of Educational Technology*, 56(2), 489–530.
* Garzón, J., & Acevedo, J. (2019). Meta-analysis of the impact of Augmented Reality on students' learning gains. *Educational Research Review*, 27, 244–260.
* Gee, J. P. (2003/2007). *What Video Games Have to Teach Us About Learning and Literacy*. Palgrave Macmillan.
* Hanus, M. D., & Fox, J. (2015). Assessing the effects of gamification in the classroom: A longitudinal study on intrinsic motivation, social comparison, satisfaction, effort, and academic performance. *Computers & Education*, 80, 152–161.
* Howard, J. L., Bureau, J. S., Guay, F., Chong, J. X. Y., & Ryan, R. M. (2021). Student motivation and associated outcomes: A meta-analysis from self-determination theory. *Perspectives on Psychological Science*, 16(6), 1300–1323. https://doi.org/10.1177/1745691620966789
* Hunicke, R., LeBlanc, M., & Zubek, R. (2004). MDA: A formal approach to game design and game research. *Proceedings of the AAAI Workshop on Challenges in Game AI*.
* Koivisto, J., & Hamari, J. (2019). The rise of motivational information systems: A review of gamification research. *International Journal of Information Management*, 45, 191–210.
* Kuo, M., Barnes, M., & Jordan, C. (2019). Do experiences with nature promote learning? Converging evidence of a cause-and-effect relationship. *Frontiers in Psychology*, 10, 305. https://doi.org/10.3389/fpsyg.2019.00305
* Kyndt, E., Raes, E., Lismont, B., Timmers, F., Cascallar, E., & Dochy, F. (2013). A meta-analysis of the effects of face-to-face cooperative learning: Do recent studies falsify or verify earlier findings? *Educational Research Review*, 10, 133–149.
* Landers, R. N. (2014). Developing a theory of gamified learning: Linking serious games and gamification of learning. *Simulation & Gaming*, 45(6), 752–768. https://doi.org/10.1177/1046878114563660
* Malone, T. W., & Lepper, M. R. (1987). Making learning fun: A taxonomy of intrinsic motivations for learning. In R. E. Snow & M. J. Farr (Eds.), *Aptitude, Learning, and Instruction: Vol. 3. Conative and Affective Process Analyses* (pp. 223–253). Lawrence Erlbaum Associates.
* Mayer, R. E. (2014). *Computer Games for Learning: An Evidence-Based Approach*. MIT Press.
* Mekler, E. D., Brühlmann, F., Tuch, A. N., & Opwis, K. (2017). Towards understanding the effects of individual gamification elements on intrinsic motivation and performance. *Computers in Human Behavior*, 71, 525–534. https://doi.org/10.1016/j.chb.2015.08.048
* Petrovskaya, E., & Zendle, D. (2021/2022). Predatory monetisation? A categorisation of unfair, misleading and aggressive monetisation techniques in digital games from the player perspective. *Journal of Business Ethics*, 181(4), 1065–1081. https://doi.org/10.1007/s10551-021-04970-6
* Plass, J. L., Homer, B. D., & Kinzer, C. K. (2015). Foundations of game-based learning. *Educational Psychologist*, 50(4), 258–283. https://doi.org/10.1080/00461520.2015.1122533
* Rodrigues, L., Pereira, F. D., Toda, A. M., Palomino, P. T., Pessoa, M., Carvalho, L. S. G., ... & Isotani, S. (2022). Gamification suffers from the novelty effect but benefits from the familiarization effect: Findings from a longitudinal study. *International Journal of Educational Technology in Higher Education*, 19(1), 13.
* Ryan, R. M., Rigby, C. S., & Przybylski, A. K. (2006). The motivational pull of video games: A self-determination theory approach. *Motivation and Emotion*, 30(4), 347–360.
* Sailer, M., Hense, J. U., Mayr, S. K., & Mandl, H. (2017). How gamification motivates: An experimental study of the effects of specific game design elements on psychological need satisfaction. *Computers in Human Behavior*, 69, 371–380. https://doi.org/10.1016/j.chb.2016.12.033
* Sailer, M., & Homner, L. (2020). The gamification of learning: A meta-analysis. *Educational Psychology Review*, 32(1), 77–112.
* Sinha, T., & Kapur, M. (2021). When problem solving followed by instruction works: Evidence for productive failure. *Review of Educational Research*, 91(5), 761–798.
* Skulmowski, A., & Rey, G. D. (2018). Embodied learning: Introducing a taxonomy based on bodily engagement and task integration. *Cognitive Research: Principles and Implications*, 3, 6. https://doi.org/10.1186/s41235-018-0092-9
* Sung, Y.-T., Chang, K.-E., & Liu, T.-C. (2016). The effects of integrating mobile devices with teaching and learning on students' learning performance: A meta-analysis and research synthesis. *Computers & Education*, 94, 252–275.
* Sweller, J., van Merriënboer, J. J. G., & Paas, F. (2019). Cognitive architecture and instructional design: 20 years later. *Educational Psychology Review*, 31(2), 261–292. https://doi.org/10.1007/s10648-019-09465-5
* Toda, A. M., Oliveira, W., Klock, A. C. T., Palomino, P. T., Pimenta, M. S., Bittencourt, I. I., ... & Cristea, A. I. (2019). A taxonomy of game elements for gamification in educational contexts: Proposal and evaluation. *2019 IEEE 19th International Conference on Advanced Learning Technologies (ICALT)*.
* Wouters, P., & van Oostendorp, H. (2013). A meta-analytic review of the role of instructional support in game-based learning. *Computers & Education*, 60(1), 412–425.
* Wouters, P., van Nimwegen, C., van Oostendorp, H., & van der Spek, E. D. (2013). A meta-analysis of the cognitive and motivational effects of serious games. *Journal of Educational Psychology*, 105(2), 249–265.
* Xi, N., & Hamari, J. (2019). Does gamification satisfy needs? A study on the relationship between gamification features and intrinsic need satisfaction. *International Journal of Information Management*, 46, 210–221.
