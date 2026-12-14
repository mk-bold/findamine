"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { hapticImpact, heatLevel } from "@/lib/native/haptics";
import { compassWord, heatDisplay } from "@/lib/play/proximity";

interface UseHeadsUpTransitOptions {
  /** True only while heads-up transit mode is turned on and step === "navigate". */
  active: boolean;
  zone: string | null | undefined;
  distanceLabel: string | null | undefined;
  bearing: number | null;
}

const LEVEL_FREQUENCIES: Record<number, number> = {
  1: 330, // freezing -> low E4
  2: 392, // cold -> G4
  3: 493.88, // warm -> B4
  4: 587.33, // hot -> D5
  5: 783.99, // burning -> G5
};

function playTone(freq: number): void {
  if (typeof window === "undefined") return;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  try {
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // AudioContext may be blocked until user gesture; fail silently.
  }
}

function speakCue(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.05;
    utterance.volume = 0.85;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors on restricted devices.
  }
}

/**
 * Audio-first transit cues for Ultra-Light Heads-Up Mode:
 * - Soft ascending chime when proximity heat level rises.
 * - Throttled spoken distance/bearing cues (>= 8s apart) when audio is enabled.
 */
export function useHeadsUpTransit({ active, zone, distanceLabel, bearing }: UseHeadsUpTransitOptions) {
  const [audioEnabled, setAudioEnabled] = useState(true);
  const prevLevelRef = useRef<number | null>(null);
  const lastSpokenAtRef = useRef<number>(0);

  const toggleAudio = useCallback(() => {
    void hapticImpact("light");
    setAudioEnabled((prev) => {
      const next = !prev;
      if (next) {
        playTone(587.33);
      } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (active) {
      void hapticImpact("light");
      if (audioEnabled) playTone(493.88);
    }
  }, [active, audioEnabled]);

  useEffect(() => {
    if (!active || !audioEnabled) return;
    const nextLevel = heatLevel(zone);
    const prevLevel = prevLevelRef.current;
    prevLevelRef.current = nextLevel;

    if (nextLevel != null && (prevLevel == null || nextLevel > prevLevel)) {
      const freq = LEVEL_FREQUENCIES[nextLevel] ?? 440;
      playTone(freq);

      const now = Date.now();
      if (now - lastSpokenAtRef.current >= 8000 && distanceLabel) {
        lastSpokenAtRef.current = now;
        const heat = heatDisplay(zone, undefined);
        const dir = bearing != null ? ` toward ${compassWord(bearing)}` : "";
        const label = heat?.label ?? "Moving closer";
        speakCue(`${label}. ${distanceLabel}${dir}.`);
      }
    }
  }, [active, audioEnabled, zone, distanceLabel, bearing]);

  useEffect(() => {
    if (!active && typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, [active]);

  return { audioEnabled, toggleAudio };
}
