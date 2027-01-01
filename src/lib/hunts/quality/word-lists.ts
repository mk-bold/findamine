/** Word lists for the text rules. Compared after normalizing (lowercase, no possessive), some after stemming. */

const list = (words: string): ReadonlySet<string> => new Set(words.trim().split(/\s+/));

export const STOPWORDS = list(`
  a an the and or but nor so of to in on at by for from with into onto over under up down out off near as is are was
  were be been being am it its this that these those there here he she they them his her their you your yours we our i
  me my not no yes do does did done has have had having will would can could should may might must if then than when
  where while which who whom whose what why how all any each every some most more much many one two just only also very
  too about around after before again against between during through because until same other another own such both few
  s t d ll re ve jr sr
`);

/**
 * Words that describe a kind of place, not one place. "The library" does not
 * name the Harold B. Lee Library.
 */
export const GENERIC_PLACE_WORDS = list(`
  building library museum park square plaza center centre hall house home cottage cabin garden gardens tower clock trail
  trailhead path store shop shops market mall commons quad court courtyard field fields stadium arena gym theater theatre
  stage university college campus school academy church chapel cathedral cemetery city town downtown village street
  bridge fountain pond lake river creek stream canal spring springs falls waterfall mountain hill hills canyon cave lava
  tube rock rocks arch cliff mesa valley desert forest grove tree trees beach shore island statue sculpture mural
  monument memorial marker plaque sign gate entrance grounds lobby lawn patio bench view overlook lookout viewpoint
  station depot office post hotel inn cafe restaurant bakery diner bookstore art arts fine life science sciences music
  law business engineering administration student students visitor visitors information north south east west northeast
  northwest southeast southwest upper lower central main old new historic outdoor public national state county utah usa
  byu red white black blue green yellow brown golden gray grey stone brick wood wooden glass big little small great
  grand winter summer spring fall autumn first second third number rec recreation sports tennis water splash duck
`);

export const STREET_TYPES = list("street avenue ave drive lane road rd boulevard blvd parkway way court highway hwy");

/** Words that make a clue concrete: colour, material, sound, texture, shape, body. */
export const SENSORY_WORDS = list(`
  red orange yellow green blue purple pink white black brown gray grey golden silver copper bronze brass gold rust rusty
  brick stone sandstone marble granite concrete glass steel iron metal wood wooden tile plaster paper chalk ink paint
  grease mud sand dust feather bone leather velvet loud quiet silent hum buzz ring bell chime echo quack whisper crunch
  creak smell scent smoke cold warm hot wet dry smooth rough sharp sticky crooked cracked chipped faded carved painted
  polished hollow narrow tall tiny giant enormous round square curved column columns steeple dome arch stairs staircase
  door window roof chimney clock wheel lamp shadow skeleton antler tooth teeth eye eyes hand hands foot feet nose ear
  beard hat boot boots shoe shoes coat snack snacks taxidermy poster posters basement underground cactus cannon carousel
`);

/** Words too common in any hunt to count as a story thread or a callback. */
export const HUNT_WORDS = list(`
  hunt stop stops clue clues hint find found look looking start finish end walk place places spot spots answer question
  campus university building buildings story mystery today player players team learn know think write read take make
  number numbers year years people person thing things something anything everything time first last next earliest order
  right left north south east west side near close part call called name named word words sentence sentences visit
  photo primer finished built build good great city town minute minutes mile miles street drive come came goes going
  still even every head point piece idea detail details want need more most away back
`);

/** Phrases that read as machine-written or brochure copy. Matched as whole words, any case. */
export const STOCK_PHRASES: readonly string[] = [
  "hidden gem",
  "rich tapestry",
  "rich history",
  "step back in time",
  "step into",
  "stepped back in time",
  "embark on",
  "adventure awaits",
  "awaits you",
  "secrets await",
  "unlock the secrets",
  "uncover the secrets",
  "unravel the mystery",
  "delve into",
  "dive into the",
  "nestled",
  "bustling",
  "vibrant",
  "testament to",
  "stands as a",
  "beacon of",
  "treasure trove",
  "in plain sight",
  "whispers of the past",
  "echoes of the past",
  "if these walls could talk",
  "keep your eyes peeled",
  "little did they know",
  "more than just a",
  "not just a",
  "whether you're a",
  "immerse yourself",
  "journey through",
  "a journey of",
  "where history comes alive",
  "come alive",
  "iconic",
  "must-see",
  "breathtaking",
  "ready to explore",
  "let's explore",
  "are you ready",
  "seasoned explorer",
  "put your skills to the test",
];
