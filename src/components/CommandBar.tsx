import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CalendarClock,
  CalendarDays,
  Cloud,
  Columns3,
  Keyboard,
  LayoutTemplate,
  List,
  Plus,
  Search,
  Settings,
  Sparkles,
  Timer,
  Volume2,
  X,
} from 'lucide-react';
import type { Category, Priority, RecurrenceRule, Task, TaskStatus, ViewMode } from '../types';
import { parseQuickTask, formatDueDate, RECURRENCE_LABELS, todayISO, tomorrowISO } from '../lib/quickParse';
import { PRIORITY_META, STATUS_META } from '../lib/themes';
import { PremiumSelect } from './PremiumSelect';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface CommandBarProps {
  open: boolean;
  onClose: () => void;
  tasks: Task[];
  categories: Category[];
  viewMode: ViewMode;
  soundEnabled: boolean;
  onCreateTask: (input: {
    title: string;
    priority?: Priority;
    categoryId?: string;
    dueDate?: string;
    status?: TaskStatus;
    recurrence?: RecurrenceRule;
    tags?: string[];
  }) => void;
  onAddCategory?: (name: string, color: string) => Category | null;
  onSelectTask: (taskId: string) => void;
  onToggleView: () => void;
  onSetView: (mode: ViewMode) => void;
  onOpenSync: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onToggleSound: () => void;
  onOpenRitual?: () => void;
  onOpenTimeBlocks?: () => void;
  onOpenTemplates?: () => void;
}

const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low'];
const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'done'];
const QUICK_LIST_PRESETS: Array<{ name: string; color: string }> = [
  { name: 'Grocery', color: '#22c55e' },
  { name: 'Errands', color: '#f59e0b' },
  { name: 'Bills', color: '#ef4444' },
  { name: 'Personal', color: '#3b82f6' },
  { name: 'Work', color: '#a855f7' },
];

export const CommandBar: React.FC<CommandBarProps> = ({
  open,
  onClose,
  tasks,
  categories,
  viewMode,
  soundEnabled,
  onCreateTask,
  onAddCategory,
  onSelectTask,
  onToggleView,
  onSetView,
  onOpenSync,
  onOpenSettings,
  onOpenShortcuts,
  onToggleSound,
  onOpenRitual,
  onOpenTimeBlocks,
  onOpenTemplates,
}) => {
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [categoryId, setCategoryId] = useState<string>(categories[0]?.id || 'cat_inbox');
  const [dueDate, setDueDate] = useState<string>('');
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  const today = todayISO();
  const tomorrow = tomorrowISO();

  useEffect(() => {
    if (open) {
      setQuery('');
      setPriority('medium');
      setStatus('todo');
      setCategoryId(categories[0]?.id || 'cat_inbox');
      setDueDate('');
      setRecurrence('none');
      setCreatingCat(false);
      setNewCatName('');
    }
  }, [open, categories]);

  const parsed = useMemo(() => parseQuickTask(query, categories), [query, categories]);
  const effectivePriority = parsed.priority ?? priority;
  const effectiveCategoryId =
    parsed.categoryId ??
    (categories.some((c) => c.id === categoryId) ? categoryId : categories[0]?.id || 'cat_inbox');
  const effectiveDueDate = parsed.dueDate ?? dueDate;
  const effectiveRecurrence: RecurrenceRule = parsed.recurrence ?? recurrence;
  const parsedCategory = categories.find((c) => c.id === effectiveCategoryId) ?? null;
  const parsedDue = effectiveDueDate ? formatDueDate(effectiveDueDate) : null;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tasks.filter((t) => t.status !== 'done').slice(0, 4);
    return tasks
      .filter((t) => t.title.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q))
      .slice(0, 5);
  }, [query, tasks]);

  const handleCreateQuickCategory = (rawName?: string, color?: string) => {
    if (!onAddCategory) return;
    const clean = (rawName ?? newCatName).trim();
    if (!clean) return;
    const existing = categories.find(
      (c) => c.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (existing) {
      setCategoryId(existing.id);
      setCreatingCat(false);
      setNewCatName('');
      return;
    }
    const palette = ['#22c55e', '#f59e0b', '#3b82f6', '#ef4444', '#a855f7', '#06b6d4'];
    const created = onAddCategory(clean, color || palette[categories.length % palette.length]);
    if (created) setCategoryId(created.id);
    setCreatingCat(false);
    setNewCatName('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed.title) return;
    onCreateTask({
      title: parsed.title,
      priority: effectivePriority,
      categoryId: effectiveCategoryId,
      dueDate: effectiveDueDate,
      status,
      recurrence: effectiveRecurrence !== 'none' ? effectiveRecurrence : undefined,
      tags: parsed.tags,
    });
    setQuery('');
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, y: -16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 480, damping: 36 }}
            className="fixed inset-x-0 top-[8vh] z-50 flex justify-center px-4 pointer-events-none"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Quick command bar"
              className="liquid-glass-strong pointer-events-auto w-full max-w-xl rounded-3xl overflow-hidden shadow-2xl"
            >
              <form
                onSubmit={handleSubmit}
                className="flex items-center gap-3 px-4 py-3.5 border-b"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Add task (e.g. Buy groceries) or search…"
                  className="flex-1 bg-transparent text-sm focus:outline-none min-w-0"
                  style={{ color: 'var(--text-primary)' }}
                />
                {parsed.title && (
                  <button
                    type="submit"
                    className="px-3.5 h-8 rounded-full glass-btn-accent text-xs font-semibold shrink-0 whitespace-nowrap"
                  >
                    Add
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close command bar"
                  className="w-8 h-8 rounded-full glass-btn flex items-center justify-center shrink-0"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </form>

              <div className="p-3 space-y-3 max-h-[68vh] overflow-y-auto">
                {/* Inline Task Options (Priority, Status, Category / Grocery, Due Date) */}
                <div
                  className="rounded-2xl p-3 space-y-2.5 border"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass)',
                  }}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <span className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Priority
                      </span>
                      <div className="grid grid-cols-4 gap-1">
                        {PRIORITIES.map((p) => {
                          const active = effectivePriority === p;
                          const meta = PRIORITY_META[p];
                          return (
                            <button
                              key={p}
                              type="button"
                              onClick={() => {
                                setPriority(p);
                                playSound('click');
                                triggerHaptic('select');
                              }}
                              className="py-1.5 rounded-xl text-[11px] font-semibold border transition-all"
                              style={{
                                backgroundColor: active ? meta.bg : 'transparent',
                                borderColor: active ? meta.color : 'var(--border-glass)',
                                color: active ? meta.color : 'var(--text-secondary)',
                              }}
                            >
                              {meta.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Column / Status
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {STATUSES.map((s) => {
                          const active = status === s;
                          return (
                            <button
                              key={s}
                              type="button"
                              onClick={() => {
                                setStatus(s);
                                playSound('click');
                                triggerHaptic('select');
                              }}
                              className="py-1.5 rounded-xl text-[11px] font-semibold border transition-all truncate px-1"
                              style={{
                                backgroundColor: active
                                  ? 'color-mix(in srgb, var(--text-primary) 12%, transparent)'
                                  : 'transparent',
                                borderColor: active ? 'var(--border-glass-strong)' : 'var(--border-glass)',
                                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                              }}
                            >
                              {STATUS_META[s].short}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        List / Category (Work, Grocery, Bills…)
                      </span>
                      {onAddCategory && (
                        <button
                          type="button"
                          onClick={() => setCreatingCat((v) => !v)}
                          className="text-[11px] font-medium"
                          style={{ color: 'var(--accent)' }}
                        >
                          {creatingCat ? 'Close' : '+ New list'}
                        </button>
                      )}
                    </div>

                    {creatingCat && onAddCategory ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            value={newCatName}
                            onChange={(e) => setNewCatName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleCreateQuickCategory();
                              }
                            }}
                            placeholder="Grocery, Errands, Bills…"
                            maxLength={40}
                            className="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 text-xs border focus:outline-none"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-glass)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => handleCreateQuickCategory()}
                            disabled={!newCatName.trim()}
                            className="px-3 py-1.5 rounded-xl text-[11px] font-semibold glass-btn-accent disabled:opacity-45 shrink-0"
                          >
                            Add
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {QUICK_LIST_PRESETS.filter(
                            (preset) =>
                              !categories.some(
                                (c) => c.name.trim().toLowerCase() === preset.name.toLowerCase()
                              )
                          ).map((preset) => (
                            <button
                              key={preset.name}
                              type="button"
                              onClick={() => handleCreateQuickCategory(preset.name, preset.color)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium glass-btn"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: preset.color }}
                              />
                              {preset.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex-1 min-w-[160px]">
                          <PremiumSelect
                            value={effectiveCategoryId}
                            onChange={(val) => setCategoryId(val)}
                            options={categories.map((c) => ({
                              value: c.id,
                              label: c.name,
                              dotColor: c.color,
                            }))}
                            ariaLabel="Task category"
                            size="sm"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setDueDate(dueDate === today ? '' : today)}
                            className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium ${
                              effectiveDueDate === today ? 'glass-btn-accent' : 'glass-btn'
                            }`}
                            style={effectiveDueDate === today ? undefined : { color: 'var(--text-secondary)' }}
                          >
                            Today
                          </button>
                          <button
                            type="button"
                            onClick={() => setDueDate(dueDate === tomorrow ? '' : tomorrow)}
                            className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium ${
                              effectiveDueDate === tomorrow ? 'glass-btn-accent' : 'glass-btn'
                            }`}
                            style={effectiveDueDate === tomorrow ? undefined : { color: 'var(--text-secondary)' }}
                          >
                            Tomorrow
                          </button>
                          <div className="min-w-[116px]">
                            <PremiumSelect
                              value={effectiveRecurrence}
                              onChange={(val) => setRecurrence(val as RecurrenceRule)}
                              options={(['none', 'daily', 'weekdays', 'weekly', 'monthly'] as RecurrenceRule[]).map(
                                (rule) => ({
                                  value: rule,
                                  label: rule === 'none' ? 'No repeat' : RECURRENCE_LABELS[rule],
                                })
                              )}
                              ariaLabel="Repeat schedule"
                              size="sm"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Live Create Confirmation */}
                  {parsed.title && (
                    <button
                      type="button"
                      onClick={handleSubmit}
                      className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left transition-colors"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                        <span className="text-xs font-semibold truncate">
                          Add “{parsed.title}” to {STATUS_META[status].label}
                        </span>
                      </span>
                      <span className="text-[11px] shrink-0 flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                        <span style={{ color: PRIORITY_META[effectivePriority].color }}>
                          {PRIORITY_META[effectivePriority].label}
                        </span>
                        {parsedCategory && <span>{parsedCategory.name}</span>}
                        {parsedDue?.label && <span className="font-mono-num">{parsedDue.label}</span>}
                        {effectiveRecurrence !== 'none' && <span>{RECURRENCE_LABELS[effectiveRecurrence]}</span>}
                      </span>
                    </button>
                  )}
                </div>

                {/* Matching Tasks */}
                {matches.length > 0 && (
                  <div>
                    <p className="px-2.5 py-1 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {query.trim() ? 'Matching tasks' : 'Up next'}
                    </p>
                    <div className="space-y-0.5">
                      {matches.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            onSelectTask(t.id);
                            onClose();
                          }}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                        >
                          <span
                            className={`text-sm truncate ${t.status === 'done' ? 'line-through opacity-55' : ''}`}
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {t.title}
                          </span>
                          <span className="text-xs ml-3 shrink-0" style={{ color: PRIORITY_META[t.priority].color }}>
                            {PRIORITY_META[t.priority].label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Actions */}
                <div className="pt-2 border-t" style={{ borderColor: 'var(--border-glass)' }}>
                  <p className="px-2.5 py-1 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    Actions
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {onOpenRitual && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenRitual();
                          onClose();
                        }}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                        Plan Day (Top 3)
                      </button>
                    )}
                    {onOpenTimeBlocks && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenTimeBlocks();
                          onClose();
                        }}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <CalendarClock className="w-3.5 h-3.5" />
                        Today&apos;s Time Blocks
                      </button>
                    )}
                    {onOpenTemplates && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenTemplates();
                          onClose();
                        }}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <LayoutTemplate className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                        Task Templates
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onToggleView();
                        onClose();
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {viewMode === 'list' ? <Columns3 className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
                      Switch to {viewMode === 'list' ? 'Board' : 'List'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSetView('calendar');
                        onClose();
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <CalendarDays className="w-3.5 h-3.5" />
                      Calendar View
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSetView('focus');
                        onClose();
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Timer className="w-3.5 h-3.5" />
                      Pomodoro Focus
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenSync();
                        onClose();
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      Cloud Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenSettings();
                        onClose();
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Settings className="w-3.5 h-3.5" />
                      Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onToggleSound();
                        onClose();
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      {soundEnabled ? 'Mute Sounds' : 'Enable Sounds'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenShortcuts();
                        onClose();
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      Shortcuts (?)
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
