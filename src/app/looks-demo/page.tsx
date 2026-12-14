"use client";

import React, { useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import Confetti from "react-confetti";
import {
  AnimatedTrailSprite,
  AURA_STYLES,
  getSpriteSrc,
  SPRITE_ACTIONS,
  TRAIL_SPRITES,
  type AgeBandLook,
  type AuraTier,
  type SpriteActionId,
  type SpriteId,
  type SpriteMeta,
} from "@/components/looks/animated-helpers";
import {
  AVATAR_GEARS,
  AVATAR_HATS,
  AVATAR_OUTFITS,
  AVATAR_SKINS,
  ExplorerAvatar,
  type AvatarConfig,
} from "@/components/looks/explorer-avatar";
import { hapticImpact, hapticSuccess } from "@/lib/native/haptics";

type ThemeKey = "explorer" | "pulse-night" | "pulse-day" | "field-guide";
type ScreenKey = "discover" | "clue" | "avatar" | "unlocks" | "celebrate";

interface ThemeSpec {
  label: string;
  bg: string;
  card: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
  pillBg: string;
  pillText: string;
  homeImg: string;
  clueImg: string;
  wrapupImg: string;
}

const THEMES: Record<ThemeKey, ThemeSpec> = {
  explorer: {
    label: "Explorer (<=12)",
    bg: "#FFF6DF",
    card: "#FFFFFF",
    border: "#EAD9AE",
    text: "#1F1B4B",
    muted: "#575283",
    accent: "#2554D9",
    accentText: "#FFFFFF",
    pillBg: "#FFD45E",
    pillText: "#1F1B4B",
    homeImg: "/looks/explorer-home.jpg",
    clueImg: "/looks/explorer-clue.jpg",
    wrapupImg: "/looks/explorer-wrapup.jpg",
  },
  "pulse-night": {
    label: "Pulse Night (13-17)",
    bg: "#0C0F1D",
    card: "#161A2E",
    border: "#2C3254",
    text: "#F3F4FA",
    muted: "#A9B0C8",
    accent: "#C8F23A",
    accentText: "#10131F",
    pillBg: "#2B1F86",
    pillText: "#FFFFFF",
    homeImg: "/looks/pulse-bg.jpg",
    clueImg: "/looks/pulse-bg.jpg",
    wrapupImg: "/looks/pulse-bg.jpg",
  },
  "pulse-day": {
    label: "Pulse Day (13-17)",
    bg: "#F3F4FB",
    card: "#FFFFFF",
    border: "#DADDEC",
    text: "#10131F",
    muted: "#555C78",
    accent: "#5335D9",
    accentText: "#FFFFFF",
    pillBg: "#EAE6FF",
    pillText: "#3A22A8",
    homeImg: "/looks/pulse-bg.jpg",
    clueImg: "/looks/pulse-bg.jpg",
    wrapupImg: "/looks/pulse-bg.jpg",
  },
  "field-guide": {
    label: "Field Guide (18+)",
    bg: "#FAF7F0",
    card: "#FFFFFF",
    border: "#E6E0D4",
    text: "#1C2430",
    muted: "#5B6472",
    accent: "#C2410C",
    accentText: "#FFFFFF",
    pillBg: "#DCEBE4",
    pillText: "#1F4D3D",
    homeImg: "/looks/field-guide-bg.jpg",
    clueImg: "/looks/field-guide-bg.jpg",
    wrapupImg: "/looks/field-guide-bg.jpg",
  },
};

export default function LooksDemoPage() {
  const [theme, setTheme] = useState<ThemeKey>("explorer");
  const [screen, setScreen] = useState<ScreenKey>("discover");
  const [spriteId, setSpriteId] = useState<SpriteId>("sprout");
  const [unlockedIds, setUnlockedIds] = useState<SpriteId[]>(["sprout", "rill", "solis"]);
  const [unlockedActions, setUnlockedActions] = useState<SpriteActionId[]>(["idle", "wave", "bounce", "signature"]);
  const [forcedAction, setForcedAction] = useState<SpriteActionId | null>(null);
  const [newlyUnlocked, setNewlyUnlocked] = useState<SpriteMeta | null>(null);
  const [aura, setAura] = useState<AuraTier>("sunburst");
  const [currentAction, setCurrentAction] = useState<SpriteActionId>("idle");
  const [heatStep, setHeatStep] = useState<number>(1);
  const [celebrating, setCelebrating] = useState<boolean>(false);
  const [gemHintOpen, setGemHintOpen] = useState<boolean>(false);
  const [pureStops, setPureStops] = useState<number>(3);
  const [assistStops, setAssistStops] = useState<number>(1);
  const [avatar, setAvatar] = useState<AvatarConfig>({
    skin: "#E6B48A",
    hat: "cap",
    outfit: "cobalt",
    gear: "binoculars",
    name: "You",
  });

  const t = THEMES[theme];
  const band: AgeBandLook =
    theme === "pulse-night" || theme === "pulse-day" ? "pulse" : theme === "field-guide" ? "field-guide" : "explorer";
  const activeSprite = TRAIL_SPRITES.find((s) => s.id === spriteId) ?? TRAIL_SPRITES[0];
  const nextLocked = TRAIL_SPRITES.find((s) => !unlockedIds.includes(s.id));
  const heatLabels = ["Cool (45m)", "Warm (24m)", "Hot! (9m)", "Right Here! (2m)"];

  async function triggerUnlock(target?: SpriteMeta) {
    const sprite = target ?? nextLocked;
    if (!sprite) return;
    setUnlockedIds((prev) => (prev.includes(sprite.id) ? prev : [...prev, sprite.id]));
    setSpriteId(sprite.id);
    setNewlyUnlocked(sprite);
    setCelebrating(true);
    await hapticSuccess();
    setTimeout(() => setCelebrating(false), 3200);
  }

  async function handleGetCloser() {
    const next = heatStep < 3 ? heatStep + 1 : 0;
    setHeatStep(next);
    await hapticImpact(next >= 2 ? "medium" : "light");
  }

  async function handleFoundIt() {
    setPureStops((n) => n + 1);
    setScreen("celebrate");
    setCelebrating(true);
    await hapticSuccess();
    setTimeout(() => setCelebrating(false), 4000);
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="min-h-screen px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))] transition-colors duration-300"
        style={{ backgroundColor: t.bg, color: t.text }}
      >
        {celebrating && (
          <div className="pointer-events-none fixed inset-0 z-50">
            <Confetti recycle={false} numberOfPieces={160} />
          </div>
        )}

        <div className="mx-auto max-w-md space-y-3">
          {/* Theme Switcher */}
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(THEMES) as ThemeKey[]).map((key) => {
              const active = theme === key;
              return (
                <button
                  key={key}
                  onClick={() => {
                    setTheme(key);
                    if (key === "pulse-night" || key === "pulse-day") {
                      setAura("electric");
                    } else if (key === "field-guide") {
                      setAura("natural");
                    } else {
                      setAura("sunburst");
                    }
                    hapticImpact("light");
                  }}
                  className="rounded-full px-3 py-1.5 text-xs font-semibold transition-transform active:scale-95"
                  style={{
                    backgroundColor: active ? t.accent : t.card,
                    color: active ? t.accentText : t.text,
                    border: `1px solid ${active ? t.accent : t.border}`,
                  }}
                >
                  {THEMES[key].label}
                </button>
              );
            })}
          </div>

          {/* Sprite Unlock Reveal Modal */}
          <AnimatePresence>
            {newlyUnlocked && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
                onClick={() => setNewlyUnlocked(null)}
              >
                <motion.div
                  initial={{ scale: 0.65, rotate: -6, y: 24 }}
                  animate={{ scale: 1, rotate: 0, y: 0 }}
                  exit={{ scale: 0.85, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 280, damping: 18 }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-xs rounded-3xl p-5 text-center shadow-2xl"
                  style={{ backgroundColor: t.card, border: `2px solid ${t.accent}` }}
                >
                  <div className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: t.muted }}>
                    New Sprite Unlocked! ({newlyUnlocked.unlockLabel})
                  </div>
                  <motion.img
                    src={getSpriteSrc(newlyUnlocked, band)}
                    alt={newlyUnlocked.name}
                    className="mx-auto my-3 h-28 w-28 object-contain"
                    animate={{ y: [0, -10, 0], rotate: [-4, 4, -4] }}
                    transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
                  />
                  <div className="text-lg font-extrabold">{newlyUnlocked.name}</div>
                  <div className="mt-1 text-xs" style={{ color: t.muted }}>
                    {newlyUnlocked.element} Helper is now ready to join your hunts!
                  </div>
                  <button
                    onClick={() => setNewlyUnlocked(null)}
                    className="mt-4 w-full rounded-xl py-2.5 text-xs font-bold"
                    style={{ backgroundColor: t.accent, color: t.accentText }}
                  >
                    Equip {newlyUnlocked.name}
                  </button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Sprite Picker Strip (3 Starters + 4 Progression Unlocks) */}
          <div
            className="rounded-2xl p-2.5"
            style={{ backgroundColor: t.card, border: `1px solid ${t.border}` }}
          >
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[11px] font-bold">
                3 Starters + Unlocks ({unlockedIds.length}/{TRAIL_SPRITES.length})
              </span>
              {nextLocked ? (
                <button
                  onClick={() => triggerUnlock(nextLocked)}
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold transition-transform active:scale-95"
                  style={{ backgroundColor: t.pillBg, color: t.pillText }}
                >
                  Unlock {nextLocked.name}
                </button>
              ) : (
                <span className="text-[10px] font-semibold" style={{ color: t.muted }}>
                  All Unlocked!
                </span>
              )}
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {TRAIL_SPRITES.map((s) => {
                const selected = s.id === spriteId;
                const unlocked = unlockedIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    onClick={() => {
                      if (unlocked) {
                        setSpriteId(s.id);
                        hapticImpact("light");
                      } else {
                        triggerUnlock(s);
                      }
                    }}
                    className="relative flex w-14 shrink-0 flex-col items-center rounded-xl p-1 transition-transform active:scale-95"
                    style={{
                      backgroundColor: selected ? t.pillBg : "transparent",
                      border: `1px solid ${selected ? t.accent : t.border}`,
                      opacity: unlocked ? 1 : 0.62,
                    }}
                  >
                    <img
                      src={getSpriteSrc(s, band)}
                      alt={s.name}
                      className={`h-8 w-8 object-contain ${unlocked ? "" : "grayscale"}`}
                    />
                    <span className="mt-0.5 text-[9px] font-bold">{s.name}</span>
                    {!unlocked && (
                      <span className="text-[7.5px] font-semibold" style={{ color: t.muted }}>
                        {s.unlockLabel}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Bright Aura Unlocks */}
            <div className="mt-2 flex flex-wrap items-center gap-1 px-0.5">
              <span className="mr-1 text-[10px] font-bold" style={{ color: t.muted }}>
                Bright Aura:
              </span>
              {(Object.keys(AURA_STYLES) as AuraTier[]).map((tier) => {
                const active = aura === tier;
                return (
                  <button
                    key={tier}
                    onClick={() => {
                      setAura(tier);
                      hapticImpact("light");
                    }}
                    className="rounded-full px-2 py-0.5 text-[10px] font-bold transition-transform active:scale-95"
                    style={{
                      backgroundColor: active ? t.accent : t.bg,
                      color: active ? t.accentText : t.text,
                      border: `1px solid ${active ? t.accent : t.border}`,
                    }}
                  >
                    {AURA_STYLES[tier].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Screen Tabs */}
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                ["discover", "Discover"],
                ["clue", "Hunt"],
                ["avatar", "Avatar"],
                ["unlocks", "Unlocks"],
                ["celebrate", "Found It"],
              ] as [ScreenKey, string][]
            ).map(([key, label]) => {
              const active = screen === key;
              return (
                <button
                  key={key}
                  onClick={() => {
                    setScreen(key);
                    hapticImpact("light");
                  }}
                  className="rounded-xl py-2 text-[11px] font-bold transition-transform active:scale-95"
                  style={{
                    backgroundColor: active ? t.accent : t.card,
                    color: active ? t.accentText : t.text,
                    border: `1px solid ${active ? t.accent : t.border}`,
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Animated Screen Stage */}
          <AnimatePresence mode="wait">
            <motion.div
              key={`${theme}-${screen}`}
              initial={{ opacity: 0, y: 10, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.985 }}
              transition={{ type: "spring", stiffness: 320, damping: 26 }}
              className="space-y-3"
            >
              {screen === "discover" && (
                <>
                  <div
                    className="relative overflow-hidden rounded-2xl"
                    style={{ border: `1px solid ${t.border}` }}
                  >
                    <motion.img
                      src={t.homeImg}
                      alt={t.label}
                      className="h-60 w-full object-cover"
                      animate={{ scale: [1, 1.03, 1] }}
                      transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
                    />

                    {/* Environment animations per theme */}
                    {theme === "explorer" && (
                      <>
                        <motion.button
                          type="button"
                          onClick={() => {
                            setGemHintOpen((v) => !v);
                            hapticImpact("medium");
                          }}
                          aria-label="Tap Clue Gem for a hint"
                          className="absolute right-[31%] top-[18%] h-14 w-14 cursor-pointer rounded-full focus:outline-none"
                          style={{
                            background:
                              "radial-gradient(circle, rgba(255,232,128,0.78) 0%, rgba(255,232,128,0) 72%)",
                          }}
                          animate={{ scale: [0.85, 1.4, 0.85], opacity: [0.45, 0.95, 0.45] }}
                          transition={{ duration: 2.3, repeat: Infinity, ease: "easeInOut" }}
                        />
                        <motion.span
                          aria-hidden
                          className="pointer-events-none absolute right-[25%] top-[43%] h-3 w-3 rounded-full bg-white/85 blur-[1px]"
                          animate={{ scale: [0.4, 1.3, 0.4], opacity: [0.1, 0.9, 0.1] }}
                          transition={{ duration: 2.1, repeat: Infinity, ease: "easeInOut" }}
                        />
                        <motion.span
                          aria-hidden
                          className="pointer-events-none absolute right-[10%] top-[56%] h-3 w-3 rounded-full bg-amber-200/90 blur-[1px]"
                          animate={{ scale: [0.4, 1.25, 0.4], opacity: [0.15, 0.85, 0.15] }}
                          transition={{ duration: 2.7, delay: 0.7, repeat: Infinity, ease: "easeInOut" }}
                        />
                        <motion.div
                          aria-hidden
                          className="pointer-events-none absolute bottom-[8%] right-[12%] h-5 w-24 rounded-full bg-cyan-200/25 blur-sm"
                          animate={{ x: [-6, 6, -6], opacity: [0.25, 0.6, 0.25] }}
                          transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
                        />
                      </>
                    )}

                    {(theme === "pulse-night" || theme === "pulse-day") && (
                      <>
                        <motion.div
                          aria-hidden
                          className="pointer-events-none absolute bottom-[12%] right-[30%] h-8 w-8 rounded-full"
                          style={{
                            background:
                              "radial-gradient(circle, rgba(200,242,58,0.75) 0%, rgba(200,242,58,0) 70%)",
                          }}
                          animate={{ scale: [0.8, 1.5, 0.8], opacity: [0.4, 0.95, 0.4] }}
                          transition={{ duration: 1.9, repeat: Infinity, ease: "easeInOut" }}
                        />
                        <motion.div
                          aria-hidden
                          className="pointer-events-none absolute bottom-[27%] right-[40%] h-5 w-5 rounded-full"
                          style={{
                            background:
                              "radial-gradient(circle, rgba(200,242,58,0.65) 0%, rgba(200,242,58,0) 70%)",
                          }}
                          animate={{ scale: [0.8, 1.4, 0.8], opacity: [0.3, 0.85, 0.3] }}
                          transition={{ duration: 2.2, delay: 0.5, repeat: Infinity, ease: "easeInOut" }}
                        />
                      </>
                    )}

                    {theme === "field-guide" && (
                      <motion.div
                        aria-hidden
                        className="pointer-events-none absolute left-[8%] top-[36%] h-6 w-36 rounded-full bg-white/30 blur-md"
                        animate={{ x: [-10, 14, -10], opacity: [0.25, 0.55, 0.25] }}
                        transition={{ duration: 6.5, repeat: Infinity, ease: "easeInOut" }}
                      />
                    )}

                    {/* Floating glowing dots across all themes */}
                    {[
                      { left: "24%", top: "24%", dur: 4.1, dx: 10, dy: -12 },
                      { left: "50%", top: "40%", dur: 4.9, dx: -12, dy: -10 },
                      { left: "76%", top: "34%", dur: 4.4, dx: 8, dy: -14 },
                    ].map((m, idx) => (
                      <motion.span
                        key={idx}
                        aria-hidden
                        className="pointer-events-none absolute h-2 w-2 rounded-full"
                        style={{
                          left: m.left,
                          top: m.top,
                          backgroundColor: AURA_STYLES[aura].ring,
                          boxShadow: `0 0 8px ${AURA_STYLES[aura].ring}`,
                        }}
                        animate={{
                          x: [0, m.dx, 0],
                          y: [0, m.dy, 0],
                          opacity: [0.2, 0.95, 0.2],
                          scale: [0.7, 1.3, 0.7],
                        }}
                        transition={{ duration: m.dur, repeat: Infinity, ease: "easeInOut" }}
                      />
                    ))}

                    {theme === "explorer" && gemHintOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="absolute left-2.5 right-2.5 top-2.5 z-20 rounded-xl px-3 py-2 text-[11px] font-semibold backdrop-blur-md"
                        style={{ backgroundColor: "rgba(31, 27, 75, 0.9)", color: "#FFD45E" }}
                      >
                        Clue Gem: &ldquo;Check the wooden bridge planks—tap again to close!&rdquo;
                      </motion.div>
                    )}

                    {/* Avatar + 3D Sprite Duo */}
                    <div className="absolute bottom-1.5 left-1.5 z-10 flex items-end gap-1">
                      <ExplorerAvatar config={avatar} size={76} onTap={() => hapticImpact("light")} />
                      <AnimatedTrailSprite
                        spriteId={spriteId}
                        band={band}
                        aura={aura}
                        unlockedActions={unlockedActions}
                        forcedAction={forcedAction}
                        size={96}
                        onActionChange={(a) => setCurrentAction(a)}
                      />
                      <motion.div
                        animate={{ y: [0, -3, 0] }}
                        transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
                        className="mb-2 max-w-[165px] rounded-xl px-2 py-1.5 text-[10px] font-semibold backdrop-blur-md"
                        style={{ backgroundColor: "rgba(16, 19, 31, 0.84)", color: "#FFFFFF" }}
                      >
                        {activeSprite.name} (
                        {currentAction === "signature" ? activeSprite.signatureName : currentAction}
                        )
                      </motion.div>
                    </div>
                  </div>

                  <div
                    className="rounded-2xl p-4"
                    style={{ backgroundColor: t.card, border: `1px solid ${t.border}` }}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold">Sprite Emote Wheel (Common &amp; Unique)</span>
                      <button
                        onClick={() => setForcedAction(null)}
                        className="text-[10px] font-bold underline"
                        style={{ color: t.muted }}
                      >
                        {forcedAction ? "Resume Random" : "Auto-Randomizing"}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SPRITE_ACTIONS.map((act) => {
                        const unlocked = unlockedActions.includes(act.id);
                        const label = act.id === "signature" ? activeSprite.signatureName : act.label;
                        const active = (forcedAction ?? currentAction) === act.id;
                        return (
                          <button
                            key={act.id}
                            onClick={() => {
                              if (!unlocked) {
                                setUnlockedActions((prev) => [...prev, act.id]);
                              }
                              setForcedAction(act.id);
                              hapticImpact(act.id === "signature" ? "medium" : "light");
                            }}
                            className="rounded-xl px-2.5 py-2 text-left transition-transform active:scale-95"
                            style={{
                              backgroundColor: active ? t.pillBg : t.bg,
                              border: `1px solid ${active ? t.accent : t.border}`,
                            }}
                          >
                            <div className="text-[11px] font-bold">{label}</div>
                            <div className="text-[9px]" style={{ color: t.muted }}>
                              {act.kind} &bull; {unlocked ? "Unlocked" : act.unlockLabel}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-3 text-base font-bold">Creekside &amp; Rotunda Trail</div>
                    <div className="mt-1 text-xs" style={{ color: t.muted }}>
                      6 stops &bull; Co-op friendly &bull; ~25 min walk
                    </div>
                    <button
                      onClick={() => setScreen("clue")}
                      className="mt-3 w-full rounded-xl py-2.5 text-sm font-bold transition-transform active:scale-95"
                      style={{ backgroundColor: t.accent, color: t.accentText }}
                    >
                      Start Adventure
                    </button>
                  </div>
                </>
              )}

              {screen === "clue" && (
                <>
                  <div
                    className="relative overflow-hidden rounded-2xl"
                    style={{ border: `1px solid ${t.border}` }}
                  >
                    <motion.img
                      src={t.clueImg}
                      alt="Clue spot"
                      className="h-44 w-full object-cover"
                      animate={{ scale: [1, 1.03, 1] }}
                      transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
                    />
                    <div
                      className="absolute right-2.5 top-2.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
                      style={{ backgroundColor: t.pillBg, color: t.pillText }}
                    >
                      {heatLabels[heatStep]}
                    </div>
                    <div className="absolute bottom-1.5 left-2 flex items-end gap-1">
                      <ExplorerAvatar config={avatar} size={62} />
                      <AnimatedTrailSprite spriteId={spriteId} band={band} aura={aura} size={68} />
                    </div>
                  </div>

                  <div
                    className="rounded-2xl p-4"
                    style={{ backgroundColor: t.card, border: `1px solid ${t.border}` }}
                  >
                    <div className="text-sm font-bold">Stop 3: The Domed Hall</div>
                    <div className="mt-1 text-xs" style={{ color: t.muted }}>
                      Walk past the stone arches. How many tall columns support the front portico?
                    </div>

                    <div className="mt-3 flex gap-2">
                      <button
                        onClick={handleGetCloser}
                        className="flex-1 rounded-xl py-2.5 text-xs font-bold transition-transform active:scale-95"
                        style={{ backgroundColor: t.pillBg, color: t.pillText }}
                      >
                        Pulse Proximity ({heatStep + 1}/4)
                      </button>
                      <button
                        onClick={handleFoundIt}
                        className="flex-1 rounded-xl py-2.5 text-xs font-bold transition-transform active:scale-95"
                        style={{ backgroundColor: t.accent, color: t.accentText }}
                      >
                        I Found It!
                      </button>
                    </div>
                    <button
                      onClick={() => {
                        setAssistStops((n) => n + 1);
                        hapticImpact("light");
                      }}
                      className="mt-2 w-full rounded-xl py-2 text-[11px] font-semibold"
                      style={{ backgroundColor: t.bg, border: `1px solid ${t.border}` }}
                    >
                      Ask {activeSprite.name} for a Teamwork Nudge
                    </button>
                  </div>
                </>
              )}

              {screen === "avatar" && (
                <div
                  className="space-y-3 rounded-2xl p-4"
                  style={{ backgroundColor: t.card, border: `1px solid ${t.border}` }}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-bold">Explorer Avatar Studio</div>
                      <div className="text-[11px]" style={{ color: t.muted }}>
                        How teammates see you + your {activeSprite.name} helper
                      </div>
                    </div>
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                      style={{ backgroundColor: t.pillBg, color: t.pillText }}
                    >
                      Sub-Game
                    </span>
                  </div>

                  <div
                    className="flex items-center justify-center gap-3 rounded-2xl py-3"
                    style={{ backgroundColor: t.bg, border: `1px solid ${t.border}` }}
                  >
                    <ExplorerAvatar config={avatar} size={102} onTap={() => hapticImpact("light")} />
                    <AnimatedTrailSprite spriteId={spriteId} band={band} aura={aura} size={96} />
                  </div>

                  {/* Skin Tone */}
                  <div>
                    <div className="mb-1 text-[10px] font-bold" style={{ color: t.muted }}>
                      Skin Tone
                    </div>
                    <div className="flex gap-2">
                      {AVATAR_SKINS.map((s) => (
                        <button
                          key={s.color}
                          onClick={() => {
                            setAvatar({ ...avatar, skin: s.color });
                            hapticImpact("light");
                          }}
                          className="h-7 w-7 rounded-full transition-transform active:scale-90"
                          style={{
                            backgroundColor: s.color,
                            border: avatar.skin === s.color ? `3px solid ${t.accent}` : `1px solid ${t.border}`,
                          }}
                          aria-label={s.label}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Hats & Collab Headwear */}
                  <div>
                    <div className="mb-1 text-[10px] font-bold" style={{ color: t.muted }}>
                      Headwear (Earned &amp; Partner Collabs)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {AVATAR_HATS.map((h) => {
                        const active = avatar.hat === h.id;
                        return (
                          <button
                            key={h.id}
                            onClick={() => {
                              setAvatar({ ...avatar, hat: h.id });
                              hapticImpact("light");
                            }}
                            className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                            style={{
                              backgroundColor: active ? t.accent : t.bg,
                              color: active ? t.accentText : t.text,
                              border: `1px solid ${active ? t.accent : t.border}`,
                            }}
                          >
                            {h.label} ({h.tag})
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Outfits & Gear */}
                  <div>
                    <div className="mb-1 text-[10px] font-bold" style={{ color: t.muted }}>
                      Trail Jacket &amp; Gear
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {AVATAR_OUTFITS.map((o) => {
                        const active = avatar.outfit === o.id;
                        return (
                          <button
                            key={o.id}
                            onClick={() => {
                              setAvatar({ ...avatar, outfit: o.id });
                              hapticImpact("light");
                            }}
                            className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                            style={{
                              backgroundColor: active ? t.accent : t.bg,
                              color: active ? t.accentText : t.text,
                              border: `1px solid ${active ? t.accent : t.border}`,
                            }}
                          >
                            {o.label}
                          </button>
                        );
                      })}
                      {AVATAR_GEARS.map((g) => {
                        const active = avatar.gear === g.id;
                        return (
                          <button
                            key={g.id}
                            onClick={() => {
                              setAvatar({ ...avatar, gear: g.id });
                              hapticImpact("light");
                            }}
                            className="rounded-full px-2.5 py-1 text-[10px] font-bold"
                            style={{
                              backgroundColor: active ? t.pillBg : t.bg,
                              color: active ? t.pillText : t.text,
                              border: `1px solid ${active ? t.accent : t.border}`,
                            }}
                          >
                            {g.label} ({g.tag})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {screen === "unlocks" && (
                <div
                  className="space-y-3 rounded-2xl p-4"
                  style={{ backgroundColor: t.card, border: `1px solid ${t.border}` }}
                >
                  <div className="text-sm font-bold">Progression &amp; SDT Rewards</div>

                  <div
                    className="rounded-xl p-3"
                    style={{ backgroundColor: t.bg, border: `1px solid ${t.border}` }}
                  >
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>Trail Momentum: 4-Day Streak</span>
                      <span style={{ color: t.muted }}>1 Shield Active</span>
                    </div>
                    <div className="mt-1 text-[11px]" style={{ color: t.muted }}>
                      Zero-anxiety streaks: missed days never hurt {activeSprite.name}.
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div
                      className="rounded-xl p-3"
                      style={{ backgroundColor: t.bg, border: `1px solid ${t.border}` }}
                    >
                      <div className="text-[10px] font-bold" style={{ color: t.muted }}>
                        PURE DISCOVERY
                      </div>
                      <div className="mt-0.5 text-lg font-extrabold">{pureStops} Stops</div>
                    </div>
                    <div
                      className="rounded-xl p-3"
                      style={{ backgroundColor: t.bg, border: `1px solid ${t.border}` }}
                    >
                      <div className="text-[10px] font-bold" style={{ color: t.muted }}>
                        TEAMWORK ASSIST
                      </div>
                      <div className="mt-0.5 text-lg font-extrabold">{assistStops} Stops</div>
                    </div>
                  </div>

                  <div
                    className="rounded-xl p-3"
                    style={{ backgroundColor: t.bg, border: `1px solid ${t.border}` }}
                  >
                    <div className="text-xs font-bold">Cosmetic &amp; Partner Collaborations</div>
                    <div className="mt-1 text-[11px]" style={{ color: t.muted }}>
                      Earned Bright Auras + optional Museum / National Park cosmetic packs (parent-gated for &le;12, never pay-to-win).
                    </div>
                  </div>
                </div>
              )}

              {screen === "celebrate" && (
                <>
                  <div
                    className="relative overflow-hidden rounded-2xl"
                    style={{ border: `1px solid ${t.border}` }}
                  >
                    <motion.img
                      src={t.wrapupImg}
                      alt="Celebration"
                      className="h-44 w-full object-cover"
                      initial={{ scale: 1.08 }}
                      animate={{ scale: 1 }}
                      transition={{ duration: 0.7, ease: "easeOut" }}
                    />
                    <div className="absolute bottom-1.5 left-2 flex items-end gap-1">
                      <ExplorerAvatar config={avatar} size={66} />
                      <AnimatedTrailSprite spriteId={spriteId} band={band} aura={aura} size={74} />
                    </div>
                  </div>
                  <motion.div
                    initial={{ scale: 0.85, rotate: -2 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: "spring", stiffness: 280, damping: 18 }}
                    className="rounded-2xl p-4 text-center"
                    style={{ backgroundColor: t.card, border: `1px solid ${t.border}` }}
                  >
                    <div className="text-xs font-bold uppercase tracking-wider" style={{ color: t.muted }}>
                      Stop Complete &bull; Co-op Bonus
                    </div>
                    <div className="mt-1 text-xl font-extrabold">Team Glue +50 pts</div>
                    <button
                      onClick={handleFoundIt}
                      className="mt-3 rounded-xl px-5 py-2 text-xs font-bold transition-transform active:scale-95"
                      style={{ backgroundColor: t.accent, color: t.accentText }}
                    >
                      Replay Celebration
                    </button>
                  </motion.div>
                </>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Coordinated Pilot Set (Tool: Media Generator + Research: App UI & UX Design) */}
          <section
            aria-label="Media Generator Pilot Set"
            className="mt-6 w-full max-w-md rounded-2xl p-4"
            style={{ backgroundColor: t.card, border: `1px solid ${t.border}` }}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: t.muted }}>
              New Pilot Media Set (FM-01–FM-03 Compliant)
            </div>
            <p className="mt-1 text-xs" style={{ color: t.muted }}>
              Recraft V3 WebP sprites (30–69 KB), stationary SVG arrival beat, and 8s 9:16 Heads-Up onboarding clip.
            </p>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl p-2" style={{ border: `1px solid ${t.border}` }}>
                <img
                  src="/looks/pilot/sprite_explorer_sprout.webp"
                  alt="Explorer Sprout pilot sprite"
                  className="mx-auto h-14 w-14 object-contain"
                />
                <div className="mt-1 text-[10px] font-semibold">Explorer</div>
              </div>
              <div className="rounded-xl p-2" style={{ border: `1px solid ${t.border}` }}>
                <img
                  src="/looks/pilot/sprite_pulse_solis.webp"
                  alt="Pulse Solis pilot sprite"
                  className="mx-auto h-14 w-14 object-contain"
                />
                <div className="mt-1 text-[10px] font-semibold">Pulse</div>
              </div>
              <div className="rounded-xl p-2" style={{ border: `1px solid ${t.border}` }}>
                <img
                  src="/looks/pilot/sprite_field_guide_emblem.webp"
                  alt="Field Guide woodcut emblem"
                  className="mx-auto h-14 w-14 object-contain"
                />
                <div className="mt-1 text-[10px] font-semibold">Field Guide</div>
              </div>
              <div className="rounded-xl p-2" style={{ border: `1px solid ${t.border}` }}>
                <img
                  src="/looks/pilot/arrival_trail_burst.svg"
                  alt="Stationary arrival celebration SVG"
                  className="mx-auto h-14 w-14 object-contain"
                />
                <div className="mt-1 text-[10px] font-semibold">Arrival Beat</div>
              </div>
            </div>
            <div className="mt-3 overflow-hidden rounded-xl" style={{ border: `1px solid ${t.border}` }}>
              <video
                src="/looks/pilot/findamine_onboarding_9x16.mp4"
                autoPlay
                loop
                muted
                playsInline
                controls
                className="mx-auto max-h-64 w-auto rounded-lg"
              >
                <track
                  kind="captions"
                  src="/looks/pilot/findamine_onboarding_9x16.vtt"
                  srcLang="en"
                  label="English"
                  default
                />
              </video>
            </div>
          </section>
        </div>
      </div>
    </MotionConfig>
  );
}
