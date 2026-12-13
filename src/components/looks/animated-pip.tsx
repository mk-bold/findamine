"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";

export type PipSequence = "curious" | "hop" | "sniff" | "wag" | "idle";

const SEQUENCE_ORDER: PipSequence[] = ["curious", "hop", "sniff", "wag", "idle"];

interface AnimatedPipProps {
  size?: number;
  onTapSequence?: (seq: PipSequence) => void;
}

export function AnimatedPip({ size = 84, onTapSequence }: AnimatedPipProps) {
  const [seqIndex, setSeqIndex] = useState(0);
  const [blinking, setBlinking] = useState(false);

  const seq = SEQUENCE_ORDER[seqIndex];

  // Automatically cycle through Pip's 5 sequences so he feels alive
  useEffect(() => {
    const id = setInterval(() => {
      setSeqIndex((prev) => (prev + 1) % SEQUENCE_ORDER.length);
    }, 3400);
    return () => clearInterval(id);
  }, []);

  // Natural periodic eye blink
  useEffect(() => {
    const id = setInterval(() => {
      setBlinking(true);
      setTimeout(() => setBlinking(false), 160);
    }, 2900);
    return () => clearInterval(id);
  }, []);

  function handleTap() {
    const nextIdx = (seqIndex + 1) % SEQUENCE_ORDER.length;
    setSeqIndex(nextIdx);
    onTapSequence?.(SEQUENCE_ORDER[nextIdx]);
  }

  const bodyAnim =
    seq === "hop"
      ? { y: [0, -12, 0, -7, 0], scaleY: [1, 1.05, 0.94, 1.03, 1] }
      : seq === "sniff"
        ? { y: [0, 3, 1, 3, 0], rotate: [0, 6, 4, 7, 0] }
        : seq === "wag"
          ? { y: [0, -2, 0, -2, 0], rotate: [-2, 2, -2, 2, 0] }
          : { y: [0, -2, 0], scaleY: [1, 1.02, 1] };

  const headAnim =
    seq === "curious"
      ? { rotate: [0, -10, 0, 9, 0], y: [0, -1, 0] }
      : seq === "sniff"
        ? { rotate: [4, 11, 5, 11, 4], x: [0, 3, 1, 3, 0] }
        : seq === "hop"
          ? { rotate: [0, -6, 6, 0] }
          : { rotate: [0, -2, 0, 2, 0] };

  const tailAnim =
    seq === "wag"
      ? { rotate: [-14, 18, -14, 18, -14] }
      : seq === "hop"
        ? { rotate: [-8, 12, -8] }
        : { rotate: [-4, 7, -4] };

  const pawAnim =
    seq === "hop"
      ? { rotate: [0, -32, -8, -32, 0], y: [0, -6, -2, -6, 0] }
      : seq === "sniff"
        ? { rotate: [0, 12, 0] }
        : { rotate: [0, 0] };

  return (
    <motion.button
      type="button"
      onClick={handleTap}
      aria-label={`Pip the trail fox (${seq} animation) — tap for next move`}
      className="relative cursor-pointer select-none focus:outline-none"
      style={{ width: size, height: size }}
      whileTap={{ scale: 0.92 }}
    >
      <motion.svg
        viewBox="0 0 120 120"
        className="h-full w-full overflow-visible drop-shadow-[0_4px_8px_rgba(31,27,75,0.28)]"
        animate={bodyAnim}
        transition={{
          duration: seq === "wag" ? 0.75 : seq === "hop" ? 1.15 : 2.2,
          repeat: Infinity,
          ease: "easeInOut",
        }}
      >
        <defs>
          <linearGradient id="pipFur" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FF9E44" />
            <stop offset="100%" stopColor="#E65D14" />
          </linearGradient>
          <linearGradient id="pipBelly" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFF9EE" />
            <stop offset="100%" stopColor="#F5E5C8" />
          </linearGradient>
          <linearGradient id="pipScarf" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#3B6EF5" />
            <stop offset="100%" stopColor="#1D44B8" />
          </linearGradient>
        </defs>

        {/* Ground Shadow */}
        <ellipse cx="60" cy="108" rx="28" ry="6" fill="rgba(20, 30, 20, 0.28)" />

        {/* Wagging Tail */}
        <motion.g
          style={{ originX: "40px", originY: "86px" }}
          animate={tailAnim}
          transition={{ duration: seq === "wag" ? 0.35 : 1.6, repeat: Infinity, ease: "easeInOut" }}
        >
          <path
            d="M42 86 C 18 84, 10 62, 22 48 C 30 40, 42 54, 44 74 Z"
            fill="url(#pipFur)"
            stroke="#1F1B4B"
            strokeWidth="2"
          />
          <path
            d="M22 48 C 16 54, 16 62, 24 66 C 28 58, 30 52, 22 48 Z"
            fill="#FFF9EE"
          />
        </motion.g>

        {/* Torso */}
        <ellipse cx="60" cy="84" rx="20" ry="20" fill="url(#pipFur)" stroke="#1F1B4B" strokeWidth="2" />
        <ellipse cx="62" cy="86" rx="12" ry="15" fill="url(#pipBelly)" />

        {/* Back/Left Paws */}
        <ellipse cx="50" cy="103" rx="7" ry="4.5" fill="#4B2E1E" />
        <ellipse cx="70" cy="103" rx="7" ry="4.5" fill="#4B2E1E" />

        {/* Waving Right Paw */}
        <motion.g
          style={{ originX: "76px", originY: "78px" }}
          animate={pawAnim}
          transition={{ duration: 0.9, repeat: Infinity, ease: "easeInOut" }}
        >
          <ellipse cx="82" cy="78" rx="7" ry="5" fill="#E65D14" stroke="#1F1B4B" strokeWidth="1.8" />
          <circle cx="85" cy="78" r="3" fill="#4B2E1E" />
        </motion.g>

        {/* Blue Neckerchief */}
        <path
          d="M43 68 Q 60 77 77 68 L 73 76 Q 60 83 47 76 Z"
          fill="url(#pipScarf)"
          stroke="#1F1B4B"
          strokeWidth="1.8"
        />
        <path d="M58 76 L 54 88 L 62 84 Z" fill="#2554D9" stroke="#1F1B4B" strokeWidth="1.4" />

        {/* Animated Head */}
        <motion.g
          style={{ originX: "60px", originY: "64px" }}
          animate={headAnim}
          transition={{ duration: seq === "curious" ? 2.1 : 1.4, repeat: Infinity, ease: "easeInOut" }}
        >
          {/* Ears */}
          <path d="M36 38 L 32 14 L 52 28 Z" fill="url(#pipFur)" stroke="#1F1B4B" strokeWidth="2" strokeLinejoin="round" />
          <path d="M37 33 L 35 19 L 47 28 Z" fill="#FFE0C2" />
          <path d="M84 38 L 88 14 L 68 28 Z" fill="url(#pipFur)" stroke="#1F1B4B" strokeWidth="2" strokeLinejoin="round" />
          <path d="M83 33 L 85 19 L 73 28 Z" fill="#FFE0C2" />

          {/* Head Shape */}
          <ellipse cx="60" cy="48" rx="25" ry="21" fill="url(#pipFur)" stroke="#1F1B4B" strokeWidth="2" />

          {/* Cream Cheeks */}
          <path
            d="M36 50 Q 48 46 60 54 Q 72 46 84 50 Q 82 67 60 68 Q 38 67 36 50 Z"
            fill="url(#pipBelly)"
          />

          {/* Eyes (with Blink) */}
          {blinking ? (
            <>
              <path d="M46 45 Q 50 48 54 45" fill="none" stroke="#1F1B4B" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M66 45 Q 70 48 74 45" fill="none" stroke="#1F1B4B" strokeWidth="2.4" strokeLinecap="round" />
            </>
          ) : (
            <>
              <circle cx="50" cy="45" r="4.2" fill="#1F1B4B" />
              <circle cx="48.6" cy="43.6" r="1.4" fill="#FFFFFF" />
              <circle cx="70" cy="45" r="4.2" fill="#1F1B4B" />
              <circle cx="68.6" cy="43.6" r="1.4" fill="#FFFFFF" />
            </>
          )}

          {/* Nose & Smile */}
          <ellipse cx="60" cy="54" rx="3.4" ry="2.4" fill="#1F1B4B" />
          <path d="M55 58 Q 60 62 65 58" fill="none" stroke="#1F1B4B" strokeWidth="1.8" strokeLinecap="round" />

          {/* Sparkle when hopping/sniffing */}
          {(seq === "hop" || seq === "sniff") && (
            <motion.path
              d="M94 22 L 96 27 L 101 29 L 96 31 L 94 36 L 92 31 L 87 29 L 92 27 Z"
              fill="#FFD45E"
              animate={{ scale: [0.7, 1.2, 0.7], opacity: [0.6, 1, 0.6] }}
              transition={{ duration: 1, repeat: Infinity }}
            />
          )}
        </motion.g>
      </motion.svg>
    </motion.button>
  );
}
