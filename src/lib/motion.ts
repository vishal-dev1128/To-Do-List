import type { Transition } from 'framer-motion';

/**
 * Unified Living Flow Physics & Timing Tokens
 * Ensures every touch, pill glide, sheet, and page transition shares one elastic motion language.
 */
export const FLOW_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const FLOW_SPRING: Transition = {
  type: 'spring',
  stiffness: 340,
  damping: 27,
  mass: 0.78,
};

export const FLOW_ELASTIC_SPRING: Transition = {
  type: 'spring',
  stiffness: 430,
  damping: 23,
  mass: 0.72,
};

export const FLOW_PRESS_SPRING: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 26,
  mass: 0.65,
};

export const FLOW_PAGE_TRANSITION: Transition = {
  duration: 0.28,
  ease: FLOW_EASE,
};

export const FLOW_SHEET_SPRING: Transition = {
  type: 'spring',
  stiffness: 370,
  damping: 31,
  mass: 0.82,
};
