import type { AmbientSound } from '../types';

export interface AmbientPreset {
  id: AmbientSound;
  label: string;
  detail: string;
}

export const AMBIENT_PRESETS: AmbientPreset[] = [
  { id: 'off', label: 'Off', detail: 'Silent focus' },
  { id: 'rain', label: 'Rain', detail: 'Soft filtered shower' },
  { id: 'brown', label: 'Brown', detail: 'Deep warm rumble' },
  { id: 'cafe', label: 'Cafe', detail: 'Warm room murmur' },
  { id: 'breeze', label: 'Breeze', detail: 'Slow airy wind' },
  { id: 'drone', label: 'Drone', detail: 'Warm fifth pad' },
  { id: 'white', label: 'White', detail: 'Crisp masking hiss' },
];

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let cleanupNodes: Array<() => void> = [];
let currentSound: AmbientSound = 'off';
let currentVolume = 0.35;

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    ctx = new AudioCtor();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

function createNoiseBuffer(audioCtx: AudioContext, type: 'white' | 'pink' | 'brown'): AudioBuffer {
  const sampleRate = audioCtx.sampleRate;
  const length = sampleRate * 3;
  const buffer = audioCtx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  if (type === 'white') {
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  } else if (type === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
  } else {
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 3.2;
    }
  }
  return buffer;
}

function teardownCurrent(): void {
  const fns = cleanupNodes;
  cleanupNodes = [];
  for (const fn of fns) {
    try {
      fn();
    } catch {
      // ignore teardown errors
    }
  }
}

export function stopAmbientSound(): void {
  currentSound = 'off';
  if (ctx && masterGain) {
    const now = ctx.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
    } catch {
      // ignore
    }
  }
  window.setTimeout(() => {
    if (currentSound === 'off') teardownCurrent();
  }, 260);
}

export function setAmbientVolume(volume: number): void {
  currentVolume = Math.min(1, Math.max(0, volume));
  if (ctx && masterGain && currentSound !== 'off') {
    const now = ctx.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(Math.max(0.0001, currentVolume * 0.42), now, 0.05);
    } catch {
      // ignore
    }
  }
}

export function playAmbientSound(sound: AmbientSound, volume = currentVolume): void {
  currentVolume = Math.min(1, Math.max(0, volume));
  if (sound === 'off') {
    stopAmbientSound();
    return;
  }

  const audioCtx = ensureContext();
  if (!audioCtx || !masterGain) return;

  if (currentSound === sound && cleanupNodes.length > 0) {
    setAmbientVolume(currentVolume);
    return;
  }

  teardownCurrent();
  currentSound = sound;

  if (sound === 'white' || sound === 'brown' || sound === 'rain' || sound === 'breeze') {
    const bufType = sound === 'rain' || sound === 'breeze' ? 'pink' : sound;
    const source = audioCtx.createBufferSource();
    source.buffer = createNoiseBuffer(audioCtx, bufType);
    source.loop = true;

    const filter = audioCtx.createBiquadFilter();
    const localGain = audioCtx.createGain();

    if (sound === 'white') {
      filter.type = 'lowpass';
      filter.frequency.value = 3200;
      filter.Q.value = 0.5;
      localGain.gain.value = 0.28;
    } else if (sound === 'brown') {
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      filter.Q.value = 0.7;
      localGain.gain.value = 0.9;
    } else if (sound === 'breeze') {
      filter.type = 'bandpass';
      filter.frequency.value = 480;
      filter.Q.value = 1.25;
      localGain.gain.value = 0.65;

      const lfo = audioCtx.createOscillator();
      const lfoGain = audioCtx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = 0.09;
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      cleanupNodes.push(() => {
        lfo.stop();
        lfo.disconnect();
        lfoGain.disconnect();
      });
    } else {
      filter.type = 'bandpass';
      filter.frequency.value = 1150;
      filter.Q.value = 0.45;
      localGain.gain.value = 0.72;

      // Gentle air shimmer simulating rain variation
      const lfo = audioCtx.createOscillator();
      const lfoGain = audioCtx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 280;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      cleanupNodes.push(() => {
        lfo.stop();
        lfo.disconnect();
        lfoGain.disconnect();
      });
    }

    source.connect(filter);
    filter.connect(localGain);
    localGain.connect(masterGain);
    source.start();

    cleanupNodes.push(() => {
      source.stop();
      source.disconnect();
      filter.disconnect();
      localGain.disconnect();
    });
  } else if (sound === 'cafe') {
    // Layered warm room tone (brown base + softly modulated mid-band murmur)
    const baseSource = audioCtx.createBufferSource();
    baseSource.buffer = createNoiseBuffer(audioCtx, 'brown');
    baseSource.loop = true;

    const baseFilter = audioCtx.createBiquadFilter();
    baseFilter.type = 'lowpass';
    baseFilter.frequency.value = 340;
    const baseGain = audioCtx.createGain();
    baseGain.gain.value = 0.62;

    const murmurSource = audioCtx.createBufferSource();
    murmurSource.buffer = createNoiseBuffer(audioCtx, 'pink');
    murmurSource.loop = true;

    const murmurFilter = audioCtx.createBiquadFilter();
    murmurFilter.type = 'bandpass';
    murmurFilter.frequency.value = 720;
    murmurFilter.Q.value = 0.9;

    const murmurGain = audioCtx.createGain();
    murmurGain.gain.value = 0.34;

    const lfo = audioCtx.createOscillator();
    const lfoDepth = audioCtx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.22;
    lfoDepth.gain.value = 180;
    lfo.connect(lfoDepth);
    lfoDepth.connect(murmurFilter.frequency);

    const ampLfo = audioCtx.createOscillator();
    const ampDepth = audioCtx.createGain();
    ampLfo.type = 'sine';
    ampLfo.frequency.value = 0.31;
    ampDepth.gain.value = 0.08;
    ampLfo.connect(ampDepth);
    ampDepth.connect(murmurGain.gain);

    baseSource.connect(baseFilter);
    baseFilter.connect(baseGain);
    baseGain.connect(masterGain);

    murmurSource.connect(murmurFilter);
    murmurFilter.connect(murmurGain);
    murmurGain.connect(masterGain);

    baseSource.start();
    murmurSource.start();
    lfo.start();
    ampLfo.start();

    cleanupNodes.push(() => {
      baseSource.stop();
      baseSource.disconnect();
      baseFilter.disconnect();
      baseGain.disconnect();
      murmurSource.stop();
      murmurSource.disconnect();
      murmurFilter.disconnect();
      murmurGain.disconnect();
      lfo.stop();
      lfo.disconnect();
      lfoDepth.disconnect();
      ampLfo.stop();
      ampLfo.disconnect();
      ampDepth.disconnect();
    });
  } else if (sound === 'drone') {
    // Warm harmonic fifth pad (C3, G3, D4) with slow breathing filter
    const freqs = [130.81, 196.0, 293.66];
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 460;
    filter.Q.value = 0.8;

    const lfo = audioCtx.createOscillator();
    const lfoGain = audioCtx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.08;
    lfoGain.gain.value = 160;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    const oscs: OscillatorNode[] = [];
    const gains: GainNode[] = [];
    freqs.forEach((f, idx) => {
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = idx === 2 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      osc.detune.value = (idx - 1) * 4;
      g.gain.value = idx === 0 ? 0.24 : idx === 1 ? 0.16 : 0.08;
      osc.connect(g);
      g.connect(filter);
      osc.start();
      oscs.push(osc);
      gains.push(g);
    });

    filter.connect(masterGain);
    cleanupNodes.push(() => {
      oscs.forEach((o) => {
        o.stop();
        o.disconnect();
      });
      gains.forEach((g) => g.disconnect());
      lfo.stop();
      lfo.disconnect();
      lfoGain.disconnect();
      filter.disconnect();
    });
  }

  const now = audioCtx.currentTime;
  masterGain.gain.cancelScheduledValues(now);
  masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
  masterGain.gain.setTargetAtTime(Math.max(0.0001, currentVolume * 0.42), now, 0.22);
}
