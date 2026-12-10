import type { Priority, Tone } from "./types";

export const TONE: Record<
  Tone,
  { dot: string; text: string; border: string; soft: string }
> = {
  neutral: {
    dot: "bg-muted",
    text: "text-muted",
    border: "border-line/70",
    soft: "bg-white/[0.04]",
  },
  lime: {
    dot: "bg-lime",
    text: "text-lime",
    border: "border-lime/30",
    soft: "bg-lime/10",
  },
  amber: {
    dot: "bg-amber",
    text: "text-amber",
    border: "border-amber/30",
    soft: "bg-amber/10",
  },
  sky: {
    dot: "bg-sky",
    text: "text-sky",
    border: "border-sky/30",
    soft: "bg-sky/10",
  },
  mint: {
    dot: "bg-mint",
    text: "text-mint",
    border: "border-mint/30",
    soft: "bg-mint/10",
  },
  rose: {
    dot: "bg-rose",
    text: "text-rose",
    border: "border-rose/30",
    soft: "bg-rose/10",
  },
};

export const PRIORITY: Record<Priority, { label: string; text: string; bar: string }> = {
  1: { label: "P1 · High", text: "text-rose", bar: "bg-rose" },
  2: { label: "P2 · Normal", text: "text-amber", bar: "bg-amber" },
  3: { label: "P3 · Low", text: "text-muted", bar: "bg-line" },
};
