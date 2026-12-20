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
import type { AmbientSound, PomodoroPhase, PomodoroPreset, PomodoroSettings, Task } from '../types';
import { AMBIENT_PRESETS } from '../lib/ambientAudio';
import {
  BUILT_IN_POMODORO_PRESETS,
  formatClock,
  PHASE_LABELS,
  type BreakReminder,
} from '../hooks/usePomodoro';
import { PriorityIndicator } from './PriorityBadge';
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
  applyPreset: (preset: Pick<PomodoroPreset, 'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes'>) => void;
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
  <div className="flex items-center justify-between gap-3 py-2">
    <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
      {label}
    </span>
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          onChange(Math.max(min, value - step));
          playSound('click');
        }}
        disabled={value <= min}
        aria-label={`Decrease ${label}`}
        className="w-8 h-8 rounded-full glass-btn flex items-center justify-center disabled:opacity-35"
        style={{ color: 'var(--text-primary)' }}
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <span className="w-12 text-center text-xs font-mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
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
        className="w-8 h-8 rounded-full glass-btn flex items-center justify-center disabled:opacity-35"
        style={{ color: 'var(--text-primary)' }}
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
        <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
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
        backgroundColor: checked ? 'var(--accent)' : 'var(--bg-glass)',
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
  const [showSettings, setShowSettings] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [showCustomPresetBuilder, setShowCustomPresetBuilder] = useState(false);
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

  const openCustomBuilder = () => {
    if (!showCustomPresetBuilder) {
      setCustomFocus(pomodoro.settings.focusMinutes);
      setCustomShortBreak(pomodoro.settings.shortBreakMinutes);
      setCustomLongBreak(pomodoro.settings.longBreakMinutes);
      setCustomLabel('');
    }
    setShowCustomPresetBuilder((v) => !v);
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
    setShowCustomPresetBuilder(false);
    setCustomLabel('');
  };

  const openTasks = useMemo(() => tasks.filter((t) => t.status !== 'done'), [tasks]);
  const linkedTask = useMemo(
    () => (pomodoro.linkedTaskId ? tasks.find((t) => t.id === pomodoro.linkedTaskId) ?? null : null),
    [tasks, pomodoro.linkedTaskId]
  );

  const progress = pomodoro.duration > 0 ? Math.min(1, Math.max(0, 1 - pomodoro.remaining / pomodoro.duration)) : 0;
  const radius = 122;
  const circumference = 2 * Math.PI * radius;
  const isBreak = pomodoro.phase !== 'focus';
  const sessionIndex = Math.min(pomodoro.settings.sessionsPerCycle, pomodoro.cycleCount + (isBreak ? 0 : 1));
  const notificationStatus =
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';

  const dialSvg = (size: 'normal' | 'zen') => {
    const dim = size === 'zen' ? 'w-[286px] h-[286px] sm:w-[330px] sm:h-[330px]' : 'w-[248px] h-[248px] sm:w-[276px] sm:h-[276px]';
    return (
      <div className={`relative ${dim} flex items-center justify-center select-none`}>
        {/* Subtle breathing halo while active */}
        {pomodoro.running && (
          <motion.div
            animate={{ scale: [0.96, 1.04, 0.96], opacity: [0.16, 0.3, 0.16] }}
            transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute inset-4 rounded-full pointer-events-none"
            style={{
              background: isBreak
                ? 'radial-gradient(circle, rgba(16,185,129,0.22) 0%, transparent 70%)'
                : 'radial-gradient(circle, var(--accent-soft) 0%, transparent 70%)',
            }}
          />
        )}

        <svg className="w-full h-full -rotate-90" viewBox="0 0 280 280" aria-hidden="true">
          {/* Precision hairline dial ticks */}
          {DIAL_TICKS.map((tick) => {
            const angle = (tick / 60) * Math.PI * 2;
            const isMajor = tick % 5 === 0;
            const rOuter = 136;
            const rInner = isMajor ? 129 : 132.5;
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
                strokeOpacity={isMajor ? 0.55 : 0.4}
                strokeWidth={isMajor ? 1.5 : 1}
                strokeLinecap="round"
              />
            );
          })}

          {/* Track ring */}
          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke="var(--border-glass)"
            strokeWidth="5"
          />

          {/* Progress arc */}
          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke={isBreak ? '#10b981' : 'var(--accent)'}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            style={{ transition: 'stroke-dashoffset 450ms linear, stroke 240ms ease' }}
          />
        </svg>

        {/* Center Readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          <span
            className="text-[10.5px] font-semibold uppercase tracking-[0.16em] mb-2"
            style={{ color: isBreak ? '#10b981' : 'var(--text-muted)' }}
          >
            {PHASE_LABELS[pomodoro.phase]}
          </span>
          <span
            className={`${size === 'zen' ? 'text-[60px] sm:text-[68px]' : 'text-[52px] sm:text-[58px]'} leading-none font-mono-num font-semibold tracking-[-0.04em]`}
            style={{ color: 'var(--text-primary)' }}
          >
            {formatClock(pomodoro.remaining)}
          </span>
          <span className="text-xs font-mono-num mt-2.5" style={{ color: 'var(--text-muted)' }}>
            {pomodoro.running
              ? isBreak
                ? 'Recharge'
                : `Round ${sessionIndex} of ${pomodoro.settings.sessionsPerCycle}`
              : pomodoro.remaining === pomodoro.duration
              ? `Ready · Round ${sessionIndex} of ${pomodoro.settings.sessionsPerCycle}`
              : 'Paused'}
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
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="liquid-glass-strong rounded-[24px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border"
            style={{
              borderColor:
                pomodoro.reminder.type === 'take_break'
                  ? 'rgba(16, 185, 129, 0.35)'
                  : 'var(--accent-ring)',
            }}
          >
            <div className="flex items-start gap-3 min-w-0">
              <span
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                style={{
                  backgroundColor:
                    pomodoro.reminder.type === 'take_break'
                      ? 'rgba(16, 185, 129, 0.14)'
                      : 'var(--accent-soft)',
                  color: pomodoro.reminder.type === 'take_break' ? '#10b981' : 'var(--text-primary)',
                }}
              >
                <Bell className="w-4 h-4" />
              </span>
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {pomodoro.reminder.title}
                </p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {pomodoro.reminder.message}
                </p>
                <p className="text-xs italic pt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {pomodoro.reminder.tip}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={pomodoro.dismissReminder}
                className="h-9 px-3.5 rounded-full glass-btn text-xs font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                Later
              </button>
              <button
                type="button"
                onClick={pomodoro.startFromReminder}
                className="h-9 px-4 rounded-full glass-btn-accent text-xs font-semibold whitespace-nowrap"
                style={{
                  backgroundColor: pomodoro.reminder.type === 'take_break' ? '#10b981' : 'var(--accent)',
                  color: pomodoro.reminder.type === 'take_break' ? '#04120b' : 'var(--accent-contrast)',
                }}
              >
                Start {pomodoro.reminder.nextMinutes}m {pomodoro.reminder.type === 'take_break' ? 'Break' : 'Focus'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Primary Hero Timer Chamber */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="liquid-glass specular-surface rounded-[30px] p-5 sm:p-8 flex flex-col items-center gap-6 relative"
      >
        {/* Top utility row: Mode Switcher + Settings/Zen */}
        <div className="w-full flex items-center justify-between gap-3">
          <SlidingPillGroup
            activeId={pomodoro.phase}
            className="inline-flex items-center p-1 rounded-full border mx-auto sm:mx-0"
            style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
            pillClassName="rounded-full transition-colors duration-200"
            pillStyle={{
              backgroundColor: pomodoro.phase === 'focus' ? 'var(--accent)' : '#10b981',
              boxShadow: '0 4px 12px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.28)',
            }}
          >
            {(
              [
                { id: 'focus', label: 'Focus' },
                { id: 'short_break', label: 'Short Break' },
                { id: 'long_break', label: 'Long Break' },
              ] as const
            ).map((item) => {
              const active = pomodoro.phase === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-pill-id={item.id}
                  onClick={() => pomodoro.selectPhase(item.id)}
                  className="relative z-10 px-3 sm:px-3.5 h-8 rounded-full text-xs font-semibold whitespace-nowrap transition-colors duration-200 active:scale-95"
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

          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowSettings((v) => !v);
                playSound('click');
              }}
              aria-label="Timer settings"
              className="w-9 h-9 rounded-full glass-btn flex items-center justify-center"
              style={{
                color: showSettings ? 'var(--text-primary)' : 'var(--text-secondary)',
                borderColor: showSettings ? 'var(--accent-ring)' : undefined,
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
              aria-label="Open Zen fullscreen timer"
              className="w-9 h-9 rounded-full glass-btn flex items-center justify-center"
              style={{ color: 'var(--text-primary)' }}
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dial */}
        {dialSvg('normal')}

        {/* Primary Controls */}
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={pomodoro.reset}
            aria-label="Reset timer"
            className="w-12 h-12 rounded-full glass-btn flex items-center justify-center"
            style={{ color: 'var(--text-primary)' }}
          >
            <RotateCcw className="w-[18px] h-[18px]" />
          </button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={pomodoro.toggle}
            className="h-12 px-8 rounded-full glass-btn-accent inline-flex items-center gap-2 text-sm font-semibold"
            style={{
              backgroundColor: isBreak ? '#10b981' : 'var(--accent)',
              color: isBreak ? '#04120b' : 'var(--accent-contrast)',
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
                {pomodoro.remaining < pomodoro.duration ? 'Resume' : isBreak ? 'Start Break' : 'Start Focus'}
              </>
            )}
          </motion.button>

          <button
            type="button"
            onClick={pomodoro.skip}
            aria-label={isBreak ? 'Skip to focus' : 'Skip to break'}
            title={isBreak ? 'Skip to focus' : 'Skip to break'}
            className="w-12 h-12 rounded-full glass-btn flex items-center justify-center"
            style={{ color: 'var(--text-primary)' }}
          >
            <SkipForward className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Cycle Dots & Quiet Today Metrics */}
        <div className="flex flex-col items-center gap-2.5 pt-1">
          <div className="flex items-center gap-2" aria-label={`Completed ${pomodoro.cycleCount} of ${pomodoro.settings.sessionsPerCycle} rounds in current cycle`}>
            {Array.from({ length: pomodoro.settings.sessionsPerCycle }).map((_, idx) => {
              const filled = idx < pomodoro.cycleCount;
              const current = idx === pomodoro.cycleCount && !isBreak;
              return (
                <span
                  key={idx}
                  className="h-2 rounded-full transition-all duration-300"
                  style={{
                    width: current ? 22 : 8,
                    backgroundColor: filled
                      ? 'var(--accent)'
                      : current
                      ? 'color-mix(in srgb, var(--accent) 42%, transparent)'
                      : 'var(--border-glass-strong)',
                  }}
                />
              );
            })}
          </div>
          <div className="flex items-center gap-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>
              <span className="font-mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                {pomodoro.todayStats.sessions}
              </span>{' '}
              {pomodoro.todayStats.sessions === 1 ? 'session' : 'sessions'} today
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <span className="font-mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                {pomodoro.todayStats.minutes}m
              </span>{' '}
              focused
            </span>
          </div>
        </div>

        {/* Duration Presets (e.g. 25/5, 50/10, 90/20 + Custom) */}
        <div className="w-full flex flex-col items-center gap-3 pt-1">
          <div className="flex flex-wrap items-center justify-center gap-2 max-w-full">
            <SlidingPillGroup
              activeId={activePresetId}
              aria-label="Focus and break duration presets"
              className="inline-flex flex-wrap items-center justify-center gap-0.5 p-1 rounded-[22px] sm:rounded-full border max-w-full"
              style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
              pillClassName="rounded-full transition-colors duration-200"
              pillStyle={{
                backgroundColor: isBreak ? '#10b981' : 'var(--accent)',
                boxShadow: '0 4px 12px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.28)',
              }}
            >
              {allPresets.map((preset) => {
                const active = activePresetId === preset.id;
                const ratio = `${preset.focusMinutes}/${preset.shortBreakMinutes}`;
                const showName = preset.label && preset.label !== ratio;
                return (
                  <div
                    key={preset.id}
                    data-pill-id={preset.id}
                    className="relative z-10 inline-flex items-center rounded-full shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => pomodoro.applyPreset(preset)}
                      title={`${preset.label}: ${preset.focusMinutes}m focus · ${preset.shortBreakMinutes}m short break · ${preset.longBreakMinutes}m long break`}
                      className={`h-9 ${
                        preset.isCustom ? 'pl-3.5 pr-7' : 'px-3 sm:px-3.5'
                      } rounded-full text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors duration-200 active:scale-95`}
                      style={{
                        color: active
                          ? isBreak
                            ? '#04120b'
                            : 'var(--accent-contrast)'
                          : 'var(--text-secondary)',
                      }}
                    >
                      <span className="font-mono-num">{ratio}</span>
                      {showName && (
                        <span
                          className="text-[11px] font-medium"
                          style={{ opacity: active ? 0.85 : 0.72 }}
                        >
                          {preset.label}
                        </span>
                      )}
                    </button>
                    {preset.isCustom && (
                      <button
                        type="button"
                        onClick={() => pomodoro.removeCustomPreset(preset.id)}
                        aria-label={`Delete ${preset.label} preset`}
                        className="absolute right-1.5 w-5 h-5 rounded-full flex items-center justify-center transition-opacity opacity-70 hover:opacity-100"
                        style={{
                          color: active
                            ? isBreak
                              ? '#04120b'
                              : 'var(--accent-contrast)'
                            : 'var(--text-muted)',
                        }}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </SlidingPillGroup>

            <button
              type="button"
              onClick={openCustomBuilder}
              aria-expanded={showCustomPresetBuilder}
              className="h-10 px-3.5 rounded-full glass-btn text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              style={{
                color: showCustomPresetBuilder ? 'var(--text-primary)' : 'var(--text-secondary)',
                borderColor: showCustomPresetBuilder ? 'var(--accent-ring)' : undefined,
              }}
            >
              <Plus className={`w-3.5 h-3.5 transition-transform duration-200 ${showCustomPresetBuilder ? 'rotate-45' : ''}`} />
              <span>Custom</span>
            </button>
          </div>

          <AnimatePresence initial={false}>
            {showCustomPresetBuilder && (
              <motion.form
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                onSubmit={handleSaveCustomPreset}
                className="w-full max-w-lg overflow-hidden"
              >
                <div
                  className="p-4 rounded-[22px] border space-y-3"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                      New focus / break preset
                    </span>
                    <span className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      {customFocus}/{customShortBreak} · {customLongBreak}m long
                    </span>
                  </div>

                  <input
                    type="text"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    maxLength={24}
                    placeholder={`Preset name (optional, defaults to ${customFocus}/${customShortBreak})`}
                    className="w-full h-10 px-3.5 rounded-xl border text-xs outline-none transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-glass)',
                      borderColor: 'var(--border-glass-strong)',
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

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCustomPresetBuilder(false)}
                      className="h-9 px-4 rounded-full glass-btn text-xs font-medium whitespace-nowrap"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="h-9 px-4 rounded-full glass-btn-accent text-xs font-semibold whitespace-nowrap"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-contrast)',
                      }}
                    >
                      Save & Apply
                    </button>
                  </div>
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </div>

        {/* Mobile settings / Zen buttons */}
        <div className="flex sm:hidden items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setShowSettings((v) => !v);
              playSound('click');
            }}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full glass-btn text-xs font-medium"
            style={{
              color: showSettings ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderColor: showSettings ? 'var(--accent-ring)' : undefined,
            }}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Customize
          </button>
          <button
            type="button"
            onClick={() => {
              setZenOpen(true);
              playSound('click');
            }}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full glass-btn text-xs font-medium"
            style={{ color: 'var(--text-primary)' }}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Zen
          </button>
        </div>

        {/* Collapsible Timer Settings */}
        <AnimatePresence initial={false}>
          {showSettings && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full overflow-hidden"
            >
              <div
                className="pt-5 mt-1 border-t grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1"
                style={{ borderColor: 'var(--border-glass)' }}
              >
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

                <div className="divide-y" style={{ borderColor: 'var(--border-glass)' }}>
                  <ToggleRow
                    label="Break reminders"
                    detail={
                      notificationStatus === 'denied'
                        ? 'In-app chime active (browser alerts blocked)'
                        : 'Chime, wellness tip, and notification alert'
                    }
                    checked={pomodoro.settings.breakReminders}
                    onChange={(v) => pomodoro.updateSettings({ breakReminders: v })}
                  />
                  <ToggleRow
                    label="Auto-start breaks"
                    detail="Begin break countdown when focus ends"
                    checked={pomodoro.settings.autoStartBreaks}
                    onChange={(v) => pomodoro.updateSettings({ autoStartBreaks: v })}
                  />
                  <ToggleRow
                    label="Auto-start next focus"
                    detail="Resume focusing right after a break"
                    checked={pomodoro.settings.autoStartFocus}
                    onChange={(v) => pomodoro.updateSettings({ autoStartFocus: v })}
                  />
                  <ToggleRow
                    label="Pause sound on breaks"
                    detail="Fade ambient audio during rest periods"
                    checked={pomodoro.settings.pauseAudioOnBreak}
                    onChange={(v) => pomodoro.updateSettings({ pauseAudioOnBreak: v })}
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Bottom 2-Column Row: Ambient Soundscapes + Active Task Anchor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Ambient Productivity Soundscapes */}
        <div className="liquid-glass specular-surface rounded-[26px] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {pomodoro.ambient === 'off' ? (
                <VolumeX className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
              ) : (
                <Volume2 className="w-4 h-4" style={{ color: 'var(--text-primary)' }} />
              )}
              <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Ambient Sound
              </span>
            </div>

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
                  className="w-24 accent-current cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                />
                <span className="text-[11px] font-mono-num w-8 text-right" style={{ color: 'var(--text-muted)' }}>
                  {Math.round(pomodoro.volume * 100)}%
                </span>
              </div>
            )}
          </div>

          <SlidingPillGroup
            activeId={pomodoro.ambient}
            className="grid grid-cols-4 sm:grid-cols-7 lg:grid-cols-4 gap-2"
            pillClassName="rounded-2xl"
            pillStyle={{
              backgroundColor: 'var(--accent)',
              boxShadow: '0 6px 16px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.3)',
            }}
          >
            {AMBIENT_PRESETS.map((preset) => {
              const active = pomodoro.ambient === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-pill-id={preset.id}
                  onClick={() => pomodoro.selectAmbient(preset.id)}
                  title={preset.detail}
                  className="relative z-10 h-11 px-2.5 rounded-2xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors duration-200 active:scale-95"
                  style={{
                    backgroundColor: active ? 'transparent' : 'var(--bg-input)',
                    borderColor: active ? 'transparent' : 'var(--border-glass)',
                    color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                  }}
                >
                  {active && preset.id !== 'off' && (
                    <span className="inline-flex items-end gap-[2px] h-2.5 shrink-0" aria-hidden="true">
                      <motion.span
                        animate={{ scaleY: [0.35, 1, 0.5, 0.85, 0.35] }}
                        transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-[2px] h-full rounded-full origin-bottom"
                        style={{ backgroundColor: 'currentColor' }}
                      />
                      <motion.span
                        animate={{ scaleY: [0.9, 0.4, 1, 0.55, 0.9] }}
                        transition={{ duration: 0.95, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-[2px] h-full rounded-full origin-bottom"
                        style={{ backgroundColor: 'currentColor' }}
                      />
                      <motion.span
                        animate={{ scaleY: [0.5, 0.9, 0.3, 0.75, 0.5] }}
                        transition={{ duration: 1.25, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-[2px] h-full rounded-full origin-bottom"
                        style={{ backgroundColor: 'currentColor' }}
                      />
                    </span>
                  )}
                  <span className="truncate">{preset.label}</span>
                </button>
              );
            })}
          </SlidingPillGroup>

          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {AMBIENT_PRESETS.find((p) => p.id === pomodoro.ambient)?.detail ?? 'Offline synthesized audio'}
            {isBreak && pomodoro.ambient !== 'off' && pomodoro.settings.pauseAudioOnBreak
              ? ' · Paused during break'
              : ''}
          </p>
        </div>

        {/* Linked Task Focus Anchor */}
        <div className="liquid-glass specular-surface rounded-[26px] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Working on
            </span>
            <button
              type="button"
              onClick={() => setShowPicker((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium hover:underline underline-offset-4"
              style={{ color: 'var(--text-muted)' }}
            >
              {linkedTask ? 'Change' : 'Select task'}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showPicker ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {linkedTask ? (
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => onToggleComplete(linkedTask.id)}
                  aria-label={linkedTask.status === 'done' ? 'Mark task incomplete' : 'Complete task'}
                  className="mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors"
                  style={{
                    backgroundColor: linkedTask.status === 'done' ? 'var(--accent)' : 'transparent',
                    borderColor: linkedTask.status === 'done' ? 'var(--accent)' : 'var(--border-glass-strong)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {linkedTask.status === 'done' && <Check className="w-3 h-3" strokeWidth={3} />}
                </button>
                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectTask(linkedTask.id)}
                    className={`text-left text-sm font-medium hover:underline underline-offset-4 ${
                      linkedTask.status === 'done' ? 'line-through opacity-55' : ''
                    }`}
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {linkedTask.title}
                  </button>
                  <div className="mt-1">
                    <PriorityIndicator priority={linkedTask.priority} />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => pomodoro.setLinkedTaskId(null)}
                  aria-label="Unlink task"
                  className="p-1 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {linkedTask.subtasks.length > 0 && (
                <div className="pt-2 border-t space-y-1 max-h-36 overflow-y-auto" style={{ borderColor: 'var(--border-glass)' }}>
                  {linkedTask.subtasks.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => onToggleSubtask(linkedTask.id, sub.id)}
                      className="w-full flex items-center gap-2.5 py-1.5 px-2 rounded-xl text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <span
                        className="w-4 h-4 rounded-md border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: sub.completed ? 'var(--accent)' : 'transparent',
                          borderColor: sub.completed ? 'var(--accent)' : 'var(--border-glass-strong)',
                          color: 'var(--accent-contrast)',
                        }}
                      >
                        {sub.completed && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                      </span>
                      <span
                        className={`text-xs truncate ${sub.completed ? 'line-through opacity-55' : ''}`}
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
              Link a task to keep it anchored beside your timer, or run a free-form deep focus session.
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
                  className="pt-2.5 border-t space-y-1 max-h-44 overflow-y-auto"
                  style={{ borderColor: 'var(--border-glass)' }}
                >
                  {openTasks.length === 0 ? (
                    <p className="text-xs py-2" style={{ color: 'var(--text-muted)' }}>
                      No open tasks available.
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
                            playSound('click');
                            triggerHaptic('select');
                          }}
                          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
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
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Portaled Zen Fullscreen Timer */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {zenOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
                className="fixed inset-0 z-[70] flex flex-col items-center justify-center p-6 backdrop-blur-3xl"
                style={{ backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 94%, transparent)' }}
              >
                <button
                  type="button"
                  onClick={() => setZenOpen(false)}
                  aria-label="Exit Zen mode"
                  className="absolute top-6 right-6 w-11 h-11 rounded-full glass-btn flex items-center justify-center"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <Minimize2 className="w-4 h-4" />
                </button>

                <motion.div
                  initial={{ scale: 0.96, y: 12 }}
                  animate={{ scale: 1, y: 0 }}
                  exit={{ scale: 0.96, y: 12 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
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

                  {dialSvg('zen')}

                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={pomodoro.reset}
                      aria-label="Reset timer"
                      className="w-12 h-12 rounded-full glass-btn flex items-center justify-center"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <RotateCcw className="w-5 h-5" />
                    </button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={pomodoro.toggle}
                      className="h-13 px-9 rounded-full glass-btn-accent inline-flex items-center gap-2 text-sm font-semibold"
                      style={{
                        backgroundColor: isBreak ? '#10b981' : 'var(--accent)',
                        color: isBreak ? '#04120b' : 'var(--accent-contrast)',
                      }}
                    >
                      {pomodoro.running ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                      {pomodoro.running ? 'Pause' : 'Start'}
                    </motion.button>
                    <button
                      type="button"
                      onClick={pomodoro.skip}
                      aria-label="Skip phase"
                      className="w-12 h-12 rounded-full glass-btn flex items-center justify-center"
                      style={{ color: 'var(--text-primary)' }}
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
