import type { Transition, Variants } from "motion/react";

export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;

export const DURATIONS = {
  instant: 0.11,
  fast: 0.16,
  normal: 0.22,
  panel: 0.25,
  page: 0.22,
} as const;

export const INSTANT_TRANSITION: Transition = {
  duration: 0,
};

export const panelSlideVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATIONS.panel, ease: MOTION_EASE },
  },
  exit: {
    opacity: 0,
    y: 6,
    transition: { duration: DURATIONS.fast, ease: MOTION_EASE },
  },
};

export const drawerRightVariants: Variants = {
  initial: { x: "100%", opacity: 0.92 },
  animate: {
    x: 0,
    opacity: 1,
    transition: { duration: DURATIONS.panel, ease: MOTION_EASE },
  },
  exit: {
    x: "100%",
    opacity: 0.92,
    transition: { duration: DURATIONS.fast, ease: MOTION_EASE },
  },
};

export const fadeSettleVariants: Variants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: DURATIONS.normal, ease: MOTION_EASE },
  },
  exit: {
    opacity: 0,
    transition: { duration: DURATIONS.instant, ease: MOTION_EASE },
  },
};
