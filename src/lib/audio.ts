export type SoundEffect =
  | 'add'
  | 'complete'
  | 'uncomplete'
  | 'subtask'
  | 'delete'
  | 'dragStart'
  | 'dragDrop'
  | 'click'
  | 'theme'
  | 'sync'
  | 'focusDone'
  | 'breakStart'
  | 'focusStart';

let sharedCtx: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(value: boolean): void {
  enabled = value;
}

function getContext(): AudioContext | null {
  if (!enabled || typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    sharedCtx = new AudioCtor();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.06,
  delay = 0,
  endFreq?: number
): void {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playSound(effect: SoundEffect): void {
  const ctx = getContext();
  if (!ctx) return;
  try {
    switch (effect) {
      case 'add':
        playTone(ctx, 523.25, 0.14, 'sine', 0.055, 0, 659.25);
        playTone(ctx, 783.99, 0.18, 'triangle', 0.03, 0.04);
        break;
      case 'complete':
        playTone(ctx, 587.33, 0.22, 'sine', 0.065, 0);
        playTone(ctx, 880, 0.28, 'sine', 0.05, 0.055);
        playTone(ctx, 1174.66, 0.34, 'triangle', 0.028, 0.1);
        break;
      case 'uncomplete':
        playTone(ctx, 520, 0.15, 'sine', 0.045, 0, 340);
        break;
      case 'subtask':
        playTone(ctx, 740, 0.13, 'sine', 0.045, 0, 932);
        break;
      case 'delete':
        playTone(ctx, 290, 0.14, 'triangle', 0.045, 0, 115);
        break;
      case 'dragStart':
        playTone(ctx, 220, 0.06, 'sine', 0.03, 0, 260);
        break;
      case 'dragDrop':
        playTone(ctx, 360, 0.09, 'sine', 0.045, 0, 220);
        break;
      case 'click':
        playTone(ctx, 640, 0.045, 'sine', 0.022);
        break;
      case 'theme':
        playTone(ctx, 440, 0.24, 'sine', 0.035, 0);
        playTone(ctx, 554.37, 0.26, 'sine', 0.03, 0.04);
        playTone(ctx, 659.25, 0.3, 'triangle', 0.025, 0.08);
        break;
      case 'sync':
        playTone(ctx, 880, 0.16, 'sine', 0.032, 0);
        playTone(ctx, 1318.5, 0.22, 'sine', 0.02, 0.07);
        break;
      case 'focusDone':
        playTone(ctx, 523.25, 0.38, 'sine', 0.065, 0);
        playTone(ctx, 659.25, 0.42, 'sine', 0.055, 0.14);
        playTone(ctx, 783.99, 0.46, 'sine', 0.05, 0.28);
        playTone(ctx, 1046.5, 0.65, 'triangle', 0.042, 0.42);
        break;
      case 'breakStart':
        // Soft descending wind-down chime for breaks
        playTone(ctx, 659.25, 0.42, 'sine', 0.05, 0);
        playTone(ctx, 493.88, 0.48, 'sine', 0.045, 0.16);
        playTone(ctx, 392.0, 0.62, 'sine', 0.038, 0.32);
        break;
      case 'focusStart':
        // Crisp two-note start chime
        playTone(ctx, 440, 0.18, 'sine', 0.048, 0);
        playTone(ctx, 659.25, 0.28, 'sine', 0.042, 0.1);
        break;
    }
  } catch {
    // Ignore audio errors on restricted devices
  }
}
