"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";

export type AgeBandLook = "explorer" | "pulse" | "field-guide";
export type SpriteId = "sprout" | "rill" | "solis" | "breeze" | "crag" | "prism" | "comet";
export type AuraTier = "natural" | "electric" | "sunburst" | "aurora";
export type SpriteActionId = "idle" | "wave" | "bounce" | "signature";

export interface SpriteActionMeta {
  id: SpriteActionId;
  label: string;
  kind: "Common" | "Unique Emote";
  unlockLabel: string;
}

export interface SpriteMeta {
  id: SpriteId;
  name: string;
  element: string;
  starter: boolean;
  unlockLabel: string;
  signatureName: string;
  srcByBand: Record<AgeBandLook, string>;
  actionFrames?: Partial<Record<SpriteActionId, string>>;
}

export const SPRITE_ACTIONS: SpriteActionMeta[] = [
  { id: "idle", label: "Idle Breath", kind: "Common", unlockLabel: "Starter" },
  { id: "wave", label: "Friendly Wave", kind: "Common", unlockLabel: "Starter" },
  { id: "bounce", label: "Happy Hop", kind: "Common", unlockLabel: "Hunt #1" },
  { id: "signature", label: "Signature Emote", kind: "Unique Emote", unlockLabel: "Pass / Hunt #3" },
];

export const TRAIL_SPRITES: SpriteMeta[] = [
  {
    id: "sprout",
    name: "Sprout",
    element: "Canopy",
    starter: true,
    unlockLabel: "Starter",
    signatureName: "Victory Leaf-Dance",
    srcByBand: {
      explorer: "/looks/sprites/sprout.png",
      pulse: "/looks/sprites/sprout-pulse.png",
      "field-guide": "/looks/sprites/sprout-adult.png",
    },
    actionFrames: {
      wave: "/looks/sprites/sprout-wave.png",
      signature: "/looks/sprites/sprout-dance.png",
    },
  },
  {
    id: "rill",
    name: "Rill",
    element: "Creek",
    starter: true,
    unlockLabel: "Starter",
    signatureName: "Bubble-Splash Swirl",
    srcByBand: {
      explorer: "/looks/sprites/rill.png",
      pulse: "/looks/sprites/rill-pulse.png",
      "field-guide": "/looks/sprites/rill-adult.png",
    },
    actionFrames: {
      wave: "/looks/sprites/rill-wave.png",
      signature: "/looks/sprites/rill-splash.png",
    },
  },
  {
    id: "solis",
    name: "Solis",
    element: "Sunbeam",
    starter: true,
    unlockLabel: "Starter",
    signatureName: "Solar-Burst Jump",
    srcByBand: {
      explorer: "/looks/sprites/solis.png",
      pulse: "/looks/sprites/solis-pulse.png",
      "field-guide": "/looks/sprites/solis-adult.png",
    },
    actionFrames: {
      wave: "/looks/sprites/solis-wave.png",
      signature: "/looks/sprites/solis-burst.png",
    },
  },
  {
    id: "breeze",
    name: "Breeze",
    element: "Sky",
    starter: false,
    unlockLabel: "Hunt #2",
    signatureName: "Cloud-Spin Gust",
    srcByBand: {
      explorer: "/looks/sprites/breeze.png",
      pulse: "/looks/sprites/breeze.png",
      "field-guide": "/looks/sprites/breeze.png",
    },
  },
  {
    id: "crag",
    name: "Crag",
    element: "Canyon",
    starter: false,
    unlockLabel: "Hunt #4",
    signatureName: "Pebble Stomp",
    srcByBand: {
      explorer: "/looks/sprites/crag.png",
      pulse: "/looks/sprites/crag.png",
      "field-guide": "/looks/sprites/crag.png",
    },
  },
  {
    id: "prism",
    name: "Prism",
    element: "Starlight",
    starter: false,
    unlockLabel: "5 km",
    signatureName: "Pulse Radar Spin",
    srcByBand: {
      explorer: "/looks/sprites/prism.png",
      pulse: "/looks/sprites/prism.png",
      "field-guide": "/looks/sprites/prism.png",
    },
  },
  {
    id: "comet",
    name: "Comet",
    element: "Cosmos",
    starter: false,
    unlockLabel: "10 km",
    signatureName: "Starlight Flip",
    srcByBand: {
      explorer: "/looks/sprites/comet.png",
      pulse: "/looks/sprites/comet.png",
      "field-guide": "/looks/sprites/comet.png",
    },
  },
];

export const AURA_STYLES: Record<AuraTier, { label: string; glow: string; ring: string }> = {
  natural: { label: "Daylight", glow: "rgba(255, 255, 255, 0.28)", ring: "#FFFFFF" },
  electric: { label: "Electric Lime", glow: "rgba(200, 242, 58, 0.72)", ring: "#C8F23A" },
  sunburst: { label: "Sunburst Gold", glow: "rgba(255, 212, 94, 0.78)", ring: "#FFD45E" },
  aurora: { label: "Aurora Violet", glow: "rgba(167, 139, 250, 0.78)", ring: "#A78BFA" },
};

export function getSpriteSrc(sprite: SpriteMeta, band: AgeBandLook, action: SpriteActionId = "idle"): string {
  if (band === "explorer" && sprite.actionFrames?.[action]) {
    return sprite.actionFrames[action]!;
  }
  return sprite.srcByBand[band] ?? sprite.srcByBand.explorer;
}

export function AnimatedTrailSprite({
  spriteId,
  band = "explorer",
  aura = "natural",
  unlockedActions = ["idle", "wave", "bounce", "signature"],
  forcedAction,
  size = 104,
  onActionChange,
}: {
  spriteId: SpriteId;
  band?: AgeBandLook;
  aura?: AuraTier;
  unlockedActions?: SpriteActionId[];
  forcedAction?: SpriteActionId | null;
  size?: number;
  onActionChange?: (action: SpriteActionId) => void;
}) {
  const pool: SpriteActionId[] = unlockedActions.length > 0 ? unlockedActions : ["idle"];
  const [idx, setIdx] = useState(0);
  const action: SpriteActionId = forcedAction ?? pool[idx % pool.length];
  const meta = TRAIL_SPRITES.find((s) => s.id === spriteId) ?? TRAIL_SPRITES[0];
  const src = getSpriteSrc(meta, band, action);
  const auraStyle = AURA_STYLES[aura];

  useEffect(() => {
    onActionChange?.(action);
  }, [action, onActionChange]);

  // Randomized idle action cadence (2.8s - 4.1s) from the unlocked pool
  useEffect(() => {
    if (forcedAction) return;
    const delay = 2800 + Math.floor(Math.random() * 1300);
    const id = setTimeout(() => {
      setIdx((prev) => {
        if (pool.length <= 1) return 0;
        const next = Math.floor(Math.random() * pool.length);
        return next === prev ? (prev + 1) % pool.length : next;
      });
    }, delay);
    return () => clearTimeout(id);
  }, [idx, pool.length, forcedAction]);

  function handleTap() {
    setIdx((p) => (p + 1) % pool.length);
  }

  const anim =
    action === "signature"
      ? { y: [0, -14, 0, -10, 0], rotate: [-6, 6, -6, 6, 0], scale: [1, 1.07, 1, 1.05, 1] }
      : action === "bounce"
        ? { y: [0, -13, 0, -6, 0], scale: [1, 1.05, 0.95, 1.02, 1], rotate: [0, -3, 3, 0] }
        : action === "wave"
          ? { y: [0, -4, 0], rotate: [-4, 4, -4] }
          : { y: [0, -4, 0], rotate: [-1.5, 1.5, -1.5], scale: [1, 1.015, 1] };

  return (
    <motion.button
      type="button"
      onClick={handleTap}
      aria-label={`${meta.name} (${action}) — tap for next action`}
      className="relative shrink-0 cursor-pointer select-none focus:outline-none"
      style={{ width: size, height: size }}
      whileTap={{ scale: 0.9 }}
    >
      {action === "signature" && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-1.5 rounded-full border-2"
          style={{ borderColor: auraStyle.ring }}
          animate={{ scale: [0.75, 1.55], opacity: [0.85, 0] }}
          transition={{ duration: 1.25, repeat: Infinity, ease: "easeOut" }}
        />
      )}

      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-2 rounded-full blur-md"
        style={{ background: auraStyle.glow }}
        animate={{ opacity: [0.35, 0.85, 0.35], scale: [0.9, 1.15, 0.9] }}
        transition={{ duration: 2.1, repeat: Infinity, ease: "easeInOut" }}
      />

      <motion.div
        aria-hidden
        className="pointer-events-none absolute bottom-1 left-1/2 h-3 w-14 -translate-x-1/2 rounded-full bg-black/30 blur-[3px]"
        animate={action === "bounce" || action === "signature" ? { scaleX: [1, 0.68, 1], opacity: [0.35, 0.16, 0.35] } : { scaleX: [1, 0.92, 1] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
      />

      <motion.img
        key={`${meta.id}-${band}-${src}`}
        src={src}
        alt={`${meta.name} (${action})`}
        className="relative h-full w-full object-contain drop-shadow-[0_6px_12px_rgba(16,19,31,0.38)]"
        initial={{ scale: 0.9, opacity: 0.75 }}
        animate={{ opacity: 1, ...anim }}
        transition={{
          opacity: { duration: 0.16 },
          y: { duration: action === "signature" ? 1.0 : 1.7, repeat: Infinity, ease: "easeInOut" },
          rotate: { duration: action === "signature" ? 1.0 : 2.1, repeat: Infinity, ease: "easeInOut" },
          scale: { duration: 1.6, repeat: Infinity, ease: "easeInOut" },
        }}
      />
    </motion.button>
  );
}
