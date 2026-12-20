import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell,
  Calendar,
  CalendarClock,
  Check,
  Clock,
  Eye,
  Hash,
  Pencil,
  Pin,
  Play,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import type { Category, Priority, RecurrenceRule, Task, TaskStatus, TimeBlock } from '../types';
import {
  formatDurationLabel,
  formatMinuteLabel,
  formatMinuteShort,
  timeInputToMinute,
} from '../hooks/useDailyPlan';
import { PRIORITY_META, STATUS_META } from '../lib/themes';
import {
  generateId,
  normalizeTag,
  RECURRENCE_LABELS,
  todayISO,
  toLocalDateTimeInput,
  tomorrowISO,
} from '../lib/quickParse';
import { requestReminderPermission } from '../hooks/useReminders';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import { MarkdownPreview } from './MarkdownPreview';
import { TaskAttachmentsPanel } from './TaskAttachmentsPanel';
import { SlidingPillGroup } from './SlidingPillGroup';

interface TaskInspectorProps {
  task: Task | null;
  categories: Category[];
  suggestedTags: string[];
  remindersEnabled: boolean;
  isTopThree?: boolean;
  todayBlock?: TimeBlock | null;
  onEnableReminders: () => void;
  onClose: () => void;
  onUpdate: (taskId: string, patch: Partial<Omit<Task, 'id' | 'createdAt'>>) => void;
  onDelete: (taskId: string) => void;
  onFocus: (taskId: string) => void;
  onToggleTopThree?: (taskId: string) => void;
  onUpsertTimeBlock?: (input: {
    taskId: string;
    date: string;
    startMinute: number;
    durationMinutes?: number;
  }) => void;
  onRemoveTimeBlock?: (blockId: string) => void;
  findNextOpenMinute?: (date?: string, preferredStart?: number, durationMinutes?: number) => number;
  onAttachmentOverlayChange?: (closeFn: (() => void) | null) => void;
}

const RECURRENCE_OPTIONS: RecurrenceRule[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];

export const TaskInspector: React.FC<TaskInspectorProps> = ({
  task,
  categories,
  suggestedTags,
  remindersEnabled,
  isTopThree = false,
  todayBlock = null,
  onEnableReminders,
  onClose,
  onUpdate,
  onDelete,
  onFocus,
  onToggleTopThree,
  onUpsertTimeBlock,
  onRemoveTimeBlock,
  findNextOpenMinute,
  onAttachmentOverlayChange,
}) => {
  const [titleDraft, setTitleDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [newSubtask, setNewSubtask] = useState('');
  const [newTag, setNewTag] = useState('');
  const [notesMode, setNotesMode] = useState<'write' | 'preview'>('write');

  useEffect(() => {
    if (task) {
      setTitleDraft(task.title);
      setNotesDraft(task.notes);
      setNotesMode(task.notes.trim() ? 'preview' : 'write');
    }
  }, [task?.id]);

  useEffect(() => {
    if (task && document.activeElement?.getAttribute('data-inspector-field') !== 'title') {
      setTitleDraft(task.title);
    }
    if (task && document.activeElement?.getAttribute('data-inspector-field') !== 'notes') {
      setNotesDraft(task.notes);
    }
  }, [task?.title, task?.notes]);

  const commitTitle = () => {
    if (!task) return;
    const clean = titleDraft.trim();
    if (clean && clean !== task.title) {
      onUpdate(task.id, { title: clean });
    } else {
      setTitleDraft(task.title);
    }
  };

  const commitNotes = () => {
    if (!task) return;
    if (notesDraft !== task.notes) {
      onUpdate(task.id, { notes: notesDraft });
    }
  };

  const toggleMarkdownCheckbox = (lineIndex: number) => {
    if (!task) return;
    const lines = notesDraft.split('\n');
    const line = lines[lineIndex];
    if (line === undefined) return;
    const updated = line.replace(/^(\s*[-*]\s+)\[([ xX])\]/, (_, prefix, mark) =>
      `${prefix}[${mark.toLowerCase() === 'x' ? ' ' : 'x'}]`
    );
    if (updated === line) return;
    lines[lineIndex] = updated;
    const nextNotes = lines.join('\n');
    setNotesDraft(nextNotes);
    onUpdate(task.id, { notes: nextNotes });
    playSound('subtask');
    triggerHaptic('tap');
  };

  const addSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!task) return;
    const clean = newSubtask.trim();
    if (!clean || task.subtasks.length >= 50) return;
    onUpdate(task.id, {
      subtasks: [...task.subtasks, { id: generateId('sub'), title: clean.slice(0, 200), completed: false }],
    });
    setNewSubtask('');
    playSound('subtask');
    triggerHaptic('tap');
  };

  const toggleSubtask = (subId: string) => {
    if (!task) return;
    const next = task.subtasks.map((s) =>
      s.id === subId ? { ...s, completed: !s.completed } : s
    );
    onUpdate(task.id, { subtasks: next });
    playSound('subtask');
    triggerHaptic('tap');
  };

  const removeSubtask = (subId: string) => {
    if (!task) return;
    onUpdate(task.id, { subtasks: task.subtasks.filter((s) => s.id !== subId) });
    playSound('delete');
    triggerHaptic('tap');
  };

  const handleAddTag = (raw: string) => {
    if (!task) return;
    const clean = normalizeTag(raw);
    if (!clean || task.tags.includes(clean) || task.tags.length >= 8) return;
    onUpdate(task.id, { tags: [...task.tags, clean] });
    setNewTag('');
    playSound('click');
    triggerHaptic('tap');
  };

  const handleRemoveTag = (tag: string) => {
    if (!task) return;
    onUpdate(task.id, { tags: task.tags.filter((t) => t !== tag) });
    playSound('click');
    triggerHaptic('tap');
  };

  const setReminderValue = async (val: string) => {
    if (!task) return;
    onUpdate(task.id, { reminderAt: val });
    playSound('click');
    triggerHaptic('select');
    if (val && !remindersEnabled) {
      await requestReminderPermission();
      onEnableReminders();
    }
  };

  const doneCount = task ? task.subtasks.filter((s) => s.completed).length : 0;
  const totalCount = task ? task.subtasks.length : 0;
  const unusedSuggested = task
    ? suggestedTags.filter((t) => !task.tags.includes(t)).slice(0, 6)
    : [];

  return (
    <AnimatePresence>
      {task && (
        <>
          <motion.div
            key="inspector-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] xl:hidden"
          />

          <motion.aside
            key="inspector-panel"
            initial={{ opacity: 0, y: 36 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 36 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="liquid-glass-strong fixed z-50 bottom-0 left-0 right-0 max-h-[88vh] rounded-t-3xl xl:static xl:w-[360px] xl:max-h-[calc(100vh-88px)] xl:rounded-3xl flex flex-col overflow-hidden shrink-0"
            aria-label="Task details"
          >
            <div className="xl:hidden pt-2.5 pb-1 flex justify-center">
              <span
                className="w-10 h-1 rounded-full opacity-40"
                style={{ backgroundColor: 'var(--text-muted)' }}
              />
            </div>

            <div
              className="flex items-center justify-between px-4 sm:px-5 py-3 sm:py-3.5 border-b"
              style={{ borderColor: 'var(--border-glass)' }}
            >
              <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Task Details
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onFocus(task.id)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full glass-btn-accent text-xs font-semibold whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Focus
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDelete(task.id);
                    onClose();
                  }}
                  aria-label="Delete task"
                  className="flex items-center justify-center w-8 h-8 rounded-full glass-btn hover:text-red-400"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close details"
                  className="flex items-center justify-center w-8 h-8 rounded-full glass-btn"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 sm:space-y-5">
              {/* Editable Title */}
              <textarea
                data-inspector-field="title"
                rows={2}
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                maxLength={200}
                className="w-full bg-transparent text-lg font-display font-semibold resize-none focus:outline-none leading-snug"
                style={{ color: 'var(--text-primary)' }}
              />

              {/* Status */}
              <div>
                <label className="block text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                  Status
                </label>
                <SlidingPillGroup
                  activeId={task.status}
                  className="grid grid-cols-3 gap-1 p-1 rounded-full border"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
                  pillClassName="rounded-full"
                  pillStyle={{
                    backgroundColor: 'var(--accent)',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.28)',
                  }}
                >
                  {(['todo', 'in_progress', 'done'] as TaskStatus[]).map((st) => {
                    const active = task.status === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        data-pill-id={st}
                        onClick={() => {
                          onUpdate(task.id, { status: st });
                          playSound(st === 'done' ? 'complete' : 'click');
                          triggerHaptic(st === 'done' ? 'complete' : 'select');
                        }}
                        className="relative z-10 py-1.5 px-2 rounded-full text-xs font-semibold transition-colors duration-200 whitespace-nowrap active:scale-95"
                        style={{
                          color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                        }}
                      >
                        {STATUS_META[st].short}
                      </button>
                    );
                  })}
                </SlidingPillGroup>
              </div>

              {/* Priority */}
              <div>
                <label className="block text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                  Priority
                </label>
                <SlidingPillGroup
                  activeId={task.priority}
                  className="grid grid-cols-4 gap-1 p-1 rounded-full border"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
                  pillClassName="rounded-full transition-colors duration-200"
                  pillStyle={{
                    backgroundColor: PRIORITY_META[task.priority].bg,
                    boxShadow: `inset 0 0 0 1px ${PRIORITY_META[task.priority].color}`,
                  }}
                >
                  {(['urgent', 'high', 'medium', 'low'] as Priority[]).map((p) => {
                    const active = task.priority === p;
                    const meta = PRIORITY_META[p];
                    return (
                      <button
                        key={p}
                        type="button"
                        data-pill-id={p}
                        onClick={() => {
                          onUpdate(task.id, { priority: p });
                          playSound('click');
                          triggerHaptic('select');
                        }}
                        className="relative z-10 py-1.5 px-1.5 rounded-full text-xs font-semibold transition-colors duration-200 whitespace-nowrap active:scale-95"
                        style={{
                          color: active ? meta.color : 'var(--text-secondary)',
                        }}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </SlidingPillGroup>
              </div>

              {/* Today's Plan: Top 3 & Time Block */}
              {(onToggleTopThree || onUpsertTimeBlock) && (
                <div
                  className="rounded-2xl border p-3.5 space-y-3"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                      <CalendarClock className="w-3.5 h-3.5" />
                      Today&apos;s Plan
                    </span>
                    {onToggleTopThree && (
                      <button
                        type="button"
                        onClick={() => onToggleTopThree(task.id)}
                        className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold whitespace-nowrap ${
                          isTopThree ? 'glass-btn-accent' : 'glass-btn'
                        }`}
                        style={isTopThree ? undefined : { color: 'var(--text-primary)' }}
                      >
                        <Pin className="w-3 h-3" />
                        {isTopThree ? 'Pinned Top 3' : 'Pin Top 3'}
                      </button>
                    )}
                  </div>

                  {onUpsertTimeBlock && (
                    todayBlock ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono-num" style={{ color: 'var(--text-primary)' }}>
                            <Clock className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                            {formatMinuteLabel(todayBlock.startMinute)} –{' '}
                            {formatMinuteLabel(todayBlock.startMinute + todayBlock.durationMinutes)}
                          </span>
                          {onRemoveTimeBlock && (
                            <button
                              type="button"
                              onClick={() => {
                                onRemoveTimeBlock(todayBlock.id);
                                playSound('click');
                                triggerHaptic('tap');
                              }}
                              className="h-6 px-2.5 rounded-full glass-btn text-[11px] font-medium"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="time"
                            step={900}
                            value={formatMinuteShort(todayBlock.startMinute)}
                            onChange={(e) => {
                              const mins = timeInputToMinute(e.target.value);
                              if (mins !== null) {
                                onUpsertTimeBlock({
                                  taskId: task.id,
                                  date: todayISO(),
                                  startMinute: mins,
                                  durationMinutes: todayBlock.durationMinutes,
                                });
                              }
                            }}
                            aria-label="Time block start"
                            className="rounded-lg px-2 py-1 text-xs font-mono-num border focus-visible:outline-2"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-glass)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          {[30, 45, 60, 90, 120].map((mins) => {
                            const active = todayBlock.durationMinutes === mins;
                            return (
                              <button
                                key={mins}
                                type="button"
                                onClick={() => {
                                  onUpsertTimeBlock({
                                    taskId: task.id,
                                    date: todayISO(),
                                    startMinute: todayBlock.startMinute,
                                    durationMinutes: mins,
                                  });
                                  playSound('click');
                                }}
                                className={`h-7 px-2 rounded-full text-[11px] font-mono-num font-semibold ${
                                  active ? 'glass-btn-accent' : 'glass-btn'
                                }`}
                                style={active ? undefined : { color: 'var(--text-secondary)' }}
                              >
                                {formatDurationLabel(mins)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const today = todayISO();
                            const startMinute = findNextOpenMinute
                              ? findNextOpenMinute(today, undefined, 60)
                              : 540;
                            onUpsertTimeBlock({
                              taskId: task.id,
                              date: today,
                              startMinute,
                              durationMinutes: 60,
                            });
                            playSound('add');
                            triggerHaptic('select');
                          }}
                          className="h-7 px-3 rounded-full glass-btn text-xs font-medium"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          Block Next Open (1h)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpsertTimeBlock({
                              taskId: task.id,
                              date: todayISO(),
                              startMinute: 540,
                              durationMinutes: 60,
                            });
                            playSound('add');
                            triggerHaptic('select');
                          }}
                          className="h-7 px-2.5 rounded-full glass-btn text-[11px] font-mono-num"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          9 AM
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpsertTimeBlock({
                              taskId: task.id,
                              date: todayISO(),
                              startMinute: 840,
                              durationMinutes: 60,
                            });
                            playSound('add');
                            triggerHaptic('select');
                          }}
                          className="h-7 px-2.5 rounded-full glass-btn text-[11px] font-mono-num"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          2 PM
                        </button>
                      </div>
                    )
                  )}
                </div>
              )}

              {/* Category */}
              <div>
                <label className="block text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                  Category
                </label>
                <select
                  value={task.categoryId}
                  onChange={(e) => {
                    onUpdate(task.id, { categoryId: e.target.value });
                    playSound('click');
                    triggerHaptic('select');
                  }}
                  className="w-full rounded-xl px-3 py-2.5 text-sm border focus-visible:outline-2"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id} style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Due Date & Recurrence */}
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label className="block text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                    Due Date
                  </label>
                  <div className="flex items-center gap-1.5 mb-2">
                    <button
                      type="button"
                      onClick={() => onUpdate(task.id, { dueDate: todayISO() })}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium ${
                        task.dueDate === todayISO() ? 'glass-btn-accent' : 'glass-btn'
                      }`}
                      style={task.dueDate === todayISO() ? undefined : { color: 'var(--text-primary)' }}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdate(task.id, { dueDate: tomorrowISO() })}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium ${
                        task.dueDate === tomorrowISO() ? 'glass-btn-accent' : 'glass-btn'
                      }`}
                      style={task.dueDate === tomorrowISO() ? undefined : { color: 'var(--text-primary)' }}
                    >
                      Tomorrow
                    </button>
                    {task.dueDate && (
                      <button
                        type="button"
                        onClick={() => onUpdate(task.id, { dueDate: '' })}
                        className="px-3 py-1.5 rounded-full glass-btn text-xs font-medium"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Calendar
                      className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                      type="date"
                      value={task.dueDate}
                      onChange={(e) => onUpdate(task.id, { dueDate: e.target.value })}
                      className="w-full rounded-xl pl-9 pr-3 py-2 text-sm font-mono-num border focus-visible:outline-2"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                </div>

                {/* Recurrence */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                    <Repeat className="w-3.5 h-3.5" />
                    Repeat
                  </label>
                  <select
                    value={task.recurrence || 'none'}
                    onChange={(e) => {
                      onUpdate(task.id, { recurrence: e.target.value as RecurrenceRule });
                      playSound('click');
                      triggerHaptic('select');
                    }}
                    className="w-full rounded-xl px-3 py-2 text-sm border focus-visible:outline-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {RECURRENCE_OPTIONS.map((rule) => (
                      <option key={rule} value={rule} style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
                        {RECURRENCE_LABELS[rule]}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Browser Reminder */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                    <Bell className="w-3.5 h-3.5" />
                    Reminder
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5 mb-2">
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(Date.now() + 3600_000);
                        void setReminderValue(toLocalDateTimeInput(d));
                      }}
                      className="px-3 py-1.5 rounded-full glass-btn text-xs font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      In 1h
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        d.setHours(9, 0, 0, 0);
                        void setReminderValue(toLocalDateTimeInput(d));
                      }}
                      className="px-3 py-1.5 rounded-full glass-btn text-xs font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      Tomorrow 9 AM
                    </button>
                    {task.reminderAt && (
                      <button
                        type="button"
                        onClick={() => void setReminderValue('')}
                        className="px-3 py-1.5 rounded-full glass-btn text-xs font-medium"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    type="datetime-local"
                    value={task.reminderAt || ''}
                    onChange={(e) => void setReminderValue(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-sm font-mono-num border focus-visible:outline-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              {/* Tags */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <Hash className="w-3.5 h-3.5" />
                    Tags
                  </label>
                  <span className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    {task.tags.length}/8
                  </span>
                </div>

                {task.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-2.5">
                    {task.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 text-xs font-medium"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span>#{tag}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          aria-label={`Remove tag ${tag}`}
                          className="opacity-55 hover:opacity-100"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAddTag(newTag);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === ',') {
                        e.preventDefault();
                        handleAddTag(newTag);
                      }
                    }}
                    placeholder="Add tag…"
                    maxLength={24}
                    disabled={task.tags.length >= 8}
                    className="flex-1 rounded-xl px-3 py-2 text-sm border focus-visible:outline-2 disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={task.tags.length >= 8 || !newTag.trim()}
                    aria-label="Add tag"
                    className="flex items-center justify-center w-9 h-9 rounded-full glass-btn-accent shrink-0 disabled:opacity-40"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </form>

                {unusedSuggested.length > 0 && task.tags.length < 8 && (
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {unusedSuggested.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleAddTag(tag)}
                        className="hover:underline"
                      >
                        +{tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Subtasks */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Subtasks
                  </label>
                  {totalCount > 0 && (
                    <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      {doneCount}/{totalCount}
                    </span>
                  )}
                </div>

                {totalCount > 0 && (
                  <div
                    className="h-1.5 w-full rounded-full overflow-hidden mb-3"
                    style={{ backgroundColor: 'var(--border-glass)' }}
                  >
                    <div
                      className="h-full rounded-full transition-transform duration-200 origin-left"
                      style={{
                        backgroundColor: 'var(--accent)',
                        transform: `scaleX(${doneCount / totalCount})`,
                      }}
                    />
                  </div>
                )}

                <div className="space-y-1.5 mb-2.5">
                  {task.subtasks.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center gap-2 py-1.5 px-2 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors group"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSubtask(sub.id)}
                        className="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors"
                        style={{
                          backgroundColor: sub.completed ? 'var(--accent)' : 'transparent',
                          borderColor: sub.completed ? 'var(--accent)' : 'var(--border-glass-strong)',
                          color: 'var(--accent-contrast)',
                        }}
                      >
                        {sub.completed && <Check className="w-3 h-3" strokeWidth={3} />}
                      </button>
                      <span
                        className={`flex-1 text-sm leading-snug ${sub.completed ? 'line-through opacity-55' : ''}`}
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {sub.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSubtask(sub.id)}
                        aria-label="Remove subtask"
                        className="p-1 rounded opacity-50 hover:opacity-100 hover:text-red-400 transition-opacity"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <form onSubmit={addSubtask} className="flex items-center gap-2">
                  <input
                    value={newSubtask}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    placeholder="Add a subtask…"
                    maxLength={200}
                    className="flex-1 rounded-xl px-3 py-2 text-sm border focus-visible:outline-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    aria-label="Add subtask"
                    className="flex items-center justify-center w-9 h-9 rounded-full glass-btn-accent shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </form>
              </div>

              {/* Notes with Markdown Preview */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Notes (Markdown)
                  </label>
                  <SlidingPillGroup
                    activeId={notesMode}
                    className="inline-flex items-center p-0.5 rounded-full border"
                    style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
                    pillClassName="rounded-full"
                    pillStyle={{
                      backgroundColor: 'var(--accent)',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
                    }}
                  >
                    <button
                      type="button"
                      data-pill-id="write"
                      onClick={() => {
                        setNotesMode('write');
                        playSound('click');
                        triggerHaptic('select');
                      }}
                      className="relative z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors duration-200 active:scale-95"
                      style={{
                        color: notesMode === 'write' ? 'var(--accent-contrast)' : 'var(--text-muted)',
                      }}
                    >
                      <Pencil className="w-3 h-3" />
                      Write
                    </button>
                    <button
                      type="button"
                      data-pill-id="preview"
                      onClick={() => {
                        commitNotes();
                        setNotesMode('preview');
                        playSound('click');
                        triggerHaptic('select');
                      }}
                      className="relative z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors duration-200 active:scale-95"
                      style={{
                        color: notesMode === 'preview' ? 'var(--accent-contrast)' : 'var(--text-muted)',
                      }}
                    >
                      <Eye className="w-3 h-3" />
                      Preview
                    </button>
                  </SlidingPillGroup>
                </div>
                {notesMode === 'write' ? (
                  <textarea
                    data-inspector-field="notes"
                    rows={5}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    onBlur={commitNotes}
                    maxLength={4000}
                    placeholder="Supports # heading, **bold**, *italic*, `code`, [link](https://…), and - [ ] checklists"
                    className="w-full rounded-xl p-3 text-sm border resize-none focus-visible:outline-2 leading-relaxed font-sans"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  />
                ) : (
                  <div
                    onDoubleClick={() => setNotesMode('write')}
                    className="w-full min-h-[116px] rounded-xl p-3 border"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                    }}
                  >
                    <MarkdownPreview
                      source={notesDraft}
                      onToggleCheckbox={toggleMarkdownCheckbox}
                    />
                  </div>
                )}
              </div>

              {/* Camera Photos & Voice Memos */}
              <div className="pt-2 border-t" style={{ borderColor: 'var(--border-glass)' }}>
                <TaskAttachmentsPanel
                  taskId={task.id}
                  onOverlayChange={onAttachmentOverlayChange}
                />
              </div>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
