import { TopoCover, toneForHunt } from "@/components/ui/topo-cover";
import { cn } from "@/lib/utils/cn";

const INITIAL_TONE = { blaze: "text-brand-dark", juniper: "text-juniper-deep", sky: "text-link-dark" } as const;

/** A group's own patch of map, the same colour everywhere the group appears. Decorative: the name is beside it. */
export function GroupMark({ id, name, className }: { id: string; name: string; className?: string }) {
  const tone = toneForHunt(id);
  return (
    <span aria-hidden="true" className="shrink-0">
      <TopoCover tone={tone} className={cn("flex h-14 w-14 items-center justify-center rounded-2xl", className)}>
        <span className={cn("font-[family-name:var(--font-display)] text-2xl font-semibold", INITIAL_TONE[tone])}>
          {[...name.trim()][0]?.toUpperCase()}
        </span>
      </TopoCover>
    </span>
  );
}
