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
import type { AmbientSound, PomodoroPhase, PomodoroSettings, Task } from '../types';
import { AMBIENT_PRESETS } from '../lib/ambientAudio';
import { formatClock, PHASE_LABELS, type BreakReminder } from '../hooks/usePomodoro';
import { PriorityIndicator } from './PriorityBadge';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface PomodoroController {
  settings: PomodoroSettings;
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
  setLinkedTaskId: (taskId: string | null) => void;
  dismissReminder: () => void;
  startFromReminder: () => void;
}

interface PomodoroViewProps {
  pomodoro: PomodoroController;
  tasks: Task[];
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
        className="w-7 h-7 rounded-full border flex items-center justify-center disabled:opacity-35 hover:bg-black/[0.05] dark:hover:bg-white/10 transition-colors"
        style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-primary)' }}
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
        className="w-7 h-7 rounded-full border flex items-center justify-center disabled:opacity-35 hover:bg-black/[0.05] dark:hover:bg-white/10 transition-colors"
        style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-primary)' }}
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
  onToggleComplete,
  onToggleSubtask,
  onSelectTask,
}) => {
  const [showSettings, setShowSettings] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [zenOpen, setZenOpen] = useState(false);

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
                className="h-9 px-3.5 rounded-full text-xs font-medium border hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
              >
                Later
              </button>
              <button
                type="button"
                onClick={pomodoro.startFromReminder}
                className="h-9 px-4 rounded-full text-xs font-semibold transition-transform active:scale-95 whitespace-nowrap"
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
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="liquid-glass rounded-[30px] p-5 sm:p-8 flex flex-col items-center gap-6 relative"
      >
        {/* Top utility row: Mode Switcher + Settings/Zen */}
        <div className="w-full flex items-center justify-between gap-3">
          <div
            className="inline-flex items-center p-1 rounded-full border mx-auto sm:mx-0"
            style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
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
                  onClick={() => pomodoro.selectPhase(item.id)}
                  className="relative px-3 sm:px-3.5 h-8 rounded-full text-xs font-medium whitespace-nowrap transition-colors"
                  style={{
                    color: active
                      ? item.id === 'focus'
                        ? 'var(--accent-contrast)'
                        : '#04120b'
                      : 'var(--text-secondary)',
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="pomo-mode-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                      className="absolute inset-0 rounded-full"
                      style={{
                        backgroundColor: item.id === 'focus' ? 'var(--accent)' : '#10b981',
                      }}
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowSettings((v) => !v);
                playSound('click');
              }}
              aria-label="Timer settings"
              className="w-9 h-9 rounded-full border flex items-center justify-center transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
              style={{
                backgroundColor: showSettings ? 'var(--accent-soft)' : 'transparent',
                borderColor: showSettings ? 'var(--accent-ring)' : 'var(--border-glass)',
                color: showSettings ? 'var(--text-primary)' : 'var(--text-secondary)',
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
              className="w-9 h-9 rounded-full border flex items-center justify-center transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
              style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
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
            className="w-12 h-12 rounded-full border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:scale-95 transition-all"
            style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-secondary)' }}
          >
            <RotateCcw className="w-[18px] h-[18px]" />
          </button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={pomodoro.toggle}
            className="h-12 px-8 rounded-full inline-flex items-center gap-2 text-sm font-semibold shadow-lg transition-opacity hover:opacity-92"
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
            className="w-12 h-12 rounded-full border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:scale-95 transition-all"
            style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-secondary)' }}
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

        {/* Mobile settings / Zen buttons */}
        <div className="flex sm:hidden items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setShowSettings((v) => !v);
              playSound('click');
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-medium border"
            style={{
              backgroundColor: showSettings ? 'var(--accent-soft)' : 'transparent',
              borderColor: 'var(--border-glass)',
              color: 'var(--text-secondary)',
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
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-medium border"
            style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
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
                    max={90}
                    step={5}
                    onChange={(v) => pomodoro.updateSettings({ focusMinutes: v })}
                  />
                  <Stepper
                    label="Short break"
                    value={pomodoro.settings.shortBreakMinutes}
                    unit="m"
                    min={1}
                    max={30}
                    onChange={(v) => pomodoro.updateSettings({ shortBreakMinutes: v })}
                  />
                  <Stepper
                    label="Long break"
                    value={pomodoro.settings.longBreakMinutes}
                    unit="m"
                    min={5}
                    max={45}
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
        <div className="liquid-glass rounded-[26px] p-5 space-y-4">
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

          <div className="grid grid-cols-4 sm:grid-cols-7 lg:grid-cols-4 gap-2">
            {AMBIENT_PRESETS.map((preset) => {
              const active = pomodoro.ambient === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => pomodoro.selectAmbient(preset.id)}
                  title={preset.detail}
                  className="relative h-11 px-2.5 rounded-2xl text-xs font-medium border flex items-center justify-center gap-1.5 transition-all active:scale-95"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--bg-input)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-glass)',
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
          </div>

          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {AMBIENT_PRESETS.find((p) => p.id === pomodoro.ambient)?.detail ?? 'Offline synthesized audio'}
            {isBreak && pomodoro.ambient !== 'off' && pomodoro.settings.pauseAudioOnBreak
              ? ' · Paused during break'
              : ''}
          </p>
        </div>

        {/* Linked Task Focus Anchor */}
        <div className="liquid-glass rounded-[26px] p-5 space-y-3.5">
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
                  className="absolute top-6 right-6 w-11 h-11 rounded-full border flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                  style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-primary)' }}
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
                      className="w-12 h-12 rounded-full border flex items-center justify-center"
                      style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-secondary)' }}
                    >
                      <RotateCcw className="w-5 h-5" />
                    </button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={pomodoro.toggle}
                      className="h-13 px-9 rounded-full inline-flex items-center gap-2 text-sm font-semibold"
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
                      className="w-12 h-12 rounded-full border flex items-center justify-center"
                      style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-secondary)' }}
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
