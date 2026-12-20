import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AmbientSound, PomodoroPhase, PomodoroPreset, PomodoroSettings } from '../types';
import { todayISO } from '../lib/quickParse';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import {
  playAmbientSound,
  setAmbientVolume,
  stopAmbientSound,
} from '../lib/ambientAudio';
import {
  CORRUPT_BACKUP_KEYS,
  CURRENT_SCHEMA_VERSION,
  STORAGE_KEYS,
  readVersioned,
  writeVersioned,
} from '../lib/storageService';

export const BUILT_IN_POMODORO_PRESETS: PomodoroPreset[] = [
  {
    id: 'classic',
    label: 'Classic',
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
  },
  {
    id: 'deep',
    label: 'Deep',
    focusMinutes: 50,
    shortBreakMinutes: 10,
    longBreakMinutes: 20,
  },
  {
    id: 'ultradian',
    label: 'Ultradian',
    focusMinutes: 90,
    shortBreakMinutes: 20,
    longBreakMinutes: 30,
  },
];

export const DEFAULT_POMODORO_SETTINGS: PomodoroSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  sessionsPerCycle: 4,
  autoStartBreaks: false,
  autoStartFocus: false,
  breakReminders: true,
  pauseAudioOnBreak: true,
};

export interface BreakReminder {
  id: string;
  type: 'take_break' | 'back_to_focus';
  title: string;
  message: string;
  tip: string;
  nextPhase: PomodoroPhase;
  nextMinutes: number;
}

type DailyLog = Record<string, { sessions: number; minutes: number }>;

const BREAK_TIPS = [
  'Stand up, roll your shoulders, and stretch for a minute.',
  'Rest your eyes on something 20 feet away for 20 seconds.',
  'Drink a glass of water and step away from the screen.',
  'Take three slow breaths in through your nose and out softly.',
  'Walk briefly around the room to reset your posture.',
];

function validateSettings(data: unknown): PomodoroSettings | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const parsed = data as Partial<PomodoroSettings>;
  return {
    focusMinutes: clamp(parsed.focusMinutes, 5, 120, 25),
    shortBreakMinutes: clamp(parsed.shortBreakMinutes, 1, 45, 5),
    longBreakMinutes: clamp(parsed.longBreakMinutes, 5, 60, 15),
    sessionsPerCycle: clamp(parsed.sessionsPerCycle, 2, 8, 4),
    autoStartBreaks: Boolean(parsed.autoStartBreaks),
    autoStartFocus: Boolean(parsed.autoStartFocus),
    breakReminders: parsed.breakReminders !== undefined ? Boolean(parsed.breakReminders) : true,
    pauseAudioOnBreak:
      parsed.pauseAudioOnBreak !== undefined ? Boolean(parsed.pauseAudioOnBreak) : true,
  };
}

function validateCustomPresets(data: unknown): PomodoroPreset[] | null {
  if (!Array.isArray(data)) return null;
  return data
    .filter((item): item is Partial<PomodoroPreset> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id.trim() ? item.id : `custom-${idx}`,
      label:
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, 24)
          : `${clamp(item.focusMinutes, 5, 120, 25)}/${clamp(item.shortBreakMinutes, 1, 45, 5)}`,
      focusMinutes: clamp(item.focusMinutes, 5, 120, 25),
      shortBreakMinutes: clamp(item.shortBreakMinutes, 1, 45, 5),
      longBreakMinutes: clamp(item.longBreakMinutes, 5, 60, 15),
      isCustom: true,
    }));
}

function validateLog(data: unknown): DailyLog | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const out: DailyLog = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const rec = v as { sessions?: unknown; minutes?: unknown };
      if (typeof rec.sessions === 'number' && typeof rec.minutes === 'number') {
        out[k] = {
          sessions: Math.max(0, Math.round(rec.sessions)),
          minutes: Math.max(0, Math.round(rec.minutes)),
        };
      }
    }
  }
  return out;
}

function readSettingsResult() {
  return readVersioned<PomodoroSettings>({
    key: STORAGE_KEYS.pomodoroSettings,
    corruptBackupKey: CORRUPT_BACKUP_KEYS.pomodoroSettings,
    fallback: () => DEFAULT_POMODORO_SETTINGS,
    validate: validateSettings,
  });
}

function readCustomPresetsResult() {
  return readVersioned<PomodoroPreset[]>({
    key: STORAGE_KEYS.pomodoroPresets,
    corruptBackupKey: CORRUPT_BACKUP_KEYS.pomodoroPresets,
    fallback: () => [],
    validate: validateCustomPresets,
  });
}

function readLogResult() {
  return readVersioned<DailyLog>({
    key: STORAGE_KEYS.pomodoroLog,
    corruptBackupKey: CORRUPT_BACKUP_KEYS.pomodoroLog,
    fallback: () => ({}),
    validate: validateLog,
  });
}

function clamp(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, Math.round(val)));
}

function durationForPhase(phase: PomodoroPhase, s: PomodoroSettings): number {
  if (phase === 'short_break') return s.shortBreakMinutes * 60;
  if (phase === 'long_break') return s.longBreakMinutes * 60;
  return s.focusMinutes * 60;
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export const PHASE_LABELS: Record<PomodoroPhase, string> = {
  focus: 'Focus',
  short_break: 'Short Break',
  long_break: 'Long Break',
};

interface UsePomodoroOptions {
  onNotify?: (message: string) => void;
}

export function usePomodoro({ onNotify }: UsePomodoroOptions = {}) {
  const initialRef = useRef<{
    settings: ReturnType<typeof readSettingsResult>;
    presets: ReturnType<typeof readCustomPresetsResult>;
    log: ReturnType<typeof readLogResult>;
  } | null>(null);
  if (!initialRef.current) {
    initialRef.current = {
      settings: readSettingsResult(),
      presets: readCustomPresetsResult(),
      log: readLogResult(),
    };
  }
  const initial = initialRef.current;

  const [settings, setSettings] = useState<PomodoroSettings>(() => initial.settings.value);
  const [customPresets, setCustomPresets] = useState<PomodoroPreset[]>(() => initial.presets.value);
  const [log, setLog] = useState<DailyLog>(() => initial.log.value);
  const [phase, setPhase] = useState<PomodoroPhase>('focus');
  const [duration, setDuration] = useState<number>(() => initial.settings.value.focusMinutes * 60);
  const [remaining, setRemaining] = useState<number>(() => initial.settings.value.focusMinutes * 60);
  const [running, setRunning] = useState(false);
  const [cycleCount, setCycleCount] = useState(0); // completed focus sessions in current cycle (0..sessionsPerCycle)
  const [linkedTaskId, setLinkedTaskId] = useState<string | null>(null);
  const [ambient, setAmbient] = useState<AmbientSound>('off');
  const [volume, setVolume] = useState(0.35);
  const [reminder, setReminder] = useState<BreakReminder | null>(null);

  const isHydratedRef = useRef(false);
  const skipSettingsWriteRef = useRef(initial.settings.recoveredFromCorruption);
  const skipPresetsWriteRef = useRef(initial.presets.recoveredFromCorruption);
  const skipLogWriteRef = useRef(initial.log.recoveredFromCorruption);
  const endTimeRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  const phaseRef = useRef(phase);
  const cycleRef = useRef(cycleCount);
  const ambientRef = useRef(ambient);
  const volumeRef = useRef(volume);
  const onNotifyRef = useRef(onNotify);
  const tipIndexRef = useRef(0);
  const originalTitleRef = useRef<string>(typeof document !== 'undefined' ? document.title : 'ACE');

  settingsRef.current = settings;
  phaseRef.current = phase;
  cycleRef.current = cycleCount;
  ambientRef.current = ambient;
  volumeRef.current = volume;
  onNotifyRef.current = onNotify;

  useEffect(() => {
    isHydratedRef.current = true;
  }, []);

  // Persist settings, custom presets, and log
  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipSettingsWriteRef.current) {
      if (settings === initial.settings.value) return;
      skipSettingsWriteRef.current = false;
    }
    writeVersioned(STORAGE_KEYS.pomodoroSettings, settings, CURRENT_SCHEMA_VERSION);
  }, [settings, initial.settings.value]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipPresetsWriteRef.current) {
      if (customPresets === initial.presets.value) return;
      skipPresetsWriteRef.current = false;
    }
    writeVersioned(STORAGE_KEYS.pomodoroPresets, customPresets, CURRENT_SCHEMA_VERSION);
  }, [customPresets, initial.presets.value]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (skipLogWriteRef.current) {
      if (log === initial.log.value) return;
      skipLogWriteRef.current = false;
    }
    writeVersioned(STORAGE_KEYS.pomodoroLog, log, CURRENT_SCHEMA_VERSION);
  }, [log, initial.log.value]);

  // Clean up audio only when unmounting the app root
  useEffect(() => {
    return () => {
      stopAmbientSound();
    };
  }, []);

  const sendBrowserNotification = useCallback((title: string, body: string) => {
    if (!settingsRef.current.breakReminders) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      try {
        new Notification(title, { body, tag: 'ace-pomodoro' });
      } catch {
        // Ignore restricted notification contexts
      }
    }
  }, []);

  const syncAmbientForState = useCallback((nextPhase: PomodoroPhase, nextRunning: boolean) => {
    const sound = ambientRef.current;
    if (sound === 'off') {
      stopAmbientSound();
      return;
    }
    if (nextPhase !== 'focus' && settingsRef.current.pauseAudioOnBreak) {
      stopAmbientSound();
      return;
    }
    if (nextRunning) {
      playAmbientSound(sound, volumeRef.current);
    }
  }, []);

  const finishPhase = useCallback(() => {
    const s = settingsRef.current;
    const completedPhase = phaseRef.current;
    endTimeRef.current = null;
    setRunning(false);

    if (completedPhase === 'focus') {
      const todayKey = todayISO();
      setLog((prev) => {
        const cur = prev[todayKey] ?? { sessions: 0, minutes: 0 };
        return {
          ...prev,
          [todayKey]: {
            sessions: cur.sessions + 1,
            minutes: cur.minutes + s.focusMinutes,
          },
        };
      });

      const nextCycle = cycleRef.current + 1;
      const isLongBreak = nextCycle >= s.sessionsPerCycle;
      const nextPhase: PomodoroPhase = isLongBreak ? 'long_break' : 'short_break';
      const nextMins = isLongBreak ? s.longBreakMinutes : s.shortBreakMinutes;
      const nextDur = nextMins * 60;
      const tip = BREAK_TIPS[tipIndexRef.current % BREAK_TIPS.length];
      tipIndexRef.current += 1;

      setCycleCount(isLongBreak ? 0 : nextCycle);
      setPhase(nextPhase);
      setDuration(nextDur);
      setRemaining(nextDur);

      playSound('focusDone');
      triggerHaptic('complete');

      const title = isLongBreak ? 'Long break earned' : 'Time for a short break';
      const message = `Focus session complete. Take ${nextMins} minutes to recharge.`;

      if (s.breakReminders) {
        setReminder({
          id: `${Date.now()}`,
          type: 'take_break',
          title,
          message,
          tip,
          nextPhase,
          nextMinutes: nextMins,
        });
        sendBrowserNotification(title, `${message} ${tip}`);
        onNotifyRef.current?.(`${title} — ${nextMins}m`);
      }

      if (s.pauseAudioOnBreak) {
        stopAmbientSound();
      }

      if (s.autoStartBreaks) {
        endTimeRef.current = Date.now() + nextDur * 1000;
        setRunning(true);
        playSound('breakStart');
      }
    } else {
      const nextDur = s.focusMinutes * 60;
      setPhase('focus');
      setDuration(nextDur);
      setRemaining(nextDur);

      playSound('focusStart');
      triggerHaptic('select');

      const title = 'Break complete';
      const message = `Ready for a ${s.focusMinutes}-minute focus session.`;

      if (s.breakReminders) {
        setReminder({
          id: `${Date.now()}`,
          type: 'back_to_focus',
          title,
          message,
          tip: 'Pick one task and close distractions before starting.',
          nextPhase: 'focus',
          nextMinutes: s.focusMinutes,
        });
        sendBrowserNotification(title, message);
        onNotifyRef.current?.(`${title} — Ready to focus`);
      }

      if (s.autoStartFocus) {
        endTimeRef.current = Date.now() + nextDur * 1000;
        setRunning(true);
        syncAmbientForState('focus', true);
      }
    }
  }, [sendBrowserNotification, syncAmbientForState]);

  // Accurate interval based on absolute target timestamp
  useEffect(() => {
    if (!running) return;
    if (!endTimeRef.current) {
      endTimeRef.current = Date.now() + remaining * 1000;
    }

    const tick = () => {
      if (!endTimeRef.current) return;
      const secsLeft = Math.ceil((endTimeRef.current - Date.now()) / 1000);
      if (secsLeft <= 0) {
        finishPhase();
      } else {
        setRemaining(secsLeft);
      }
    };

    tick();
    const id = window.setInterval(tick, 250);
    return () => clearInterval(id);
  }, [running, finishPhase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reflect live timer in browser tab title while running
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (running) {
      document.title = `${formatClock(remaining)} · ${PHASE_LABELS[phase]} — ACE`;
    } else {
      document.title = originalTitleRef.current;
    }
    return () => {
      document.title = originalTitleRef.current;
    };
  }, [running, remaining, phase]);

  const start = useCallback(() => {
    setReminder(null);
    const secs = remaining > 0 ? remaining : durationForPhase(phaseRef.current, settingsRef.current);
    setRemaining(secs);
    endTimeRef.current = Date.now() + secs * 1000;
    setRunning(true);
    playSound(phaseRef.current === 'focus' ? 'focusStart' : 'breakStart');
    triggerHaptic('select');
    syncAmbientForState(phaseRef.current, true);
  }, [remaining, syncAmbientForState]);

  const pause = useCallback(() => {
    if (endTimeRef.current) {
      const left = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setRemaining(left);
    }
    endTimeRef.current = null;
    setRunning(false);
    playSound('click');
    triggerHaptic('tap');
  }, []);

  const toggle = useCallback(() => {
    if (running) pause();
    else start();
  }, [running, pause, start]);

  const reset = useCallback(() => {
    const dur = durationForPhase(phaseRef.current, settingsRef.current);
    endTimeRef.current = null;
    setRunning(false);
    setDuration(dur);
    setRemaining(dur);
    setReminder(null);
    playSound('click');
    triggerHaptic('tap');
  }, []);

  const selectPhase = useCallback((nextPhase: PomodoroPhase) => {
    const dur = durationForPhase(nextPhase, settingsRef.current);
    endTimeRef.current = null;
    setRunning(false);
    setPhase(nextPhase);
    setDuration(dur);
    setRemaining(dur);
    setReminder(null);
    playSound('click');
    triggerHaptic('select');
    if (nextPhase !== 'focus' && settingsRef.current.pauseAudioOnBreak) {
      stopAmbientSound();
    }
  }, []);

  const skip = useCallback(() => {
    const nextPhase: PomodoroPhase =
      phaseRef.current === 'focus'
        ? cycleRef.current + 1 >= settingsRef.current.sessionsPerCycle
          ? 'long_break'
          : 'short_break'
        : 'focus';
    if (phaseRef.current === 'focus' && nextPhase === 'long_break') {
      setCycleCount(0);
    } else if (phaseRef.current === 'focus') {
      setCycleCount((c) => c + 1);
    }
    selectPhase(nextPhase);
  }, [selectPhase]);

  const selectAmbient = useCallback((sound: AmbientSound) => {
    setAmbient(sound);
    ambientRef.current = sound;
    if (sound === 'off') {
      stopAmbientSound();
    } else {
      playAmbientSound(sound, volumeRef.current);
    }
    playSound('click');
    triggerHaptic('select');
  }, []);

  const changeVolume = useCallback((next: number) => {
    const clamped = Math.min(1, Math.max(0.05, next));
    setVolume(clamped);
    volumeRef.current = clamped;
    setAmbientVolume(clamped);
  }, []);

  const updateSettings = useCallback((patch: Partial<PomodoroSettings>) => {
    setSettings((prev) => {
      const next: PomodoroSettings = {
        ...prev,
        ...patch,
      };
      // If browser reminders are being turned on, request Notification permission cleanly
      if (
        patch.breakReminders === true &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => {});
      }
      // If timer is stopped and duration changed for the current phase, update immediately
      if (!endTimeRef.current) {
        const dur = durationForPhase(phaseRef.current, next);
        setDuration(dur);
        setRemaining(dur);
      }
      if (patch.pauseAudioOnBreak === true && phaseRef.current !== 'focus') {
        stopAmbientSound();
      }
      return next;
    });
  }, []);

  const applyPreset = useCallback(
    (preset: Pick<PomodoroPreset, 'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes'>) => {
      const nextFocus = clamp(preset.focusMinutes, 5, 120, 25);
      const nextShort = clamp(preset.shortBreakMinutes, 1, 45, 5);
      const nextLong = clamp(preset.longBreakMinutes, 5, 60, 15);
      const nextSettings: PomodoroSettings = {
        ...settingsRef.current,
        focusMinutes: nextFocus,
        shortBreakMinutes: nextShort,
        longBreakMinutes: nextLong,
      };
      settingsRef.current = nextSettings;
      setSettings(nextSettings);
      endTimeRef.current = null;
      setRunning(false);
      const dur = durationForPhase(phaseRef.current, nextSettings);
      setDuration(dur);
      setRemaining(dur);
      setReminder(null);
      playSound('click');
      triggerHaptic('select');
    },
    []
  );

  const addCustomPreset = useCallback(
    (input: {
      label?: string;
      focusMinutes: number;
      shortBreakMinutes: number;
      longBreakMinutes: number;
    }) => {
      const focusMinutes = clamp(input.focusMinutes, 5, 120, 25);
      const shortBreakMinutes = clamp(input.shortBreakMinutes, 1, 45, 5);
      const longBreakMinutes = clamp(input.longBreakMinutes, 5, 60, 15);
      const rawLabel = input.label?.trim().slice(0, 24) ?? '';
      const created: PomodoroPreset = {
        id: `custom-${Date.now().toString(36)}`,
        label: rawLabel || `${focusMinutes}/${shortBreakMinutes}`,
        focusMinutes,
        shortBreakMinutes,
        longBreakMinutes,
        isCustom: true,
      };
      setCustomPresets((prev) => [...prev, created]);
      applyPreset(created);
      return created;
    },
    [applyPreset]
  );

  const removeCustomPreset = useCallback((id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
    playSound('click');
    triggerHaptic('tap');
  }, []);

  const startTaskFocus = useCallback((taskId: string) => {
    setLinkedTaskId(taskId);
    if (!running && phaseRef.current !== 'focus') {
      const dur = durationForPhase('focus', settingsRef.current);
      setPhase('focus');
      setDuration(dur);
      setRemaining(dur);
    }
    setReminder(null);
  }, [running]);

  const dismissReminder = useCallback(() => setReminder(null), []);

  const startFromReminder = useCallback(() => {
    setReminder(null);
    const dur = durationForPhase(phaseRef.current, settingsRef.current);
    setDuration(dur);
    setRemaining(dur);
    endTimeRef.current = Date.now() + dur * 1000;
    setRunning(true);
    playSound(phaseRef.current === 'focus' ? 'focusStart' : 'breakStart');
    triggerHaptic('select');
    syncAmbientForState(phaseRef.current, true);
  }, [syncAmbientForState]);

  const todayStats = useMemo(() => {
    const key = todayISO();
    return log[key] ?? { sessions: 0, minutes: 0 };
  }, [log]);

  const isDirty = running || remaining < duration;

  return {
    settings,
    customPresets,
    phase,
    duration,
    remaining,
    running,
    isDirty,
    cycleCount,
    todayStats,
    focusLog: log,
    linkedTaskId,
    ambient,
    volume,
    reminder,
    start,
    pause,
    toggle,
    reset,
    skip,
    selectPhase,
    selectAmbient,
    changeVolume,
    updateSettings,
    applyPreset,
    addCustomPreset,
    removeCustomPreset,
    setLinkedTaskId,
    startTaskFocus,
    dismissReminder,
    startFromReminder,
  };
}
