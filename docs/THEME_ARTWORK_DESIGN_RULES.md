# Findamine Theme Artwork, AI-Helper & App Icon Design Rules

Status (2026-12-10): Design specification on branch `feat/age-looks` (`mk-bold/findamine#26`).

---

## 1. Core Philosophy: AI Helper, Not Guide

Findamine teaches **agency-based AI engagement and agency-based learning**. Across every age theme, the AI character is framed as **the player's personal assistant/helper**, never an authority figure ("guide") who leads while the player passively follows.

| Principle | Guide (Avoid) | Helper / Assistant (Required) |
| --- | --- | --- |
| **Who is in charge?** | Character tells the player where to go next | Player chooses the hunt, sets the pace, and calls on the helper |
| **When it speaks** | Bossy directives ("Go left now") | Supportive observations & prompts ("Want a hint?", "Looks like you're close!") |
| **AI-assisted hunt creation** | Generates a finished hunt for the creator | Helps the creator draft clues, check safety, and render in-theme spot art |
| **Visual framing** | Centered hero blocking the screen | Companion beside the player's map, journal, or clue card |

---

## 2. Theme Matrix: Helpers & Visual Art Styles

All three themes share **sharp, detailed, dreamlike 3D-painterly craftsmanship** (never crude flat vectors or noisy neon clutter) and pair with **Tufte clean-surface UI** (`1px` subtle borders, soft elevation, high-contrast typography).

### A. Explorer (12 & Under) — **Pip the Trail Fox**
- **Helper Concept:** A curious, friendly orange trail fox wearing a small cobalt-blue adventure neckerchief. Pip acts like a pocket-sized teammate—holding a lantern for Team Chat, looking up curiously at landmarks, and celebrating co-op finishes around a campfire.
- **Art Style:** Sharp, detailed **3D-painterly storybook daylight** (Pokémon GO / Pixar-lite aesthetic). Golden-hour rim lighting, lush moss, warm wood, dappled forest light, soft depth-of-field.
- **Scene Set:**
  - *Home / Discover:* Sunlit forest clearing with wooden bridge and glowing crystal landmark.
  - *Team Chat:* Fox beside a cozy wooden trailhead bench holding a glowing paper-lantern message scroll.
  - *Campfire Wrap-Up:* Fox celebrating by a warm dusk campfire with floating golden fireflies.
  - *Clue Spot / Landmark:* Fox looking curiously toward a stylized landmark from an intriguing angle.

### B. Pulse (13–17) — **Prism (Hovering Compass-Drone Sprite)**
- **Helper Concept:** A sleek, hovering geometric **crystal-and-matte-indigo compass-drone** with an expressive glowing electric-lime (`#C8F23A`) visor/core (Night) or violet (`#5335D9`) core (Day). Inspired by *Destiny* Ghost / *Spider-Verse* / *Arc* ambient spirits: unmistakably an **AI instrument you command**, never a babyish cartoon.
- **Art Style:** Sharp, detailed **stylized 3D neo-twilight** (*Spider-Verse* / *Pokémon GO Night* aesthetic). Crisp architectural edges, atmospheric twilight/dawn lighting, high-contrast lime or violet accents against deep indigo or clean daylight stone.

### C. Field Guide (18+) — **Lumen (Brass & Emerald Field-Lens / Astrolabe)**
- **Helper Concept:** An intricate, softly glowing **antique brass-and-emerald-glass pocket astrolabe / field lens** hovering gently above the user's open field journal or trail overlook. Inspired by *Monument Valley* / *AllTrails* / *National Geographic*: tactile, dignified, and 100% tool-you-wield.
- **Art Style:** Sharp, detailed **3D-painterly editorial luxury**. Crisp morning or golden-hour light, weathered limestone, sage evergreens, warm cream paper, burnished brass, and calm depth.

---

## 3. AI-Assisted Hunt Creation: Non-Spoiler Landmark & Clue Art Rules

When a creator builds a hunt or stop with AI assistance, the image generator looks up the real-world location (e.g., a famous building, bridge, fountain, or trailhead) and renders a custom scene in the **player's active theme style** using these strict rules:

1. **Match the Theme's Exact Style & Helper:**
   - Inject the active theme's art-style block (`Explorer` 3D-painterly storybook, `Pulse` stylized 3D neo-twilight, or `Field Guide` 3D-painterly editorial) and include the theme's helper (`Pip`, `Prism`, or `Lumen`) in a supporting foreground position.
2. **Preserve Recognition Without Giving Away the Answer (Non-Spoiler Rule):**
   - **DO** capture the building's recognizable silhouette, architectural era, materials (stone, dome, arches, brick), and surrounding park/street trees.
   - **DO NOT** include readable street signs, building nameplates, plaque inscriptions, house numbers, or exact clue-answer details (e.g., if the clue asks *"Count the pillars on the east portico"*, frame the building obliquely through trees rather than a flat front count).
   - **NEVER** render text, letters, or numbers inside generated clue artwork.
3. **Aspect Ratio & Framing:**
   - Generate at `16:9` for banner/clue cards with generous negative space in the lower-left or upper-sky for optional UI badges.

---

## 4. Motion & Animation Rules

- **Ambient, Not Crude:** Replace harsh bouncing/jiggling loops with subtle, smooth state-machine motion (gentle breathing/hovering `2.6s` ease-in-out, soft radar/beacon pulse `1.8s` ease-out, firefly/light shimmer).
- **Accessibility Mandatory:** Every animation MUST respect `@media (prefers-reduced-motion: reduce)` by disabling transforms and falling back to crisp static states.

---

## 5. App Icon Audit: Option A vs. Outdoor Competitors

**Selected Direction:** **Option A** (rounded-square cobalt-to-forest gradient, crisp white map-pin silhouette enclosing an open field book and glowing gold compass star).

### Competitor Comparison
| App | Icon Motif | Palette | Where Option A Stands |
| --- | --- | --- | --- |
| **Geocaching** | Cache box / 4-quadrant pin | Forest green & white | Option A's cobalt-blue + gold star pops sharply against a sea of green outdoor icons. |
| **AllTrails** | Minimalist mountain peak | Electric lime & deep pine | Option A communicates *clues/stories* (open book) + *location* (pin), not just hiking fitness. |
| **Seek (iNaturalist)** | Leaf / camera lens | Leaf green & teal | Option A avoids looking like a plant-ID utility. |
| **Goosechase** | Playful goose mascot | Vibrant multi-color green | Option A scales cleaner across 12-and-under, teens, and adults without feeling juvenile to 18+. |
| **Actionbound** | Graphic compass/target | Blue & orange | Closest palette neighbor; Option A's layered pin + book + star is more distinctive at `48px`. |

### Recommended Polish for Option A
1. **Keep the outer icon clean (no text, max 3 shapes):** Pin + open book + compass star already reads cleanly at `48px` home-screen size.
2. **Adaptive Android Safe Zone:** Keep the pin + star within the center `66%` circle so circular/squircle Android launchers never clip the top of the pin.
3. **Optional Variant Test:** Test a slightly brighter gold rim on the compass star so it pops equally well on dark-mode iOS wallpapers and light-mode Play Store listings.
