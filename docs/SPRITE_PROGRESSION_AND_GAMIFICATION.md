# Findamine 3D Trail Sprites, Progression Unlocks & Gamification Plan

Status (2026-12-10): Design & prototype spec on branch `feat/age-looks` (`mk-bold/findamine#26`).

---

## 1. The Pivot: Original 3D Trail Sprites (Replacing the Fox)

Every player chooses their own **3D Trail Sprite**—a luminous, expressive, tactile companion that acts as their personal AI helper (never a bossy guide). Inspired by the joyful, readable appeal of modern 3D game sprites while remaining **100% original Findamine IP**, each Sprite is tied to outdoor exploration elements:

| Sprite | Element | Core Personality | Starter / Unlock |
| --- | --- | --- | --- |
| **Sprout** | Canopy & Moss | Curious, satchel-toting trail buddy | Starter |
| **Rill** | Creek & Dew | Playful, observant, water-ripple aura | Starter |
| **Solis** | Sunbeam & Amber | Warm, encouraging, golden glow | Starter |
| **Breeze** | Sky & Cloud | Lighthearted, compass-star navigator | Unlock (Hunt #2) |
| **Crag** | Canyon & Stone | Steady, observant landmark spotter | Unlock (Hunt #4) |
| **Prism** | Starlight & Radar | Sleek faceted compass-drone (teen favorite) | Unlock / Pulse Default |

*(Phase 2 — Custom Sprite Builder Sub-Game: Players mix-and-match body shapes, core gems, eyes, bright colorways, particle trails, and hats/gear unlocked from real-world hunts.)*

---

## 2. Progression Unlocks: Bright Colors, Features & Animations

Instead of locking gameplay behind paywalls, Findamine rewards real-world curiosity and teamwork with **Sprite expression & brightness**:

### A. Bright Colorways & Core Auras
- **Tier 1 (Starter):** Natural Daylight hues (Amber, Aqua, Moss).
- **Tier 2 (3 Hunts / 5 km):** **Sunburst & Electric** brights (Electric Lime `#C8F23A`, Cobalt Spark `#2554D9`, Coral Flare).
- **Tier 3 (10 Hunts / Co-op Helper):** **Iridescent & Bioluminescent** trails (Prism Rainbow shimmer, Firefly Gold dust, Aurora Violet).

### B. Unlockable Animation Sequences (Tap-to-Play + Contextual)
1. **Default:** *Gentle Hover & Blink* + *Curious Head-Tilt*.
2. **Unlock @ 1st Hunt:** *Joyful Hop & Wave* (plays on hunt start & tap).
3. **Unlock @ 3 Stops Solved:** *Clue Radar Scan* (expanding pulse ring when approaching a stop).
4. **Unlock @ 1st Co-op Finish:** *Celebration Spin & Confetti Burst* (Campfire Wrap-Up).
5. **Unlock @ Creator / 5 Hunts:** *Clue Gem Resonance* (Sprite beams light toward the Clue Gem when asked for a hint).

### C. Unlockable Sprite Accessories (Future Builder Sub-Game)
- **Explorer Gear:** Mini brass binoculars, woven trail satchel, field-journal monocle, leaf crown, firefly lantern, compass halo.

---

## 3. Proven Gamification Elements (Research + Top Games)

Grounded in **Self-Determination Theory (SDT)** (*Autonomy, Competence, Relatedness*) and empirical findings from **Duolingo**, **Pokémon GO**, and **Finch**:

### 1. Autonomy (Agency-Based Learning)
- **Player-Chosen Helper & Pace:** Pick your Sprite, pick your look (`Explorer` / `Pulse` / `Field Guide`), and choose *when* to tap the Clue Gem or ask your Sprite for a nudge.
- **Route & Creation Ownership:** Choosing which stop to investigate next and creating your own hunts with AI assistance sustains intrinsic motivation far better than rigid linear checklists.

### 2. Competence (Immediate Feedback Without Anxiety)
- **Warm/Hot Tactile Loop:** Pulsing Clue Gem brightness + expanding radar rings + native `@capacitor/haptics` give instant spatial feedback as players walk.
- **Clue Mastery Tiers:** Solving a stop on your own earns a **Pure Discovery** star; using a Sprite nudge still completes the stop cleanly with a **Teamwork Assist** stamp—rewarding mastery without punishing learners who ask for help.
- **Gentle Momentum ("Trail Streaks" with Free Shields):** Borrowing from *Finch*'s non-punitive pet care rather than *Duolingo*'s high-anxiety streak loss: missed days never hurt or sadden your Sprite; weekly exploration goals stay flexible for families and schools.

### 3. Relatedness (Co-op Over Cutthroat Competition)
- **Team Spirit & Co-op Finish Bonuses:** Following *Pokémon GO* Community Days and *Finch* Tree Towns, Findamine rewards **no one left behind**, Quick-Ping encouragement, and Campfire Shout-Outs rather than individual rank-shaming.
- **Collection Loops (Sprite Roster + Stamp Sheet):** Completing themed biomes (Park, Downtown, Historic, Riverfront) unlocks matching Sprite bright-auras and accessories.

### 4. What We Deliberately Avoid (Anti-Extractive Guardrails)
- **No Loot Boxes / Random Gacha:** Every Sprite, colorway, and animation shows clear, deterministic unlock milestones.
- **No Punitive Loss Mechanics:** No "lives/hearts" that lock kids out mid-walk, and no guilt-tripping push notifications.
