import { HuntCard } from "@/components/ui/hunt-card";
import type { HuntCardData } from "@/lib/hunts/card-data";
import { SectionHeader } from "./section-header";

/**
 * "From your classes": hunts by the teachers of the classes the player joined
 * with a class code, including ones still waiting for review that Discover
 * doesn't list. Renders nothing when the player is in no class or the class
 * has nothing to play, so most players never see an empty box.
 */
export function ClassHunts({ hunts }: { hunts: HuntCardData[] }) {
  if (hunts.length === 0) return null;
  const single = hunts.length === 1;

  // Same box and carousel as "Near you" (components/home/near-you.tsx).
  return (
    <section aria-labelledby="home-class-hunts" className="mx-4 mt-7">
      <SectionHeader id="home-class-hunts" title="From your classes" className="px-1" />
      <ul className="fm-no-scrollbar -mx-4 my-0 flex snap-x snap-mandatory scroll-px-4 list-none gap-3 overflow-x-auto px-4 pb-1" aria-label="Hunts from your classes">
        {hunts.map((hunt) => (
          <li key={hunt.id} className={single ? "w-full snap-start" : "shrink-0 snap-start"}>
            <HuntCard hunt={hunt} variant="shelf" className={single ? "w-full" : undefined} />
          </li>
        ))}
      </ul>
    </section>
  );
}
