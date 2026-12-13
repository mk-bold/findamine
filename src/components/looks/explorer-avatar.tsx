"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";

export type AvatarSkin = "#F8D5B8" | "#E6B48A" | "#C68652" | "#8D5524" | "#5C381A";
export type AvatarHat = "cap" | "beanie" | "safari" | "none" | "leaf-crown" | "ranger";
export type AvatarOutfit = "cobalt" | "forest" | "pulse" | "canyon" | "starlight";
export type AvatarGear = "pack" | "binoculars" | "lantern" | "park-badge";

export interface AvatarConfig {
  skin: AvatarSkin;
  hat: AvatarHat;
  outfit: AvatarOutfit;
  gear: AvatarGear;
  name: string;
}

export const AVATAR_SKINS: { color: AvatarSkin; label: string }[] = [
  { color: "#F8D5B8", label: "Light" },
  { color: "#E6B48A", label: "Warm" },
  { color: "#C68652", label: "Tan" },
  { color: "#8D5524", label: "Brown" },
  { color: "#5C381A", label: "Deep" },
];

export const AVATAR_HATS: { id: AvatarHat; label: string; tag: string }[] = [
  { id: "cap", label: "Trail Cap", tag: "Starter" },
  { id: "beanie", label: "Knit Beanie", tag: "Starter" },
  { id: "safari", label: "Field Hat", tag: "Starter" },
  { id: "none", label: "No Hat", tag: "Starter" },
  { id: "leaf-crown", label: "Leaf Crown", tag: "3 Hunts" },
  { id: "ranger", label: "Park Ranger", tag: "Collab" },
];

export const AVATAR_OUTFITS: { id: AvatarOutfit; label: string; color: string; trim: string; tag: string }[] = [
  { id: "cobalt", label: "Cobalt", color: "#2554D9", trim: "#FFD45E", tag: "Starter" },
  { id: "forest", label: "Forest", color: "#1F6B4E", trim: "#D4F3E0", tag: "Starter" },
  { id: "pulse", label: "Pulse", color: "#2B1F86", trim: "#C8F23A", tag: "Starter" },
  { id: "canyon", label: "Canyon", color: "#C2410C", trim: "#FDE7DA", tag: "Hunt #2" },
  { id: "starlight", label: "Starlight", color: "#4C1D95", trim: "#67E8F9", tag: "10 Hunts" },
];

export const AVATAR_GEARS: { id: AvatarGear; label: string; tag: string }[] = [
  { id: "pack", label: "Daypack", tag: "Starter" },
  { id: "binoculars", label: "Binoculars", tag: "Starter" },
  { id: "lantern", label: "Firefly Lamp", tag: "5 Hunts" },
  { id: "park-badge", label: "Park Crest", tag: "Collab" },
];

export function ExplorerAvatar({
  config,
  size = 96,
  onTap,
}: {
  config: AvatarConfig;
  size?: number;
  onTap?: () => void;
}) {
  const [blinking, setBlinking] = useState(false);
  const [cheering, setCheering] = useState(false);
  const outfit = AVATAR_OUTFITS.find((o) => o.id === config.outfit) ?? AVATAR_OUTFITS[0];

  useEffect(() => {
    const id = setInterval(() => {
      setBlinking(true);
      setTimeout(() => setBlinking(false), 150);
    }, 3100);
    return () => clearInterval(id);
  }, []);

  function handleClick() {
    setCheering(true);
    setTimeout(() => setCheering(false), 900);
    onTap?.();
  }

  return (
    <motion.button
      type="button"
      onClick={handleClick}
      aria-label={`${config.name} explorer avatar — tap to wave`}
      className="relative shrink-0 cursor-pointer select-none focus:outline-none"
      style={{ width: size, height: size }}
      whileTap={{ scale: 0.92 }}
    >
      <motion.svg
        viewBox="0 0 120 120"
        className="h-full w-full overflow-visible drop-shadow-[0_6px_10px_rgba(16,19,31,0.28)]"
        animate={cheering ? { y: [0, -10, 0], rotate: [-3, 3, 0] } : { y: [0, -2.5, 0] }}
        transition={{ duration: cheering ? 0.65 : 2.5, repeat: cheering ? 0 : Infinity, ease: "easeInOut" }}
      >
        {/* Ground Shadow */}
        <ellipse cx="60" cy="110" rx="24" ry="5" fill="rgba(16,19,31,0.22)" />

        {/* Backpack straps / pack */}
        {config.gear === "pack" && (
          <rect x="33" y="64" width="54" height="30" rx="12" fill="#8B5A2B" stroke="#1F1B4B" strokeWidth="2" />
        )}

        {/* Legs */}
        <rect x="46" y="92" width="10" height="15" rx="4" fill="#334155" stroke="#1F1B4B" strokeWidth="1.8" />
        <rect x="64" y="92" width="10" height="15" rx="4" fill="#334155" stroke="#1F1B4B" strokeWidth="1.8" />

        {/* Torso / Jacket */}
        <rect x="38" y="62" width="44" height="34" rx="14" fill={outfit.color} stroke="#1F1B4B" strokeWidth="2" />
        <path d="M52 62 L60 72 L68 62" fill="none" stroke={outfit.trim} strokeWidth="3" strokeLinecap="round" />

        {/* Binoculars */}
        {config.gear === "binoculars" && (
          <g>
            <rect x="49" y="71" width="9" height="12" rx="3" fill="#1E293B" stroke={outfit.trim} strokeWidth="1.4" />
            <rect x="62" y="71" width="9" height="12" rx="3" fill="#1E293B" stroke={outfit.trim} strokeWidth="1.4" />
          </g>
        )}

        {/* Park Collab Crest */}
        {config.gear === "park-badge" && (
          <polygon points="60,73 67,79 64,87 56,87 53,79" fill="#FFD45E" stroke="#1F1B4B" strokeWidth="1.4" />
        )}

        {/* Left & Right Arms */}
        <motion.g
          style={{ originX: "84px", originY: "70px" }}
          animate={cheering ? { rotate: [0, -35, 0] } : { rotate: [0, 4, 0] }}
          transition={{ duration: cheering ? 0.5 : 2.5, repeat: cheering ? 1 : Infinity }}
        >
          <rect x="79" y="65" width="12" height="22" rx="6" fill={outfit.color} stroke="#1F1B4B" strokeWidth="1.8" />
          <circle cx="85" cy="87" r="5" fill={config.skin} stroke="#1F1B4B" strokeWidth="1.6" />
          {config.gear === "lantern" && (
            <circle cx="88" cy="94" r="5.5" fill="#FFD45E" stroke="#1F1B4B" strokeWidth="1.5" />
          )}
        </motion.g>
        <rect x="29" y="65" width="12" height="22" rx="6" fill={outfit.color} stroke="#1F1B4B" strokeWidth="1.8" />
        <circle cx="35" cy="87" r="5" fill={config.skin} stroke="#1F1B4B" strokeWidth="1.6" />

        {/* Head */}
        <circle cx="60" cy="41" r="22" fill={config.skin} stroke="#1F1B4B" strokeWidth="2" />

        {/* Hair / Base */}
        <path d="M39 37 Q60 15 81 37 Q74 25 60 25 Q46 25 39 37 Z" fill="#2D221B" />

        {/* Eyes */}
        {blinking ? (
          <>
            <path d="M48 41 Q52 44 55 41" fill="none" stroke="#1F1B4B" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M65 41 Q69 44 72 41" fill="none" stroke="#1F1B4B" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : (
          <>
            <circle cx="51" cy="41" r="3.4" fill="#1F1B4B" />
            <circle cx="50" cy="39.8" r="1.2" fill="#FFFFFF" />
            <circle cx="69" cy="41" r="3.4" fill="#1F1B4B" />
            <circle cx="68" cy="39.8" r="1.2" fill="#FFFFFF" />
          </>
        )}

        {/* Smile */}
        <path d="M53 50 Q60 56 67 50" fill="none" stroke="#1F1B4B" strokeWidth="2" strokeLinecap="round" />

        {/* Hats */}
        {config.hat === "cap" && (
          <g>
            <path d="M38 32 Q60 14 82 32 Z" fill={outfit.color} stroke="#1F1B4B" strokeWidth="2" />
            <path d="M37 32 Q62 28 89 34 Q70 36 37 32 Z" fill={outfit.trim} stroke="#1F1B4B" strokeWidth="1.8" />
          </g>
        )}
        {config.hat === "beanie" && (
          <g>
            <path d="M39 33 Q60 11 81 33 Z" fill="#E11D48" stroke="#1F1B4B" strokeWidth="2" />
            <rect x="38" y="28" width="44" height="7" rx="3.5" fill="#F43F5E" stroke="#1F1B4B" strokeWidth="1.8" />
            <circle cx="60" cy="14" r="5" fill="#FFE4E6" stroke="#1F1B4B" strokeWidth="1.6" />
          </g>
        )}
        {config.hat === "safari" && (
          <g>
            <ellipse cx="60" cy="29" rx="28" ry="5.5" fill="#D6B27A" stroke="#1F1B4B" strokeWidth="1.8" />
            <path d="M44 28 Q60 13 76 28 Z" fill="#C49A5E" stroke="#1F1B4B" strokeWidth="1.8" />
          </g>
        )}
        {config.hat === "leaf-crown" && (
          <g>
            <path d="M40 28 Q60 22 80 28" fill="none" stroke="#16A34A" strokeWidth="3.5" strokeLinecap="round" />
            <ellipse cx="47" cy="23" rx="6" ry="3.2" transform="rotate(-20 47 23)" fill="#4ADE80" stroke="#1F1B4B" strokeWidth="1.4" />
            <ellipse cx="60" cy="21" rx="6" ry="3.2" fill="#22C55E" stroke="#1F1B4B" strokeWidth="1.4" />
            <ellipse cx="73" cy="23" rx="6" ry="3.2" transform="rotate(20 73 23)" fill="#4ADE80" stroke="#1F1B4B" strokeWidth="1.4" />
          </g>
        )}
        {config.hat === "ranger" && (
          <g>
            <ellipse cx="60" cy="29" rx="29" ry="5" fill="#785334" stroke="#1F1B4B" strokeWidth="1.8" />
            <path d="M45 27 L52 15 L60 18 L68 15 L75 27 Z" fill="#8C6239" stroke="#1F1B4B" strokeWidth="1.8" />
          </g>
        )}
      </motion.svg>
    </motion.button>
  );
}
