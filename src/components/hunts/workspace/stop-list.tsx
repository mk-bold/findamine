"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { routeStats } from "@/lib/hunts/workspace/route-stats";
import type { Stop } from "@/lib/hunts/workspace/types";
import { cn } from "@/lib/utils/cn";

export const stopName = (stop: Stop): string => stop.place.name.trim() || "New stop";

interface StopListProps {
  stops: readonly Stop[];
  selectedId: string | null;
  /** How many things each stop still needs, by id. Null until the checker has loaded. */
  toFix: ReadonlyMap<string, number> | null;
  /** False when stops can't be added, removed or reordered. */
  canArrange: boolean;
  adding: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, to: number) => void;
  onToggleAdd: () => void;
}

export function StopList({ stops, selectedId, toFix, canArrange, adding, onSelect, onMove, onToggleAdd }: StopListProps) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const { minutes, miles } = routeStats(stops);
  const endDrag = () => {
    setDragged(null);
    setOver(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="m-0 font-[family-name:var(--font-display)] text-xl font-semibold">
          {stops.length === 1 ? "1 stop" : `${stops.length} stops`}
        </h2>
        {stops.length > 1 && (
          <span className="text-sm tabular-nums text-themed-muted">
            About {minutes} min, {miles.toFixed(1)} mi
          </span>
        )}
      </div>
      {stops.length === 0 && (
        <p className="m-0 text-base text-themed-muted">Add your first stop: search for a place, or choose Add a stop and click the map.</p>
      )}
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {stops.map((stop, i) => (
          <StopRow
            key={stop.id}
            stop={stop}
            number={i + 1}
            last={i === stops.length - 1}
            selected={stop.id === selectedId}
            toFix={toFix ? (toFix.get(stop.id) ?? 0) : null}
            canArrange={canArrange}
            dropTarget={over === stop.id && dragged !== stop.id}
            onSelect={() => onSelect(stop.id)}
            onMove={(to) => onMove(stop.id, to)}
            drag={{
              onDragStart: (e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", stopName(stop));
                setDragged(stop.id);
              },
              onDragOver: (e) => {
                if (!dragged) return;
                e.preventDefault();
                setOver(stop.id);
              },
              onDrop: (e) => {
                e.preventDefault();
                if (dragged) onMove(dragged, i);
                endDrag();
              },
              onDragEnd: endDrag,
            }}
          />
        ))}
      </ol>
      {canArrange && (
        <button
          type="button"
          aria-pressed={adding}
          onClick={onToggleAdd}
          className="min-h-12 rounded-[14px] border-2 border-dashed border-[#8A8371] bg-transparent text-[15px] font-semibold text-themed-text transition-colors duration-150 hover:bg-themed-text/5"
        >
          {adding ? "Cancel adding" : "Add a stop"}
        </button>
      )}
    </div>
  );
}

interface StopRowProps {
  stop: Stop;
  number: number;
  last: boolean;
  selected: boolean;
  toFix: number | null;
  canArrange: boolean;
  dropTarget: boolean;
  onSelect: () => void;
  onMove: (to: number) => void;
  drag: Pick<React.ComponentProps<"li">, "onDragStart" | "onDragOver" | "onDrop" | "onDragEnd">;
}

function StopRow({ stop, number, last, selected, toFix, canArrange, dropTarget, onSelect, onMove, drag }: StopRowProps) {
  const name = stopName(stop);
  return (
    <li
      draggable={canArrange}
      {...(canArrange ? drag : {})}
      className={cn(
        "flex items-stretch rounded-2xl border-2 bg-surface transition-colors duration-150",
        selected ? "border-ink" : dropTarget ? "border-brand" : "border-themed-border",
        canArrange && "lg:cursor-grab"
      )}
    >
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className="flex min-h-[68px] min-w-0 flex-1 items-center gap-3 rounded-[14px] py-2.5 pl-3 pr-1 text-left"
      >
        <span
          className={cn(
            "flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[15px] font-bold tabular-nums text-white",
            selected ? "bg-brand" : toFix === 0 ? "bg-juniper" : "bg-themed-muted"
          )}
        >
          {number}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="break-words text-[15px] font-semibold leading-tight">{name}</span>
          {toFix !== null && (
            <span className={cn("text-[13px]", toFix ? "text-brand-dark" : "text-juniper")}>{toFix ? `${toFix} to fix` : "Ready"}</span>
          )}
        </span>
      </button>
      {canArrange && (
        <div className="flex flex-col justify-center">
          <MoveButton label={`Move ${name} up`} disabled={number === 1} onClick={() => onMove(number - 2)} up />
          <MoveButton label={`Move ${name} down`} disabled={last} onClick={() => onMove(number)} />
        </div>
      )}
    </li>
  );
}

/** aria-disabled rather than disabled: at the end of the list the button would otherwise drop keyboard focus. */
function MoveButton({ label, disabled, onClick, up = false }: { label: string; disabled: boolean; onClick: () => void; up?: boolean }) {
  const Icon = up ? ChevronUp : ChevronDown;
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={disabled}
      onClick={disabled ? undefined : onClick}
      className="flex h-11 w-11 items-center justify-center rounded-xl text-themed-muted hover:text-themed-text aria-disabled:cursor-default aria-disabled:opacity-30"
    >
      <Icon className="h-4 w-4" strokeWidth={2.4} aria-hidden="true" />
    </button>
  );
}
