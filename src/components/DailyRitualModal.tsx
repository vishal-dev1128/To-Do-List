import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { Category, DailyPlanEntry, Task, TimeBlock } from '../types';
import {
  formatDurationLabel,
  formatMinuteLabel,
  formatMinuteShort,
  timeInputToMinute,
} from '../hooks/useDailyPlan';
import { formatDueDate } from '../lib/quickParse';
import { PRIORITY_META } from '../lib/themes';
import { FLOW_SHEET_SPRING, FLOW_SPRING } from '../lib/motion';
import { SlidingPillGroup } from './SlidingPillGroup';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface DailyRitualModalProps {
  open: boolean;
  initialStep?: 'priorities' | 'schedule';
  date: string;
  plan: DailyPlanEntry;
  tasks: Task[];
  categories: Category[];
  timeBlocks: TimeBlock[];
  onClose: () => void;
  onSetTopThree: (taskIds: string[], date?: string) => void;
  onSetIntention: (text: string, date?: string) => void;
  onUpsertBlock: (input: {
    taskId: string;
    date: string;
    startMinute: number;
    durationMinutes?: number;
  }) => void;
  onRemoveBlock: (blockId: string) => void;
  onCompleteRitual: (date?: string) => void;
  onQuickCreateTask: (title: string, dueDate: string) => Task | null;
  onOpenDayView: () => void;
  findNextOpenMinute: (date?: string, preferredStart?: number, durationMinutes?: number) => number;
}

const DURATION_CHOICES = [30, 45, 60, 90, 120];
const QUICK_START_SLOTS = [
  { label: '9 AM', minute: 540 },
  { label: '11 AM', minute: 660 },
  { label: '2 PM', minute: 840 },
  { label: '4 PM', minute: 960 },
];

export const DailyRitualModal: React.FC<DailyRitualModalProps> = ({
  open,
  initialStep = 'priorities',
  date,
  plan,
  tasks,
  categories,
  timeBlocks,
  onClose,
  onSetTopThree,
  onSetIntention,
  onUpsertBlock,
  onRemoveBlock,
  onCompleteRitual,
  onQuickCreateTask,
  onOpenDayView,
  findNextOpenMinute,
}) => {
  const [step, setStep] = useState<'priorities' | 'schedule'>(initialStep);
  const [quickTitle, setQuickTitle] = useState('');

  useEffect(() => {
    if (open) {
      setStep(initialStep);
      setQuickTitle('');
    }
  }, [open, initialStep]);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const taskMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const dayBlocks = useMemo(
    () =>
      timeBlocks
        .filter((b) => b.date === date)
        .sort((a, b) => a.startMinute - b.startMinute),
    [timeBlocks, date]
  );

  const blockByTask = useMemo(() => {
    const map = new Map<string, TimeBlock>();
    for (const b of dayBlocks) {
      if (!map.has(b.taskId)) map.set(b.taskId, b);
    }
    return map;
  }, [dayBlocks]);

  const rankedOpenTasks = useMemo(() => {
    return tasks
      .filter((t) => t.status !== 'done')
      .sort((a, b) => {
        const aPinned = plan.topThreeIds.includes(a.id) ? 0 : 1;
        const bPinned = plan.topThreeIds.includes(b.id) ? 0 : 1;
        if (aPinned !== bPinned) return aPinned - bPinned;
        const aOverdue = a.dueDate && a.dueDate < date ? 0 : 1;
        const bOverdue = b.dueDate && b.dueDate < date ? 0 : 1;
        if (aOverdue !== bOverdue) return aOverdue - bOverdue;
        const aToday = a.dueDate === date ? 0 : 1;
        const bToday = b.dueDate === date ? 0 : 1;
        if (aToday !== bToday) return aToday - bToday;
        const pDiff = PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank;
        if (pDiff !== 0) return pDiff;
        return a.order - b.order;
      });
  }, [tasks, plan.topThreeIds, date]);

  const pinnedTasks = useMemo(
    () =>
      plan.topThreeIds
        .map((id) => taskMap.get(id))
        .filter((t): t is Task => Boolean(t)),
    [plan.topThreeIds, taskMap]
  );

  const scheduleCandidates = useMemo(() => {
    const seen = new Set<string>();
    const list: Task[] = [];
    for (const t of pinnedTasks) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        list.push(t);
      }
    }
    for (const t of rankedOpenTasks) {
      if (seen.has(t.id)) continue;
      if (t.dueDate === date || blockByTask.has(t.id)) {
        seen.add(t.id);
        list.push(t);
      }
    }
    return list;
  }, [pinnedTasks, rankedOpenTasks, date, blockByTask]);

  const totalBlockedMinutes = useMemo(
    () => dayBlocks.reduce((sum, b) => sum + b.durationMinutes, 0),
    [dayBlocks]
  );

  const togglePriorityTask = (taskId: string) => {
    const exists = plan.topThreeIds.includes(taskId);
    if (exists) {
      onSetTopThree(
        plan.topThreeIds.filter((id) => id !== taskId),
        date
      );
      playSound('click');
      triggerHaptic('tap');
      return;
    }
    if (plan.topThreeIds.length >= 3) {
      // Replace the 3rd slot softly or stop? Stopping with subtle haptic + clear UI avoids surprises
      triggerHaptic('select');
      return;
    }
    onSetTopThree([...plan.topThreeIds, taskId], date);
    playSound('select' in { select: 1 } ? 'click' : 'click');
    triggerHaptic('select');
  };

  const handleAutoPickTopThree = () => {
    const picks = rankedOpenTasks.slice(0, 3).map((t) => t.id);
    onSetTopThree(picks, date);
    playSound('add');
    triggerHaptic('select');
  };

  const handleQuickAddAndPin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickTitle.trim();
    if (!clean) return;
    const created = onQuickCreateTask(clean, date);
    if (created && plan.topThreeIds.length < 3) {
      onSetTopThree([...plan.topThreeIds, created.id], date);
    }
    setQuickTitle('');
  };

  const handleAutoScheduleTopThree = () => {
    let cursor = findNextOpenMinute(date, undefined, 60);
    for (const t of pinnedTasks) {
      if (t.status === 'done' || blockByTask.has(t.id)) continue;
      onUpsertBlock({
        taskId: t.id,
        date,
        startMinute: cursor,
        durationMinutes: 60,
      });
      cursor = Math.min(1260, cursor + 75);
    }
    playSound('add');
    triggerHaptic('select');
  };

  const hasOverlap = (block: TimeBlock): boolean => {
    const bEnd = block.startMinute + block.durationMinutes;
    return dayBlocks.some(
      (other) =>
        other.id !== block.id &&
        block.startMinute < other.startMinute + other.durationMinutes &&
        bEnd > other.startMinute
    );
  };

  const handleFinish = () => {
    onCompleteRitual(date);
    playSound('complete');
    triggerHaptic('complete');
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
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.97 }}
            transition={FLOW_SHEET_SPRING}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Daily Planning Ritual"
              className="liquid-glass-strong pointer-events-auto w-full sm:max-w-xl max-h-[90vh] rounded-t-[28px] sm:rounded-[28px] flex flex-col overflow-hidden shadow-2xl border"
              style={{ borderColor: 'var(--border-glass-strong)' }}
            >
              {/* Header */}
              <div
                className="px-4 sm:px-5 pt-3.5 sm:pt-4 pb-3 sm:pb-3.5 border-b space-y-2.5 sm:space-y-3"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                      <h2
                        className="text-base sm:text-lg font-display font-bold tracking-tight truncate"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        Daily Planning Ritual
                      </h2>
                    </div>
                    <p className="text-xs mt-0.5 truncate sm:text-clip" style={{ color: 'var(--text-muted)' }}>
                      Choose 3 meaningful priorities and block focused time on your calendar.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Daily Planning Ritual"
                    className="w-9 h-9 rounded-full glass-btn flex items-center justify-center shrink-0"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Step Switcher */}
                <SlidingPillGroup
                  activeId={step}
                  className="grid grid-cols-2 p-1 rounded-full border"
                  style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
                  pillClassName="rounded-full"
                  pillStyle={{
                    backgroundColor: 'var(--accent)',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.26)',
                  }}
                >
                  <button
                    type="button"
                    data-pill-id="priorities"
                    onClick={() => {
                      setStep('priorities');
                      playSound('click');
                      triggerHaptic('select');
                    }}
                    className="relative z-10 h-8 rounded-full text-xs font-semibold transition-colors whitespace-nowrap px-1"
                    style={{
                      color: step === 'priorities' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="hidden sm:inline">1 · Top 3 Priorities</span>
                    <span className="sm:hidden inline">1 · Top 3</span> ({pinnedTasks.length}/3)
                  </button>
                  <button
                    type="button"
                    data-pill-id="schedule"
                    onClick={() => {
                      setStep('schedule');
                      playSound('click');
                      triggerHaptic('select');
                    }}
                    className="relative z-10 h-8 rounded-full text-xs font-semibold transition-colors whitespace-nowrap px-1"
                    style={{
                      color: step === 'schedule' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="hidden sm:inline">2 · Time Blocks</span>
                    <span className="sm:hidden inline">2 · Blocks</span> ({dayBlocks.length})
                  </button>
                </SlidingPillGroup>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 sm:space-y-4">
                <AnimatePresence mode="wait" initial={false}>
                  {step === 'priorities' ? (
                    <motion.div
                      key="ritual-step-priorities"
                      initial={{ opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 12 }}
                      transition={FLOW_SPRING}
                      className="space-y-4"
                    >
                      {/* Daily Intention */}
                      <div className="space-y-1.5">
                        <label
                          htmlFor="daily-intention-input"
                          className="block text-xs font-medium"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Today&apos;s intention
                        </label>
                        <input
                          id="daily-intention-input"
                          value={plan.intention}
                          onChange={(e) => onSetIntention(e.target.value, date)}
                          placeholder="What would make today feel like a win?"
                          maxLength={120}
                          className="w-full rounded-xl px-3.5 py-2.5 text-sm border focus-visible:outline-2"
                          style={{
                            backgroundColor: 'var(--bg-input)',
                            borderColor: 'var(--border-glass)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>

                      {/* Pinned Preview */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                            Pinned Top 3 ({pinnedTasks.length}/3)
                          </span>
                          <button
                            type="button"
                            onClick={handleAutoPickTopThree}
                            className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full glass-btn text-[11px] font-semibold whitespace-nowrap"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <Wand2 className="w-3 h-3" />
                            Auto-pick 3
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-1.5">
                          {[0, 1, 2].map((slotIdx) => {
                            const task = pinnedTasks[slotIdx];
                            return (
                              <div
                                key={slotIdx}
                                className="flex items-center gap-2.5 px-3 py-2 rounded-xl border min-h-[42px]"
                                style={{
                                  backgroundColor: task ? 'var(--accent-soft)' : 'var(--bg-input)',
                                  borderColor: task ? 'var(--accent-ring)' : 'var(--border-glass)',
                                }}
                              >
                                <span
                                  className="text-[11px] font-mono-num font-bold w-5 shrink-0"
                                  style={{ color: task ? 'var(--accent)' : 'var(--text-muted)' }}
                                >
                                  0{slotIdx + 1}
                                </span>
                                {task ? (
                                  <>
                                    <span
                                      className="flex-1 text-sm font-medium truncate"
                                      style={{ color: 'var(--text-primary)' }}
                                    >
                                      {task.title}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => togglePriorityTask(task.id)}
                                      aria-label={`Unpin ${task.title}`}
                                      className="w-6 h-6 rounded-full glass-btn flex items-center justify-center shrink-0"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                    Select a task below or add a new priority
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Quick Add & Pin */}
                      <form onSubmit={handleQuickAddAndPin} className="flex items-center gap-2">
                        <input
                          value={quickTitle}
                          onChange={(e) => setQuickTitle(e.target.value)}
                          placeholder="Create new task for today…"
                          maxLength={200}
                          className="flex-1 rounded-xl px-3.5 py-2 text-sm border focus-visible:outline-2"
                          style={{
                            backgroundColor: 'var(--bg-input)',
                            borderColor: 'var(--border-glass)',
                            color: 'var(--text-primary)',
                          }}
                        />
                        <button
                          type="submit"
                          disabled={!quickTitle.trim()}
                          className="inline-flex items-center gap-1 h-9 px-3.5 rounded-full glass-btn text-xs font-semibold shrink-0 disabled:opacity-45"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {plan.topThreeIds.length < 3 ? 'Add & Pin' : 'Add'}
                        </button>
                      </form>

                      {/* Selectable Open Tasks */}
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          Open tasks ({rankedOpenTasks.length})
                        </span>
                        {rankedOpenTasks.length === 0 ? (
                          <p className="text-xs py-4 text-center" style={{ color: 'var(--text-muted)' }}>
                            No open tasks yet. Create one above to begin your plan.
                          </p>
                        ) : (
                          <div className="space-y-1 max-h-[220px] overflow-y-auto pr-0.5">
                            {rankedOpenTasks.map((task) => {
                              const pinnedIndex = plan.topThreeIds.indexOf(task.id);
                              const isPinned = pinnedIndex !== -1;
                              const disabled = !isPinned && plan.topThreeIds.length >= 3;
                              const cat = categoryMap.get(task.categoryId);
                              const due = formatDueDate(task.dueDate);
                              return (
                                <button
                                  key={task.id}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => togglePriorityTask(task.id)}
                                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-colors disabled:opacity-45 hover:bg-black/[0.03] dark:hover:bg-white/[0.05] min-h-[42px]"
                                  style={{
                                    backgroundColor: isPinned ? 'var(--accent-soft)' : 'transparent',
                                    borderColor: isPinned ? 'var(--accent-ring)' : 'var(--border-glass)',
                                  }}
                                >
                                  <span
                                    className="w-5 h-5 rounded-full border flex items-center justify-center shrink-0 text-[10px] font-mono-num font-bold"
                                    style={{
                                      backgroundColor: isPinned ? 'var(--accent)' : 'transparent',
                                      borderColor: isPinned
                                        ? 'var(--accent)'
                                        : PRIORITY_META[task.priority].color,
                                      color: isPinned ? 'var(--accent-contrast)' : 'var(--text-muted)',
                                    }}
                                  >
                                    {isPinned ? pinnedIndex + 1 : ''}
                                  </span>
                                  <span className="flex-1 min-w-0">
                                    <span
                                      className="block text-sm font-medium truncate"
                                      style={{ color: 'var(--text-primary)' }}
                                    >
                                      {task.title}
                                    </span>
                                    <span
                                      className="flex items-center gap-1.5 text-[11px]"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      <span>{PRIORITY_META[task.priority].label}</span>
                                      {cat && (
                                        <>
                                          <span>·</span>
                                          <span>{cat.name}</span>
                                        </>
                                      )}
                                      {due.label && (
                                        <>
                                          <span>·</span>
                                          <span style={{ color: due.isOverdue ? '#e5484d' : undefined }}>
                                            {due.isOverdue ? 'Overdue' : due.label}
                                          </span>
                                        </>
                                      )}
                                    </span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="ritual-step-schedule"
                      initial={{ opacity: 0, x: 12 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -12 }}
                      transition={FLOW_SPRING}
                      className="space-y-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          Assign start hours & lengths ({formatDurationLabel(totalBlockedMinutes || 0)} blocked)
                        </span>
                        {pinnedTasks.length > 0 && (
                          <button
                            type="button"
                            onClick={handleAutoScheduleTopThree}
                            className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full glass-btn text-[11px] font-semibold whitespace-nowrap"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <Wand2 className="w-3 h-3" />
                            Auto-block Top 3
                          </button>
                        )}
                      </div>

                      {scheduleCandidates.length === 0 ? (
                        <div
                          className="rounded-2xl border p-6 text-center space-y-2"
                          style={{ borderColor: 'var(--border-glass)', backgroundColor: 'var(--bg-input)' }}
                        >
                          <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                            No tasks picked yet
                          </p>
                          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            Pin up to 3 priorities in Step 1 or add tasks due today to time-block them here.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {scheduleCandidates.map((task) => {
                            const blk = blockByTask.get(task.id);
                            const isTop = plan.topThreeIds.includes(task.id);
                            const topIndex = plan.topThreeIds.indexOf(task.id);
                            const conflict = blk ? hasOverlap(blk) : false;

                            return (
                              <div
                                key={task.id}
                                className="rounded-2xl border p-3.5 space-y-2.5"
                                style={{
                                  backgroundColor: blk ? 'var(--accent-soft)' : 'var(--bg-input)',
                                  borderColor: blk ? 'var(--accent-ring)' : 'var(--border-glass)',
                                }}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                      {isTop && (
                                        <span
                                          className="text-[10px] font-mono-num font-bold uppercase tracking-wider"
                                          style={{ color: 'var(--accent)' }}
                                        >
                                          Top 0{topIndex + 1}
                                        </span>
                                      )}
                                      <span
                                        className="text-sm font-medium truncate"
                                        style={{ color: 'var(--text-primary)' }}
                                      >
                                        {task.title}
                                      </span>
                                    </div>
                                    {blk ? (
                                      <div className="flex items-center gap-2 mt-0.5 text-xs font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                                        <span className="inline-flex items-center gap-1">
                                          <Clock className="w-3 h-3" />
                                          {formatMinuteLabel(blk.startMinute)} –{' '}
                                          {formatMinuteLabel(blk.startMinute + blk.durationMinutes)}
                                        </span>
                                        {conflict && (
                                          <span className="inline-flex items-center gap-1 text-amber-400">
                                            <AlertTriangle className="w-3 h-3" />
                                            Overlap
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                        Not scheduled yet
                                      </p>
                                    )}
                                  </div>

                                  {blk ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onRemoveBlock(blk.id);
                                        playSound('click');
                                        triggerHaptic('tap');
                                      }}
                                      aria-label={`Remove time block for ${task.title}`}
                                      className="w-7 h-7 rounded-full glass-btn flex items-center justify-center shrink-0 hover:text-red-400"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const start = findNextOpenMinute(date, undefined, 60);
                                        onUpsertBlock({
                                          taskId: task.id,
                                          date,
                                          startMinute: start,
                                          durationMinutes: 60,
                                        });
                                        playSound('add');
                                        triggerHaptic('select');
                                      }}
                                      className="h-7 px-3 rounded-full glass-btn-accent text-[11px] font-semibold shrink-0 whitespace-nowrap"
                                    >
                                      Block Next Open
                                    </button>
                                  )}
                                </div>

                                {blk ? (
                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    <input
                                      type="time"
                                      step={900}
                                      value={formatMinuteShort(blk.startMinute)}
                                      onChange={(e) => {
                                        const parsed = timeInputToMinute(e.target.value);
                                        if (parsed !== null) {
                                          onUpsertBlock({
                                            taskId: task.id,
                                            date,
                                            startMinute: parsed,
                                            durationMinutes: blk.durationMinutes,
                                          });
                                        }
                                      }}
                                      aria-label={`Start time for ${task.title}`}
                                      className="rounded-lg px-2.5 py-1 text-xs font-mono-num border focus-visible:outline-2"
                                      style={{
                                        backgroundColor: 'var(--bg-canvas)',
                                        borderColor: 'var(--border-glass)',
                                        color: 'var(--text-primary)',
                                      }}
                                    />
                                    <div className="flex items-center gap-1 flex-wrap">
                                      {DURATION_CHOICES.map((mins) => {
                                        const active = blk.durationMinutes === mins;
                                        return (
                                          <button
                                            key={mins}
                                            type="button"
                                            onClick={() => {
                                              onUpsertBlock({
                                                taskId: task.id,
                                                date,
                                                startMinute: blk.startMinute,
                                                durationMinutes: mins,
                                              });
                                              playSound('click');
                                              triggerHaptic('select');
                                            }}
                                            className={`h-7 px-2.5 rounded-full text-[11px] font-mono-num font-semibold ${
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
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                      Quick slot:
                                    </span>
                                    {QUICK_START_SLOTS.map((slot) => (
                                      <button
                                        key={slot.minute}
                                        type="button"
                                        onClick={() => {
                                          onUpsertBlock({
                                            taskId: task.id,
                                            date,
                                            startMinute: slot.minute,
                                            durationMinutes: 60,
                                          });
                                          playSound('add');
                                          triggerHaptic('select');
                                        }}
                                        className="h-6 px-2.5 rounded-full glass-btn text-[11px] font-mono-num font-medium"
                                        style={{ color: 'var(--text-secondary)' }}
                                      >
                                        {slot.label}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Footer */}
              <div
                className="px-4 sm:px-5 py-3 sm:py-3.5 border-t flex flex-wrap items-center justify-between gap-2.5"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {pinnedTasks.length}/3 priorities · {dayBlocks.length} blocks
                </span>

                <div className="flex items-center gap-2">
                  {step === 'priorities' ? (
                    <>
                      <button
                        type="button"
                        onClick={handleFinish}
                        className="h-9 px-3.5 rounded-full glass-btn text-xs font-medium whitespace-nowrap"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        Done
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStep('schedule');
                          playSound('click');
                          triggerHaptic('select');
                        }}
                        className="h-9 px-4 rounded-full glass-btn-accent text-xs font-semibold whitespace-nowrap"
                      >
                        Next: Block Time
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenDayView();
                        }}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full glass-btn text-xs font-medium whitespace-nowrap"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <CalendarClock className="w-3.5 h-3.5" />
                        Open Day Grid
                      </button>
                      <button
                        type="button"
                        onClick={handleFinish}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full glass-btn-accent text-xs font-semibold whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Complete Ritual
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
