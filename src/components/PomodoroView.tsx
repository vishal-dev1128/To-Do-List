import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Check,
  ChevronDown,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AmbientSound,
  PomodoroPhase,
  PomodoroPreset,
  PomodoroSettings,
  Task,
} from '../types';
import { AMBIENT_PRESETS } from '../lib/ambientAudio';
import {
  BUILT_IN_POMODORO_PRESETS,
  formatClock,
  PHASE_LABELS,
  type BreakReminder,
} from '../hooks/usePomodoro';
import { PRIORITY_META } from '../lib/themes';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import { SlidingPillGroup } from './SlidingPillGroup';

interface PomodoroController {
  settings: PomodoroSettings;
  customPresets: PomodoroPreset[];
  phase: PomodoroPhase;
  duration: number;
  remaining: number;
  running: boolean;
  cycleCount: number;
  todayStats: { sessions: number; minutes: number };
  linkedTaskId: string | null;
  ambient: AmbientSound;
  volume: number;
  reminder: BreakReminder | null;
  toggle: () => void;
  reset: () => void;
  skip: () => void;
  selectPhase: (phase: PomodoroPhase) => void;
  selectAmbient: (sound: AmbientSound) => void;
  changeVolume: (volume: number) => void;
  updateSettings: (patch: Partial<PomodoroSettings>) => void;
  applyPreset: (
    preset: Pick<PomodoroPreset, 'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes'>
  ) => void;
  addCustomPreset: (input: {
    label?: string;
    focusMinutes: number;
    shortBreakMinutes: number;
    longBreakMinutes: number;
  }) => PomodoroPreset;
  removeCustomPreset: (id: string) => void;
  setLinkedTaskId: (taskId: string | null) => void;
  dismissReminder: () => void;
  startFromReminder: () => void;
}

interface PomodoroViewProps {
  pomodoro: PomodoroController;
  tasks: Task[];
  zenOpen?: boolean;
  onZenOpenChange?: (open: boolean) => void;
  onToggleComplete: (taskId: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onSelectTask: (taskId: string) => void;
}

const DIAL_TICKS = Array.from({ length: 60 }, (_, i) => i);

const Stepper: React.FC<{
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
}> = ({ label, value, unit, min, max, step = 1, onChange }) => (
  <div className="flex items-center justify-between gap-3 py-2.5">
    <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
      {label}
    </span>
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => {
          onChange(Math.max(min, value - step));
          playSound('click');
        }}
        disabled={value <= min}
        aria-label={`Decrease ${label}`}
        className="w-8 h-8 rounded-lg border flex items-center justify-center disabled:opacity-30 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
        style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <span
        className="w-12 text-center text-xs font-mono-num font-semibold"
        style={{ color: 'var(--text-primary)' }}
      >
        {value}
        {unit}
      </span>
      <button
        type="button"
        onClick={() => {
          onChange(Math.min(max, value + step));
          playSound('click');
        }}
        disabled={value >= max}
        aria-label={`Increase ${label}`}
        className="w-8 h-8 rounded-lg border flex items-center justify-center disabled:opacity-30 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
        style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  </div>
);

const ToggleRow: React.FC<{
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, detail, checked, onChange }) => (
  <div className="flex items-center justify-between gap-3 py-2.5">
    <div className="min-w-0">
      <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
        {label}
      </p>
      {detail && (
        <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
          {detail}
        </p>
      )}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => {
        onChange(!checked);
        playSound('click');
        triggerHaptic('select');
      }}
      className="relative w-10 h-6 rounded-full shrink-0 transition-colors border"
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'var(--bg-input)',
        borderColor: 'var(--border-glass-strong)',
      }}
    >
      <span
        className="block w-4 h-4 rounded-full transition-transform"
        style={{
          backgroundColor: checked ? 'var(--accent-contrast)' : 'var(--text-secondary)',
          transform: checked ? 'translateX(18px)' : 'translateX(3px)',
        }}
      />
    </button>
  </div>
);

export const PomodoroView: React.FC<PomodoroViewProps> = ({
  pomodoro,
  tasks,
  zenOpen: controlledZenOpen,
  onZenOpenChange,
  onToggleComplete,
  onToggleSubtask,
  onSelectTask,
}) => {
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'timer' | 'preset'>('timer');
  const [showPicker, setShowPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [customFocus, setCustomFocus] = useState(pomodoro.settings.focusMinutes);
  const [customShortBreak, setCustomShortBreak] = useState(pomodoro.settings.shortBreakMinutes);
  const [customLongBreak, setCustomLongBreak] = useState(pomodoro.settings.longBreakMinutes);
  const [internalZenOpen, setInternalZenOpen] = useState(false);
  const zenOpen = controlledZenOpen ?? internalZenOpen;
  const setZenOpen = (next: boolean) => {
    setInternalZenOpen(next);
    onZenOpenChange?.(next);
  };

  const allPresets = useMemo(
    () => [...BUILT_IN_POMODORO_PRESETS, ...pomodoro.customPresets],
    [pomodoro.customPresets]
  );

  const activePresetId = useMemo(() => {
    const match = allPresets.find(
      (p) =>
        p.focusMinutes === pomodoro.settings.focusMinutes &&
        p.shortBreakMinutes === pomodoro.settings.shortBreakMinutes &&
        p.longBreakMinutes === pomodoro.settings.longBreakMinutes
    );
    return match?.id ?? null;
  }, [
    allPresets,
    pomodoro.settings.focusMinutes,
    pomodoro.settings.shortBreakMinutes,
    pomodoro.settings.longBreakMinutes,
  ]);

  const openSettingsSheet = (tab: 'timer' | 'preset') => {
    setSettingsTab(tab);
    if (tab === 'preset') {
      setCustomFocus(pomodoro.settings.focusMinutes);
      setCustomShortBreak(pomodoro.settings.shortBreakMinutes);
      setCustomLongBreak(pomodoro.settings.longBreakMinutes);
      setCustomLabel('');
    }
    setShowSettingsSheet(true);
    playSound('click');
  };

  const handleSaveCustomPreset = (e: React.FormEvent) => {
    e.preventDefault();
    pomodoro.addCustomPreset({
      label: customLabel,
      focusMinutes: customFocus,
      shortBreakMinutes: customShortBreak,
      longBreakMinutes: customLongBreak,
    });
    setShowSettingsSheet(false);
    setCustomLabel('');
  };

  const openTasks = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return tasks
      .filter((t) => t.status !== 'done')
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .sort((a, b) => PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank);
  }, [tasks, pickerQuery]);

  const linkedTask = useMemo(
    () =>
      pomodoro.linkedTaskId
        ? tasks.find((t) => t.id === pomodoro.linkedTaskId) ?? null
        : null,
    [tasks, pomodoro.linkedTaskId]
  );

  const progress =
    pomodoro.duration > 0
      ? Math.min(1, Math.max(0, 1 - pomodoro.remaining / pomodoro.duration))
      : 0;
  const radius = 122;
  const circumference = 2 * Math.PI * radius;
  const isBreak = pomodoro.phase !== 'focus';
  const phaseColor = isBreak ? '#10b981' : 'var(--accent)';
  const phaseContrast = isBreak ? '#04120b' : 'var(--accent-contrast)';
  const sessionIndex = Math.min(
    pomodoro.settings.sessionsPerCycle,
    pomodoro.cycleCount + (isBreak ? 0 : 1)
  );
  const canNudgeDuration = !pomodoro.running && pomodoro.remaining === pomodoro.duration;
  const notificationStatus =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  const handleNudgeCurrentPhase = (deltaMinutes: number) => {
    if (!canNudgeDuration) return;
    if (pomodoro.phase === 'focus') {
      const next = Math.min(120, Math.max(5, pomodoro.settings.focusMinutes + deltaMinutes));
      pomodoro.updateSettings({ focusMinutes: next });
    } else if (pomodoro.phase === 'short_break') {
      const next = Math.min(45, Math.max(1, pomodoro.settings.shortBreakMinutes + deltaMinutes));
      pomodoro.updateSettings({ shortBreakMinutes: next });
    } else {
      const next = Math.min(60, Math.max(5, pomodoro.settings.longBreakMinutes + deltaMinutes));
      pomodoro.updateSettings({ longBreakMinutes: next });
    }
    playSound('click');
    triggerHaptic('tap');
  };

  const renderDial = (size: 'normal' | 'zen') => {
    const dim =
      size === 'zen'
        ? 'w-[288px] h-[288px] sm:w-[340px] sm:h-[340px]'
        : 'w-[244px] h-[244px] sm:w-[272px] sm:h-[272px]';
    return (
      <div className={`relative ${dim} flex items-center justify-center select-none`}>
        {pomodoro.running && (
          <motion.div
            animate={{ scale: [0.97, 1.03, 0.97], opacity: [0.14, 0.26, 0.14] }}
            transition={{ duration: 4.4, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute inset-5 rounded-full pointer-events-none"
            style={{
              background: isBreak
                ? 'radial-gradient(circle, rgba(16,185,129,0.22) 0%, transparent 72%)'
                : 'radial-gradient(circle, var(--accent-soft) 0%, transparent 72%)',
            }}
          />
        )}

        <svg className="w-full h-full -rotate-90" viewBox="0 0 280 280" aria-hidden="true">
          {DIAL_TICKS.map((tick) => {
            const angle = (tick / 60) * Math.PI * 2;
            const isMajor = tick % 5 === 0;
            const rOuter = 136;
            const rInner = isMajor ? 129.5 : 133;
            const x1 = 140 + rInner * Math.cos(angle);
            const y1 = 140 + rInner * Math.sin(angle);
            const x2 = 140 + rOuter * Math.cos(angle);
            const y2 = 140 + rOuter * Math.sin(angle);
            return (
              <line
                key={tick}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isMajor ? 'var(--text-muted)' : 'var(--border-glass-strong)'}
                strokeOpacity={isMajor ? 0.55 : 0.35}
                strokeWidth={isMajor ? 1.5 : 1}
                strokeLinecap="round"
              />
            );
          })}

          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke="var(--border-glass)"
            strokeWidth="4.5"
          />

          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke={phaseColor}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            style={{ transition: 'stroke-dashoffset 450ms linear, stroke 220ms ease' }}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          <span
            className="text-xs font-medium tracking-wide mb-2"
            style={{ color: isBreak ? '#10b981' : 'var(--text-muted)' }}
          >
            {PHASE_LABELS[pomodoro.phase]}
          </span>
          <span
            className={`${
              size === 'zen'
                ? 'text-[60px] sm:text-[72px]'
                : 'text-[52px] sm:text-[60px]'
            } leading-none font-mono-num font-semibold tracking-[-0.04em]`}
            style={{ color: 'var(--text-primary)' }}
          >
            {formatClock(pomodoro.remaining)}
          </span>
          <span className="text-xs font-mono-num mt-2.5" style={{ color: 'var(--text-muted)' }}>
            {pomodoro.running
              ? isBreak
                ? 'Recharge'
                : `Round ${sessionIndex}/${pomodoro.settings.sessionsPerCycle}`
              : pomodoro.remaining < pomodoro.duration
              ? 'Paused'
              : `Round ${sessionIndex}/${pomodoro.settings.sessionsPerCycle}`}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Break / Next Session Reminder Banner */}
      <AnimatePresence>
        {pomodoro.reminder && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--bg-glass-strong)',
              borderColor:
                pomodoro.reminder.type === 'take_break'
                  ? 'rgba(16, 185, 129, 0.35)'
                  : 'var(--accent-ring)',
            }}
          >
            <div className="flex items-start gap-3 min-w-0">
              <Bell
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{
                  color:
                    pomodoro.reminder.type === 'take_break'
                      ? '#10b981'
                      : 'var(--text-primary)',
                }}
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {pomodoro.reminder.title}
                </p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {pomodoro.reminder.message} · {pomodoro.reminder.tip}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={pomodoro.dismissReminder}
                className="h-9 px-3 rounded-xl border text-xs font-medium"
                style={{
                  borderColor: 'var(--border-glass)',
                  color: 'var(--text-secondary)',
                }}
              >
                Later
              </button>
              <button
                type="button"
                onClick={pomodoro.startFromReminder}
                className="h-9 px-4 rounded-xl text-xs font-semibold whitespace-nowrap"
                style={{
                  backgroundColor:
                    pomodoro.reminder.type === 'take_break' ? '#10b981' : 'var(--accent)',
                  color:
                    pomodoro.reminder.type === 'take_break'
                      ? '#04120b'
                      : 'var(--accent-contrast)',
                }}
              >
                Start {pomodoro.reminder.nextMinutes}m{' '}
                {pomodoro.reminder.type === 'take_break' ? 'Break' : 'Focus'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Split Architecture: Serene Timer Stage (Left) + Practical Session Rail (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.22fr)_minmax(340px,0.78fr)] gap-4 items-stretch">
        {/* LEFT: Primary Timer Stage */}
        <section
          className="rounded-2xl border p-5 sm:p-7 flex flex-col items-center justify-between gap-6"
          style={{
            backgroundColor: 'var(--bg-glass)',
            borderColor: 'var(--border-glass)',
          }}
        >
          {/* Top bar inside stage: Phase selector + Settings/Zen actions */}
          <div className="w-full flex items-center justify-between gap-2">
            <SlidingPillGroup
              activeId={pomodoro.phase}
              className="inline-flex items-center p-0.5 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-glass)',
              }}
              pillClassName="rounded-lg transition-colors duration-200"
              pillStyle={{
                backgroundColor: phaseColor,
              }}
            >
              {(
                [
                  { id: 'focus', label: 'Focus' },
                  { id: 'short_break', label: 'Short' },
                  { id: 'long_break', label: 'Long' },
                ] as const
              ).map((item) => {
                const active = pomodoro.phase === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-pill-id={item.id}
                    onClick={() => pomodoro.selectPhase(item.id)}
                    className="relative z-10 px-3 sm:px-3.5 h-8 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors"
                    style={{
                      color: active
                        ? item.id === 'focus'
                          ? 'var(--accent-contrast)'
                          : '#04120b'
                        : 'var(--text-secondary)',
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </SlidingPillGroup>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => openSettingsSheet('timer')}
                aria-label="Timer settings"
                className="w-9 h-9 rounded-xl border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                style={{
                  borderColor: 'var(--border-glass)',
                  color: 'var(--text-secondary)',
                  backgroundColor: 'var(--bg-input)',
                }}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZenOpen(true);
                  playSound('click');
                }}
                aria-label="Open fullscreen Zen mode"
                className="w-9 h-9 rounded-xl border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                style={{
                  borderColor: 'var(--border-glass)',
                  color: 'var(--text-secondary)',
                  backgroundColor: 'var(--bg-input)',
                }}
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Center Dial + Quick Duration Nudge */}
          <div className="flex items-center justify-center gap-2 sm:gap-5 w-full">
            <button
              type="button"
              disabled={!canNudgeDuration}
              onClick={() => handleNudgeCurrentPhase(pomodoro.phase === 'short_break' ? -1 : -5)}
              aria-label="Decrease duration"
              className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 disabled:opacity-25 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-opacity"
              style={{
                borderColor: 'var(--border-glass)',
                color: 'var(--text-secondary)',
              }}
            >
              <Minus className="w-4 h-4" />
            </button>

            {renderDial('normal')}

            <button
              type="button"
              disabled={!canNudgeDuration}
              onClick={() => handleNudgeCurrentPhase(pomodoro.phase === 'short_break' ? 1 : 5)}
              aria-label="Increase duration"
              className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 disabled:opacity-25 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-opacity"
              style={{
                borderColor: 'var(--border-glass)',
                color: 'var(--text-secondary)',
              }}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={pomodoro.reset}
              aria-label="Reset timer"
              className="w-11 h-11 rounded-xl border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
              style={{
                borderColor: 'var(--border-glass)',
                backgroundColor: 'var(--bg-input)',
                color: 'var(--text-primary)',
              }}
            >
              <RotateCcw className="w-[18px] h-[18px]" />
            </button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={pomodoro.toggle}
              className="h-12 px-8 rounded-xl inline-flex items-center gap-2 text-sm font-semibold shadow-sm"
              style={{
                backgroundColor: phaseColor,
                color: phaseContrast,
              }}
            >
              {pomodoro.running ? (
                <>
                  <Pause className="w-4 h-4 fill-current" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  {pomodoro.remaining < pomodoro.duration
                    ? 'Resume'
                    : isBreak
                    ? 'Start Break'
                    : 'Start Focus'}
                </>
              )}
            </motion.button>

            <button
              type="button"
              onClick={pomodoro.skip}
              aria-label={isBreak ? 'Skip to focus' : 'Skip to break'}
              title={isBreak ? 'Skip to focus' : 'Skip to break'}
              className="w-11 h-11 rounded-xl border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
              style={{
                borderColor: 'var(--border-glass)',
                backgroundColor: 'var(--bg-input)',
                color: 'var(--text-primary)',
              }}
            >
              <SkipForward className="w-[18px] h-[18px]" />
            </button>
          </div>

          {/* Bottom Preset Row */}
          <div className="w-full pt-4 border-t flex flex-wrap items-center justify-center gap-1.5" style={{ borderColor: 'var(--border-glass)' }}>
            {allPresets.map((preset) => {
              const active = activePresetId === preset.id;
              const ratio = `${preset.focusMinutes}/${preset.shortBreakMinutes}`;
              return (
                <div
                  key={preset.id}
                  className="inline-flex items-center rounded-lg border overflow-hidden"
                  style={{
                    backgroundColor: active ? phaseColor : 'var(--bg-input)',
                    borderColor: active ? phaseColor : 'var(--border-glass)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => pomodoro.applyPreset(preset)}
                    className="h-8 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    style={{
                      color: active ? phaseContrast : 'var(--text-secondary)',
                    }}
                  >
                    <span className="font-mono-num">{ratio}</span>
                    {preset.label && preset.label !== ratio && (
                      <span className="text-[11px] font-medium opacity-80">
                        {preset.label}
                      </span>
                    )}
                  </button>
                  {preset.isCustom && (
                    <button
                      type="button"
                      onClick={() => pomodoro.removeCustomPreset(preset.id)}
                      aria-label={`Remove ${preset.label}`}
                      className="pr-2 pl-0.5 h-8 flex items-center justify-center opacity-70 hover:opacity-100"
                      style={{
                        color: active ? phaseContrast : 'var(--text-muted)',
                      }}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => openSettingsSheet('preset')}
              className="h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
              style={{
                borderColor: 'var(--border-glass)',
                color: 'var(--text-muted)',
              }}
            >
              <Plus className="w-3 h-3" />
              Custom
            </button>
          </div>
        </section>

        {/* RIGHT: Practical Session Rail (Single container, hairline dividers — no card soup!) */}
        <aside
          className="rounded-2xl border flex flex-col divide-y overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-glass)',
            borderColor: 'var(--border-glass)',
          }}
        >
          {/* 1. Today's Session Telemetry */}
          <div className="p-4 space-y-3" style={{ borderColor: 'var(--border-glass)' }}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Sessions today
                </p>
                <p
                  className="text-2xl font-mono-num font-semibold mt-0.5"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {pomodoro.todayStats.sessions}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Focused time
                </p>
                <p
                  className="text-2xl font-mono-num font-semibold mt-0.5"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {pomodoro.todayStats.minutes}
                  <span className="text-xs font-medium ml-0.5" style={{ color: 'var(--text-muted)' }}>
                    m
                  </span>
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span style={{ color: 'var(--text-muted)' }}>Cycle progress</span>
                <span className="font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                  {pomodoro.cycleCount}/{pomodoro.settings.sessionsPerCycle} rounds
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {Array.from({ length: pomodoro.settings.sessionsPerCycle }).map((_, idx) => {
                  const filled = idx < pomodoro.cycleCount;
                  const current = idx === pomodoro.cycleCount && !isBreak;
                  return (
                    <span
                      key={idx}
                      className="h-1.5 flex-1 rounded-full transition-colors"
                      style={{
                        backgroundColor: filled
                          ? phaseColor
                          : current
                          ? 'color-mix(in srgb, var(--accent) 32%, transparent)'
                          : 'var(--border-glass-strong)',
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. Linked Task Anchor */}
          <div className="p-4 space-y-3 flex-1" style={{ borderColor: 'var(--border-glass)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                Active task
              </span>
              <button
                type="button"
                onClick={() => setShowPicker((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium hover:underline underline-offset-4"
                style={{ color: 'var(--text-secondary)' }}
              >
                {linkedTask ? 'Switch' : 'Choose task'}
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${showPicker ? 'rotate-180' : ''}`}
                />
              </button>
            </div>

            {linkedTask ? (
              <div className="space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleComplete(linkedTask.id)}
                    aria-label={
                      linkedTask.status === 'done' ? 'Mark task incomplete' : 'Complete task'
                    }
                    className="mt-0.5 w-[18px] h-[18px] rounded-full border flex items-center justify-center shrink-0 transition-colors"
                    style={{
                      backgroundColor:
                        linkedTask.status === 'done' ? 'var(--accent)' : 'transparent',
                      borderColor:
                        linkedTask.status === 'done'
                          ? 'var(--accent)'
                          : PRIORITY_META[linkedTask.priority].color,
                      color: 'var(--accent-contrast)',
                    }}
                  >
                    {linkedTask.status === 'done' && (
                      <Check className="w-2.5 h-2.5" strokeWidth={3} />
                    )}
                  </button>
                  <div className="flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectTask(linkedTask.id)}
                      className={`text-left text-sm font-medium leading-snug hover:underline underline-offset-4 ${
                        linkedTask.status === 'done' ? 'line-through opacity-50' : ''
                      }`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {linkedTask.title}
                    </button>
                    <p
                      className="text-[11.5px] mt-0.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span style={{ color: PRIORITY_META[linkedTask.priority].color }}>
                        {PRIORITY_META[linkedTask.priority].label}
                      </span>
                      {linkedTask.subtasks.length > 0 && (
                        <span className="font-mono-num">
                          {' '}
                          · {linkedTask.subtasks.filter((s) => s.completed).length}/
                          {linkedTask.subtasks.length} steps
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => pomodoro.setLinkedTaskId(null)}
                    aria-label="Unlink task"
                    className="p-1 rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {linkedTask.subtasks.length > 0 && (
                  <div
                    className="pt-2 border-t space-y-1 max-h-36 overflow-y-auto"
                    style={{ borderColor: 'var(--border-glass)' }}
                  >
                    {linkedTask.subtasks.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => onToggleSubtask(linkedTask.id, sub.id)}
                        className="w-full flex items-center gap-2 py-1.5 px-2 rounded-lg text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: sub.completed ? 'var(--accent)' : 'transparent',
                            borderColor: sub.completed
                              ? 'var(--accent)'
                              : 'var(--border-glass-strong)',
                            color: 'var(--accent-contrast)',
                          }}
                        >
                          {sub.completed && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                        </span>
                        <span
                          className={`text-xs truncate ${
                            sub.completed ? 'line-through opacity-50' : ''
                          }`}
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {sub.title}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Pick one task to anchor this session, or run an open focus sprint.
              </p>
            )}

            <AnimatePresence initial={false}>
              {showPicker && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div
                    className="pt-2.5 border-t space-y-2"
                    style={{ borderColor: 'var(--border-glass)' }}
                  >
                    <input
                      value={pickerQuery}
                      onChange={(e) => setPickerQuery(e.target.value)}
                      placeholder="Filter open tasks…"
                      className="w-full h-8 px-2.5 rounded-lg border text-xs focus-visible:outline-1"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <div className="space-y-0.5 max-h-40 overflow-y-auto">
                      {openTasks.length === 0 ? (
                        <p className="text-xs py-2" style={{ color: 'var(--text-muted)' }}>
                          No open tasks found.
                        </p>
                      ) : (
                        openTasks.slice(0, 12).map((t) => {
                          const active = t.id === pomodoro.linkedTaskId;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                pomodoro.setLinkedTaskId(t.id);
                                setShowPicker(false);
                                setPickerQuery('');
                                playSound('click');
                                triggerHaptic('select');
                              }}
                              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                              style={{
                                backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                              }}
                            >
                              <span className="truncate font-medium">{t.title}</span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 3. Ambient Sound Controls */}
          <div className="p-4 space-y-3" style={{ borderColor: 'var(--border-glass)' }}>
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-xs font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {pomodoro.ambient === 'off' ? (
                  <VolumeX className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                Ambient audio
              </span>

              {pomodoro.ambient !== 'off' && (
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    aria-label="Ambient volume"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={pomodoro.volume}
                    onChange={(e) => pomodoro.changeVolume(Number(e.target.value))}
                    className="w-20 accent-current cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  />
                  <span
                    className="text-[11px] font-mono-num w-8 text-right"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {Math.round(pomodoro.volume * 100)}%
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {AMBIENT_PRESETS.map((preset) => {
                const active = pomodoro.ambient === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => pomodoro.selectAmbient(preset.id)}
                    title={preset.detail}
                    className="h-9 px-2 rounded-lg border text-xs font-medium truncate transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--bg-input)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-glass)',
                      color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {AMBIENT_PRESETS.find((p) => p.id === pomodoro.ambient)?.detail ??
                'Offline synthesized audio'}
              {isBreak && pomodoro.ambient !== 'off' && pomodoro.settings.pauseAudioOnBreak
                ? ' · Paused during break'
                : ''}
            </p>
          </div>
        </aside>
      </div>

      {/* Settings & Custom Preset Sheet (No jarring layout jump!) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {showSettingsSheet && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
                onClick={() => setShowSettingsSheet(false)}
              >
                <motion.div
                  initial={{ y: 20, opacity: 0, scale: 0.98 }}
                  animate={{ y: 0, opacity: 1, scale: 1 }}
                  exit={{ y: 16, opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  role="dialog"
                  aria-modal="true"
                  aria-label="Focus settings"
                  onClick={(e) => e.stopPropagation()}
                  className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border p-4 sm:p-5 space-y-4 shadow-2xl pb-[max(1rem,env(safe-area-inset-bottom))]"
                  style={{
                    backgroundColor: 'var(--bg-glass-strong)',
                    borderColor: 'var(--border-glass-strong)',
                    backdropFilter: 'blur(28px) saturate(160%)',
                    WebkitBackdropFilter: 'blur(28px) saturate(160%)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className="inline-flex items-center p-0.5 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setSettingsTab('timer')}
                        className="h-7 px-3 rounded-lg text-xs font-semibold"
                        style={{
                          backgroundColor:
                            settingsTab === 'timer' ? 'var(--accent)' : 'transparent',
                          color:
                            settingsTab === 'timer'
                              ? 'var(--accent-contrast)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        Timer settings
                      </button>
                      <button
                        type="button"
                        onClick={() => setSettingsTab('preset')}
                        className="h-7 px-3 rounded-lg text-xs font-semibold"
                        style={{
                          backgroundColor:
                            settingsTab === 'preset' ? 'var(--accent)' : 'transparent',
                          color:
                            settingsTab === 'preset'
                              ? 'var(--accent-contrast)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        New preset
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSettingsSheet(false)}
                      aria-label="Close settings"
                      className="w-8 h-8 rounded-lg border flex items-center justify-center"
                      style={{
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {settingsTab === 'timer' ? (
                    <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-0.5">
                      <div className="divide-y" style={{ borderColor: 'var(--border-glass)' }}>
                        <Stepper
                          label="Focus length"
                          value={pomodoro.settings.focusMinutes}
                          unit="m"
                          min={5}
                          max={120}
                          step={5}
                          onChange={(v) => pomodoro.updateSettings({ focusMinutes: v })}
                        />
                        <Stepper
                          label="Short break"
                          value={pomodoro.settings.shortBreakMinutes}
                          unit="m"
                          min={1}
                          max={45}
                          onChange={(v) => pomodoro.updateSettings({ shortBreakMinutes: v })}
                        />
                        <Stepper
                          label="Long break"
                          value={pomodoro.settings.longBreakMinutes}
                          unit="m"
                          min={5}
                          max={60}
                          step={5}
                          onChange={(v) => pomodoro.updateSettings({ longBreakMinutes: v })}
                        />
                        <Stepper
                          label="Rounds before long break"
                          value={pomodoro.settings.sessionsPerCycle}
                          unit=""
                          min={2}
                          max={8}
                          onChange={(v) => pomodoro.updateSettings({ sessionsPerCycle: v })}
                        />
                      </div>

                      <div
                        className="pt-2 border-t divide-y"
                        style={{ borderColor: 'var(--border-glass)' }}
                      >
                        <ToggleRow
                          label="Break reminders"
                          detail={
                            notificationStatus === 'denied'
                              ? 'In-app chime active (browser alerts blocked)'
                              : 'Chime and break alert'
                          }
                          checked={pomodoro.settings.breakReminders}
                          onChange={(v) => pomodoro.updateSettings({ breakReminders: v })}
                        />
                        <ToggleRow
                          label="Auto-start breaks"
                          detail="Start break timer when focus ends"
                          checked={pomodoro.settings.autoStartBreaks}
                          onChange={(v) => pomodoro.updateSettings({ autoStartBreaks: v })}
                        />
                        <ToggleRow
                          label="Auto-start next focus"
                          detail="Resume focus right after break"
                          checked={pomodoro.settings.autoStartFocus}
                          onChange={(v) => pomodoro.updateSettings({ autoStartFocus: v })}
                        />
                        <ToggleRow
                          label="Pause audio on breaks"
                          detail="Fade ambient sound while resting"
                          checked={pomodoro.settings.pauseAudioOnBreak}
                          onChange={(v) => pomodoro.updateSettings({ pauseAudioOnBreak: v })}
                        />
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleSaveCustomPreset} className="space-y-3">
                      <input
                        type="text"
                        value={customLabel}
                        onChange={(e) => setCustomLabel(e.target.value)}
                        maxLength={24}
                        placeholder={`Preset name (defaults to ${customFocus}/${customShortBreak})`}
                        className="w-full h-9 px-3 rounded-xl border text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-glass)',
                          color: 'var(--text-primary)',
                        }}
                      />

                      <div className="divide-y" style={{ borderColor: 'var(--border-glass)' }}>
                        <Stepper
                          label="Focus duration"
                          value={customFocus}
                          unit="m"
                          min={5}
                          max={120}
                          step={5}
                          onChange={setCustomFocus}
                        />
                        <Stepper
                          label="Short break"
                          value={customShortBreak}
                          unit="m"
                          min={1}
                          max={45}
                          step={1}
                          onChange={setCustomShortBreak}
                        />
                        <Stepper
                          label="Long break"
                          value={customLongBreak}
                          unit="m"
                          min={5}
                          max={60}
                          step={5}
                          onChange={setCustomLongBreak}
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setShowSettingsSheet(false)}
                          className="h-9 px-3.5 rounded-xl border text-xs font-medium"
                          style={{
                            borderColor: 'var(--border-glass)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="h-9 px-4 rounded-xl text-xs font-semibold"
                          style={{
                            backgroundColor: 'var(--accent)',
                            color: 'var(--accent-contrast)',
                          }}
                        >
                          Save & Apply
                        </button>
                      </div>
                    </form>
                  )}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Portaled Zen Fullscreen Timer */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {zenOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[70] flex flex-col items-center justify-center p-6 backdrop-blur-3xl"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 94%, transparent)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setZenOpen(false)}
                  aria-label="Exit Zen mode"
                  className="absolute top-6 right-6 w-10 h-10 rounded-xl border flex items-center justify-center"
                  style={{
                    borderColor: 'var(--border-glass)',
                    backgroundColor: 'var(--bg-glass)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Minimize2 className="w-4 h-4" />
                </button>

                <motion.div
                  initial={{ scale: 0.96, y: 10 }}
                  animate={{ scale: 1, y: 0 }}
                  exit={{ scale: 0.96, y: 10 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  className="flex flex-col items-center gap-7 text-center max-w-md w-full"
                >
                  {linkedTask && (
                    <p
                      className="text-lg sm:text-xl font-display font-medium tracking-tight truncate max-w-full"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {linkedTask.title}
                    </p>
                  )}

                  {renderDial('zen')}

                  <div className="flex items-center gap-3.5">
                    <button
                      type="button"
                      onClick={pomodoro.reset}
                      aria-label="Reset timer"
                      className="w-12 h-12 rounded-xl border flex items-center justify-center"
                      style={{
                        borderColor: 'var(--border-glass)',
                        backgroundColor: 'var(--bg-glass)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <RotateCcw className="w-5 h-5" />
                    </button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={pomodoro.toggle}
                      className="h-12 px-9 rounded-xl inline-flex items-center gap-2 text-sm font-semibold"
                      style={{
                        backgroundColor: phaseColor,
                        color: phaseContrast,
                      }}
                    >
                      {pomodoro.running ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current" />
                      )}
                      {pomodoro.running ? 'Pause' : 'Start'}
                    </motion.button>
                    <button
                      type="button"
                      onClick={pomodoro.skip}
                      aria-label="Skip phase"
                      className="w-12 h-12 rounded-xl border flex items-center justify-center"
                      style={{
                        borderColor: 'var(--border-glass)',
                        backgroundColor: 'var(--bg-glass)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <SkipForward className="w-5 h-5" />
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
