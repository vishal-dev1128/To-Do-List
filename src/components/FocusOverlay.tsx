import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import type { AmbientSound, Task } from '../types';
import { PriorityIndicator } from './PriorityBadge';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import {
  AMBIENT_PRESETS,
  playAmbientSound,
  setAmbientVolume,
  stopAmbientSound,
} from '../lib/ambientAudio';
import { SlidingPillGroup } from './SlidingPillGroup';

interface FocusOverlayProps {
  task: Task | null;
  onClose: () => void;
  onToggleComplete: (taskId: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
}

const PRESETS = [
  { label: '15m', seconds: 15 * 60 },
  { label: '25m', seconds: 25 * 60 },
  { label: '45m', seconds: 45 * 60 },
  { label: '5m Break', seconds: 5 * 60 },
];

export const FocusOverlay: React.FC<FocusOverlayProps> = ({
  task,
  onClose,
  onToggleComplete,
  onToggleSubtask,
}) => {
  const [duration, setDuration] = useState(25 * 60);
  const [remaining, setRemaining] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [ambient, setAmbient] = useState<AmbientSound>('off');
  const [volume, setVolume] = useState(0.35);

  useEffect(() => {
    if (!task) {
      setRunning(false);
      stopAmbientSound();
      setAmbient('off');
      return;
    }
    setDuration(25 * 60);
    setRemaining(25 * 60);
    setRunning(false);
  }, [task?.id]);

  useEffect(() => {
    return () => {
      stopAmbientSound();
    };
  }, []);

  const handleSelectAmbient = (sound: AmbientSound) => {
    setAmbient(sound);
    playAmbientSound(sound, volume);
    playSound('click');
    triggerHaptic('select');
  };

  const handleVolumeChange = (next: number) => {
    setVolume(next);
    setAmbientVolume(next);
  };

  useEffect(() => {
    if (!running || !task) return;
    const id = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setRunning(false);
          playSound('focusDone');
          triggerHaptic('complete');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, task]);

  const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
  const secs = String(remaining % 60).padStart(2, '0');
  const progress = duration > 0 ? 1 - remaining / duration : 0;
  const r = 104;
  const circumference = 2 * Math.PI * r;

  return (
    <AnimatePresence>
      {task && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 backdrop-blur-2xl"
          style={{ backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 82%, transparent)' }}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit focus mode"
            className="absolute top-6 right-6 w-10 h-10 rounded-full glass-btn flex items-center justify-center"
            style={{ color: 'var(--text-primary)' }}
          >
            <X className="w-5 h-5" />
          </button>

          <motion.div
            initial={{ y: 18, scale: 0.96 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 18, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            className="w-full max-w-md flex flex-col items-center text-center space-y-6"
          >
            <PriorityIndicator priority={task.priority} />
            <h2
              className="text-2xl sm:text-3xl font-display font-semibold tracking-tight leading-snug"
              style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
            >
              {task.title}
            </h2>

            {/* Circular Timer Ring */}
            <div className="relative w-60 h-60 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 240 240">
                <circle
                  cx="120"
                  cy="120"
                  r={r}
                  fill="none"
                  stroke="var(--border-glass)"
                  strokeWidth="8"
                />
                <circle
                  cx="120"
                  cy="120"
                  r={r}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={circumference * (1 - progress)}
                  style={{ transition: 'stroke-dashoffset 600ms linear' }}
                />
              </svg>
              <div className="absolute flex flex-col items-center">
                <span
                  className="text-5xl font-mono-num font-semibold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {mins}:{secs}
                </span>
                <span className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
                  {running ? 'Deep focus' : remaining === 0 ? 'Session complete' : 'Paused'}
                </span>
              </div>
            </div>

            {/* Duration Presets */}
            <SlidingPillGroup
              activeId={duration}
              className="inline-flex items-center gap-1 p-1 rounded-full border"
              style={{ backgroundColor: 'var(--bg-glass)', borderColor: 'var(--border-glass)' }}
              pillClassName="rounded-full"
              pillStyle={{
                backgroundColor: 'var(--accent)',
                boxShadow: '0 4px 12px rgba(0,0,0,0.22)',
              }}
            >
              {PRESETS.map((p) => {
                const active = duration === p.seconds;
                return (
                  <button
                    key={p.label}
                    type="button"
                    data-pill-id={p.seconds}
                    onClick={() => {
                      setRunning(false);
                      setDuration(p.seconds);
                      setRemaining(p.seconds);
                      playSound('click');
                      triggerHaptic('select');
                    }}
                    className="relative z-10 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors duration-200 active:scale-95"
                    style={{
                      color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </SlidingPillGroup>

            {/* Controls */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setRemaining(duration);
                  playSound('click');
                }}
                aria-label="Reset timer"
                className="w-12 h-12 rounded-full glass-btn flex items-center justify-center"
                style={{ color: 'var(--text-primary)' }}
              >
                <RotateCcw className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning((v) => !v);
                  playSound('click');
                  triggerHaptic('select');
                }}
                className="h-12 px-8 rounded-full glass-btn-accent flex items-center gap-2 font-semibold text-sm"
              >
                {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {running ? 'Pause' : 'Start Focus'}
              </button>
              <button
                type="button"
                onClick={() => {
                  stopAmbientSound();
                  setAmbient('off');
                  onToggleComplete(task.id);
                  onClose();
                }}
                aria-label="Complete task"
                className="w-12 h-12 rounded-full glass-btn flex items-center justify-center text-emerald-400"
              >
                <Check className="w-5 h-5" strokeWidth={2.5} />
              </button>
            </div>

            {/* Ambient Focus Soundscapes (Offline Web Audio) */}
            <div className="w-full liquid-glass rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  {ambient === 'off' ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  Ambient Sound
                </span>
                {ambient !== 'off' && (
                  <input
                    type="range"
                    aria-label="Ambient sound volume"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(e) => handleVolumeChange(Number(e.target.value))}
                    className="w-24 accent-current cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  />
                )}
              </div>
              <SlidingPillGroup
                activeId={ambient}
                className="grid grid-cols-4 sm:grid-cols-7 gap-1"
                pillClassName="rounded-lg"
                pillStyle={{
                  backgroundColor: 'var(--accent)',
                  boxShadow: '0 3px 10px rgba(0,0,0,0.22)',
                }}
              >
                {AMBIENT_PRESETS.map((preset) => {
                  const active = ambient === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-pill-id={preset.id}
                      onClick={() => handleSelectAmbient(preset.id)}
                      title={preset.detail}
                      className="relative z-10 py-1.5 rounded-lg text-[11px] font-semibold transition-colors duration-200 active:scale-95"
                      style={{
                        color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                      }}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </SlidingPillGroup>
            </div>

            {/* Subtasks checklist */}
            {task.subtasks.length > 0 && (
              <div className="w-full liquid-glass rounded-2xl p-3 text-left space-y-1 max-h-40 overflow-y-auto">
                {task.subtasks.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => onToggleSubtask(task.id, sub.id)}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors text-left"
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
                      className={`text-sm truncate ${sub.completed ? 'line-through opacity-55' : ''}`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {sub.title}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
