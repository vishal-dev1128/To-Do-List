export type HapticPattern =
  | 'tap'
  | 'select'
  | 'complete'
  | 'dragStart'
  | 'dragDrop'
  | 'delete'
  | 'error';

let enabled = true;

export function setHapticsEnabled(value: boolean): void {
  enabled = value;
}

const PATTERNS: Record<HapticPattern, number | number[]> = {
  tap: 8,
  select: 12,
  complete: [14, 28, 22],
  dragStart: 18,
  dragDrop: [10, 18, 10],
  delete: 24,
  error: [32, 28, 32],
};

export function triggerHaptic(pattern: HapticPattern): void {
  if (!enabled || typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(PATTERNS[pattern]);
  } catch {
    // Gracefully ignore on unsupported browsers
  }
}

export function supportsHaptics(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}
