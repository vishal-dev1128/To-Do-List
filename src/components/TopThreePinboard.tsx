import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { CalendarClock, Check, Clock, Play, Plus, Sparkles, X } from 'lucide-react';
import type { Category, DailyPlanEntry, Task, TimeBlock } from '../types';
import { formatDurationLabel, formatMinuteLabel } from '../hooks/useDailyPlan';
import { useSpecular } from '../hooks/useSpecular';
import { FLOW_PRESS_SPRING, FLOW_SPRING } from '../lib/motion';
import { PRIORITY_META } from '../lib/themes';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface TopThreePinboardProps {
  plan: DailyPlanEntry;
  tasks: Task[];
  categories: Category[];
  todayBlocks: TimeBlock[];
  onOpenRitual: (initialStep?: 'priorities' | 'schedule') => void;
  onOpenTimeBlocks: () => void;
  onSelectTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onUnpin: (taskId: string) => void;
  onFocusTask: (taskId: string) => void;
}

export const TopThreePinboard: React.FC<TopThreePinboardProps> = ({
  plan,
  tasks,
  categories,
  todayBlocks,
  onOpenRitual,
  onOpenTimeBlocks,
  onSelectTask,
  onToggleComplete,
  onUnpin,
  onFocusTask,
}) => {
  const { onPointerMove } = useSpecular();

  const taskMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const blockByTask = useMemo(() => {
    const map = new Map<string, TimeBlock>();
    for (const blk of todayBlocks) {
      if (!map.has(blk.taskId)) map.set(blk.taskId, blk);
    }
    return map;
  }, [todayBlocks]);

  const pinnedTasks = useMemo(
    () =>
      plan.topThreeIds
        .map((id) => taskMap.get(id))
        .filter((t): t is Task => Boolean(t))
        .slice(0, 3),
    [plan.topThreeIds, taskMap]
  );

  const doneCount = pinnedTasks.filter((t) => t.status === 'done').length;
  const slots: Array<Task | null> = [
    pinnedTasks[0] ?? null,
    pinnedTasks[1] ?? null,
    pinnedTasks[2] ?? null,
  ];

  const isUnplanned = pinnedTasks.length === 0 && !plan.intention;

  return (
    <motion.section
      aria-label="Today's Top 3 Priorities"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={FLOW_SPRING}
      onPointerMove={onPointerMove}
      className="liquid-glass specular-surface rounded-[22px] sm:rounded-[26px] p-3.5 sm:p-5 space-y-3"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2
              className="text-sm sm:text-[15px] font-display font-semibold tracking-tight whitespace-nowrap"
              style={{ color: 'var(--text-primary)' }}
            >
              Today&apos;s Top 3
            </h2>
            <span
              className="text-xs font-mono-num whitespace-nowrap"
              style={{ color: 'var(--text-muted)' }}
            >
              {pinnedTasks.length}/3 pinned
              {pinnedTasks.length > 0 && ` · ${doneCount} done`}
              {todayBlocks.length > 0 && ` · ${todayBlocks.length} blocked`}
            </span>
          </div>
          {plan.intention ? (
            <p
              className="mt-1 text-xs sm:text-[13px] leading-snug truncate"
              style={{ color: 'var(--text-secondary)' }}
              title={plan.intention}
            >
              Focus: “{plan.intention}”
            </p>
          ) : (
            <p className="mt-0.5 text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Pin your three essential wins and block time for them.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
          <button
            type="button"
            onClick={() => {
              playSound('click');
              triggerHaptic('tap');
              onOpenTimeBlocks();
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full glass-btn text-xs font-medium whitespace-nowrap"
            style={{ color: 'var(--text-primary)' }}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            Schedule
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            transition={FLOW_PRESS_SPRING}
            onClick={() => {
              playSound('click');
              triggerHaptic('tap');
              onOpenRitual('priorities');
            }}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap ${
              isUnplanned ? 'glass-btn-accent' : 'glass-btn'
            }`}
            style={isUnplanned ? undefined : { color: 'var(--text-primary)' }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {pinnedTasks.length === 0 ? 'Plan Day' : 'Edit Ritual'}
          </motion.button>
        </div>
      </div>

      {/* 3 Clean Hairline-Separated Slots */}
      <div
        className="divide-y rounded-2xl overflow-hidden"
        style={{
          borderColor: 'var(--border-glass)',
          backgroundColor: 'color-mix(in srgb, var(--bg-input) 70%, transparent)',
        }}
      >
        {slots.map((task, idx) => {
          const slotLabel = `0${idx + 1}`;
          if (!task) {
            return (
              <button
                key={`empty-${idx}`}
                type="button"
                onClick={() => {
                  playSound('click');
                  triggerHaptic('tap');
                  onOpenRitual('priorities');
                }}
                className="w-full flex items-center gap-2.5 sm:gap-3 px-3 sm:px-3.5 py-2.5 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors min-h-[44px]"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <span
                  className="text-[11px] font-mono-num font-semibold w-5 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {slotLabel}
                </span>
                <span
                  className="w-5 h-5 rounded-full border border-dashed flex items-center justify-center shrink-0"
                  style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-muted)' }}
                >
                  <Plus className="w-3 h-3" />
                </span>
                <span className="text-xs sm:text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
                  Pin priority #{idx + 1}
                </span>
              </button>
            );
          }

          const isDone = task.status === 'done';
          const category = categoryMap.get(task.categoryId);
          const block = blockByTask.get(task.id);
          const priorityColor = PRIORITY_META[task.priority].color;

          return (
            <div
              key={task.id}
              className="group flex items-center gap-2 sm:gap-3 px-3 sm:px-3.5 py-2 sm:py-2.5 min-h-[48px] transition-colors hover:bg-black/[0.025] dark:hover:bg-white/[0.035]"
              style={{ borderColor: 'var(--border-glass)' }}
            >
              <span
                className="text-[11px] font-mono-num font-semibold w-5 shrink-0"
                style={{ color: isDone ? 'var(--text-muted)' : 'var(--accent)' }}
              >
                {slotLabel}
              </span>

              <button
                type="button"
                onClick={() => onToggleComplete(task.id)}
                aria-label={isDone ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" complete`}
                className="w-7 h-7 sm:w-6 sm:h-6 -mx-0.5 flex items-center justify-center rounded-full shrink-0"
              >
                <span
                  className="w-4.5 h-4.5 rounded-full border flex items-center justify-center transition-colors"
                  style={{
                    width: '18px',
                    height: '18px',
                    backgroundColor: isDone ? 'var(--accent)' : 'transparent',
                    borderColor: isDone ? 'var(--accent)' : priorityColor,
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {isDone && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playSound('click');
                  triggerHaptic('tap');
                  onSelectTask(task.id);
                }}
                className="flex-1 min-w-0 text-left py-0.5"
              >
                <div
                  className={`text-xs sm:text-sm font-medium truncate ${
                    isDone ? 'line-through opacity-55' : ''
                  }`}
                  style={{ color: 'var(--text-primary)' }}
                >
                  {task.title}
                </div>
                <div
                  className="flex items-center gap-1.5 text-[11px] truncate mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {category && (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: category.color }}
                      />
                      {category.name}
                    </span>
                  )}
                  {block ? (
                    <>
                      {category && <span aria-hidden="true">·</span>}
                      <span
                        className="inline-flex items-center gap-1 font-mono-num whitespace-nowrap"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <Clock className="w-2.5 h-2.5" />
                        {formatMinuteLabel(block.startMinute)} · {formatDurationLabel(block.durationMinutes)}
                      </span>
                    </>
                  ) : (
                    <>
                      {category && <span aria-hidden="true">·</span>}
                      <span className="whitespace-nowrap">Unblocked</span>
                    </>
                  )}
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                {!block && !isDone && (
                  <button
                    type="button"
                    onClick={() => {
                      playSound('click');
                      triggerHaptic('tap');
                      onOpenRitual('schedule');
                    }}
                    className="hidden sm:inline-flex items-center h-7 px-2.5 rounded-full glass-btn text-[11px] font-medium whitespace-nowrap"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Block time
                  </button>
                )}
                {!isDone && (
                  <button
                    type="button"
                    onClick={() => onFocusTask(task.id)}
                    aria-label={`Focus on ${task.title}`}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full glass-btn flex items-center justify-center"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    playSound('click');
                    triggerHaptic('tap');
                    onUnpin(task.id);
                  }}
                  aria-label={`Unpin ${task.title} from Top 3`}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full glass-btn flex items-center justify-center opacity-70 sm:opacity-55 sm:group-hover:opacity-100"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </motion.section>
  );
};
