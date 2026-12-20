import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CalendarClock,
  CalendarDays,
  Cloud,
  Columns3,
  Keyboard,
  List,
  Plus,
  Search,
  Settings,
  Sparkles,
  Timer,
  Volume2,
  X,
} from 'lucide-react';
import type { Category, Priority, RecurrenceRule, Task, ViewMode } from '../types';
import { parseQuickTask, formatDueDate, RECURRENCE_LABELS } from '../lib/quickParse';
import { PRIORITY_META } from '../lib/themes';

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
    recurrence?: RecurrenceRule;
    tags?: string[];
  }) => void;
  onSelectTask: (taskId: string) => void;
  onToggleView: () => void;
  onSetView: (mode: ViewMode) => void;
  onOpenSync: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onToggleSound: () => void;
  onOpenRitual?: () => void;
  onOpenTimeBlocks?: () => void;
}

export const CommandBar: React.FC<CommandBarProps> = ({
  open,
  onClose,
  tasks,
  categories,
  viewMode,
  soundEnabled,
  onCreateTask,
  onSelectTask,
  onToggleView,
  onSetView,
  onOpenSync,
  onOpenSettings,
  onOpenShortcuts,
  onToggleSound,
  onOpenRitual,
  onOpenTimeBlocks,
}) => {
  const [query, setQuery] = useState('');

  const parsed = useMemo(() => parseQuickTask(query, categories), [query, categories]);
  const parsedCategory = parsed.categoryId
    ? categories.find((c) => c.id === parsed.categoryId)
    : null;
  const parsedDue = parsed.dueDate ? formatDueDate(parsed.dueDate) : null;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tasks.filter((t) => t.status !== 'done').slice(0, 5);
    return tasks
      .filter((t) => t.title.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q))
      .slice(0, 6);
  }, [query, tasks]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed.title) return;
    onCreateTask({
      title: parsed.title,
      priority: parsed.priority ?? undefined,
      categoryId: parsed.categoryId ?? undefined,
      dueDate: parsed.dueDate ?? undefined,
      recurrence: parsed.recurrence ?? undefined,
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
            className="fixed inset-x-0 top-[10vh] z-50 flex justify-center px-4 pointer-events-none"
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
                  placeholder="Add or search… !urgent #work +tag @today ~daily"
                  className="flex-1 bg-transparent text-sm focus:outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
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

              <div className="p-3 space-y-2 max-h-[60vh] overflow-y-auto">
                {/* Live Create Option */}
                {parsed.title && (
                  <button
                    type="button"
                    onClick={handleSubmit}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl text-left transition-colors"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                      <span className="text-sm font-medium truncate">Add “{parsed.title}”</span>
                    </span>
                    <span className="text-xs shrink-0 flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                      {parsed.priority && (
                        <span style={{ color: PRIORITY_META[parsed.priority].color }}>
                          {PRIORITY_META[parsed.priority].label}
                        </span>
                      )}
                      {parsedCategory && <span>{parsedCategory.name}</span>}
                      {parsedDue?.label && <span className="font-mono-num">{parsedDue.label}</span>}
                      {parsed.recurrence && <span>{RECURRENCE_LABELS[parsed.recurrence]}</span>}
                      {parsed.tags.slice(0, 2).map((tag) => (
                        <span key={tag}>#{tag}</span>
                      ))}
                    </span>
                  </button>
                )}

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
