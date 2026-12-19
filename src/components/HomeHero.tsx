import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, Flame, Play, Trash2 } from 'lucide-react';
import type { FilterScope, Task } from '../types';
import { dateToISO, formatDueDate, todayISO } from '../lib/quickParse';
import { PRIORITY_META } from '../lib/themes';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface HomeHeroProps {
  scope: FilterScope;
  scopeTitle: string;
  filteredCount: number;
  tasks: Task[];
  completionLog: Record<string, number>;
  completedInScope: number;
  onSelectScope: (scope: FilterScope) => void;
  onSelectTask: (taskId: string) => void;
  onFocusTask: (taskId: string) => void;
  onClearCompleted: () => void;
}

function getGreeting(hour: number): string {
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const HomeHero: React.FC<HomeHeroProps> = ({
  scope,
  scopeTitle,
  filteredCount,
  tasks,
  completionLog,
  completedInScope,
  onSelectScope,
  onSelectTask,
  onFocusTask,
  onClearCompleted,
}) => {
  const isHome = scope === 'all';
  const today = todayISO();

  const dateLabel = useMemo(() => {
    const now = new Date();
    return now.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }, []);

  const greeting = useMemo(() => getGreeting(new Date().getHours()), []);

  const metrics = useMemo(() => {
    const total = tasks.length;
    const done = tasks.filter((t) => t.status === 'done').length;
    const active = tasks.filter((t) => t.status !== 'done');
    const dueToday = active.filter((t) => t.dueDate === today).length;
    const overdue = active.filter((t) => t.dueDate && t.dueDate < today).length;
    const urgent = active.filter((t) => t.priority === 'urgent').length;
    const progress = total > 0 ? done / total : 0;

    // Pick the single highest-impact task to spotlight
    const spotlight = [...active].sort((a, b) => {
      const aOverdue = a.dueDate && a.dueDate < today ? 0 : 1;
      const bOverdue = b.dueDate && b.dueDate < today ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      const aToday = a.dueDate === today ? 0 : 1;
      const bToday = b.dueDate === today ? 0 : 1;
      if (aToday !== bToday) return aToday - bToday;
      const pDiff = PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank;
      if (pDiff !== 0) return pDiff;
      return a.order - b.order;
    })[0] ?? null;

    return { total, done, activeCount: active.length, dueToday, overdue, urgent, progress, spotlight };
  }, [tasks, today]);

  const weekly = useMemo(() => {
    const days: Array<{ iso: string; label: string; count: number; isToday: boolean }> = [];
    const now = new Date();
    const todayStr = dateToISO(now);

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const iso = dateToISO(d);
      days.push({
        iso,
        label: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
        count: completionLog[iso] || 0,
        isToday: iso === todayStr,
      });
    }

    const weekTotal = days.reduce((sum, d) => sum + d.count, 0);
    const maxCount = Math.max(1, ...days.map((d) => d.count));

    let streak = 0;
    const cursor = new Date(now);
    if ((completionLog[dateToISO(cursor)] || 0) === 0) {
      cursor.setDate(cursor.getDate() - 1);
    }
    for (let i = 0; i < 365; i++) {
      const iso = dateToISO(cursor);
      if ((completionLog[iso] || 0) > 0) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }

    return { days, weekTotal, maxCount, streak };
  }, [completionLog]);

  if (!isHome) {
    return (
      <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] mb-1" style={{ color: 'var(--text-muted)' }}>
            {dateLabel}
          </p>
          <div className="flex items-baseline gap-3">
            <h1
              className="text-[28px] sm:text-[34px] leading-tight font-display font-bold tracking-tight truncate"
              style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
            >
              {scopeTitle}
            </h1>
            <span className="text-sm font-mono-num whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              {filteredCount} {filteredCount === 1 ? 'task' : 'tasks'}
            </span>
          </div>
        </div>

        {scope === 'completed' && completedInScope > 0 && (
          <button
            type="button"
            onClick={onClearCompleted}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear all ({completedInScope})
          </button>
        )}
      </div>
    );
  }

  const spotlightDue = metrics.spotlight ? formatDueDate(metrics.spotlight.dueDate) : null;
  const pct = Math.round(metrics.progress * 100);

  return (
    <div className="space-y-4 pt-1">
      {/* Editorial Greeting */}
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p
            className="text-[11px] font-medium uppercase tracking-[0.12em] mb-1"
            style={{ color: 'var(--text-muted)' }}
          >
            {dateLabel}
          </p>
          <h1
            className="text-[28px] sm:text-[36px] leading-[1.08] font-display font-bold tracking-[-0.035em]"
            style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
          >
            {greeting}
          </h1>
        </div>

        <span
          className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono-num pb-1.5 whitespace-nowrap"
          style={{ color: 'var(--text-muted)' }}
        >
          <Flame className="w-3.5 h-3.5" style={{ color: weekly.streak > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }} />
          {weekly.streak}d streak · {weekly.weekTotal} this week
        </span>
      </div>

      {/* Single Primary Hero Overview Surface (1 elevation level, zero nested cards) */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="liquid-glass rounded-[26px] p-5 sm:p-6 specular-surface"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          {/* Left: Headline Progress & Interactive Metrics */}
          <div className="flex-1 min-w-0 space-y-3.5">
            <div className="flex items-baseline justify-between sm:justify-start gap-3">
              <div className="flex items-baseline gap-2.5">
                <span
                  className="text-[32px] sm:text-[40px] leading-none font-display font-bold font-mono-num tracking-[-0.04em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {pct}%
                </span>
                <span className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {metrics.total === 0
                    ? 'Ready to begin'
                    : metrics.activeCount === 0
                    ? 'All caught up'
                    : `${metrics.done} of ${metrics.total} done`}
                </span>
              </div>
              <span
                className="sm:hidden inline-flex items-center gap-1 text-[11px] font-mono-num whitespace-nowrap"
                style={{ color: 'var(--text-muted)' }}
              >
                <Flame className="w-3 h-3" style={{ color: weekly.streak > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }} />
                {weekly.streak}d
              </span>
            </div>

            {/* Slim Architectural Hairline Progress Bar */}
            <div
              className="w-full h-[3px] rounded-full overflow-hidden"
              style={{ backgroundColor: 'color-mix(in srgb, var(--border-glass-strong) 80%, transparent)' }}
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Workspace completion progress"
            >
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: metrics.progress }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                className="h-full w-full origin-left rounded-full"
                style={{ backgroundColor: 'var(--accent)' }}
              />
            </div>

            {/* Unboxed Inline Summary Row */}
            <div
              className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs"
              style={{ color: 'var(--text-muted)' }}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectScope('today');
                  playSound('click');
                  triggerHaptic('select');
                }}
                className="hover:underline underline-offset-4 transition-colors whitespace-nowrap"
                style={{ color: metrics.dueToday > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                <span className="font-mono-num font-semibold">{metrics.dueToday}</span> today
              </button>
              <span aria-hidden="true">·</span>
              <span
                className="whitespace-nowrap"
                style={{ color: metrics.overdue > 0 ? '#e5484d' : 'var(--text-muted)' }}
              >
                <span className="font-mono-num font-semibold">{metrics.overdue}</span> overdue
              </span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => {
                  onSelectScope('urgent');
                  playSound('click');
                  triggerHaptic('select');
                }}
                className="hover:underline underline-offset-4 transition-colors whitespace-nowrap"
                style={{ color: metrics.urgent > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                <span className="font-mono-num font-semibold">{metrics.urgent}</span> urgent
              </button>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap">
                <span className="font-mono-num font-semibold">{metrics.activeCount}</span> open
              </span>
            </div>
          </div>

          {/* Right: Minimal 7-Day Monochrome Activity Sparkline */}
          <div className="sm:w-[196px] shrink-0 pt-3 sm:pt-0 border-t sm:border-t-0 sm:border-l sm:pl-5" style={{ borderColor: 'var(--border-glass)' }}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Last 7 days
              </span>
              <span className="text-[11px] font-mono-num font-medium" style={{ color: 'var(--text-secondary)' }}>
                {weekly.weekTotal} done
              </span>
            </div>
            <div
              className="grid grid-cols-7 gap-1.5 items-end h-[46px]"
              role="img"
              aria-label={`Weekly completions: ${weekly.weekTotal} tasks`}
            >
              {weekly.days.map((day) => {
                const ratio = day.count > 0 ? Math.max(0.22, day.count / weekly.maxCount) : 0.08;
                return (
                  <div
                    key={day.iso}
                    className="flex flex-col items-center gap-1.5 h-full justify-end"
                    title={`${day.iso}: ${day.count} completed`}
                  >
                    <div
                      className="w-full h-7 flex items-end rounded-[4px] overflow-hidden"
                      style={{ backgroundColor: 'color-mix(in srgb, var(--border-glass) 65%, transparent)' }}
                    >
                      <motion.div
                        initial={{ scaleY: 0 }}
                        animate={{ scaleY: ratio }}
                        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                        className="w-full h-full rounded-[4px] origin-bottom"
                        style={{
                          backgroundColor:
                            day.count > 0
                              ? day.isToday
                                ? 'var(--accent)'
                                : 'color-mix(in srgb, var(--text-primary) 54%, transparent)'
                              : 'transparent',
                        }}
                      />
                    </div>
                    <span
                      className="text-[10px] font-mono-num leading-none"
                      style={{
                        color: day.isToday ? 'var(--text-primary)' : 'var(--text-muted)',
                        fontWeight: day.isToday ? 600 : 400,
                      }}
                    >
                      {day.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Integrated Focus Next Strip (hairline divider, no nested card) */}
        {metrics.spotlight && (
          <div
            className="mt-5 pt-4 border-t flex items-center justify-between gap-3"
            style={{ borderColor: 'var(--border-glass)' }}
          >
            <button
              type="button"
              onClick={() => {
                playSound('click');
                triggerHaptic('tap');
                onSelectTask(metrics.spotlight!.id);
              }}
              className="group flex-1 min-w-0 text-left flex items-center gap-2.5"
            >
              <span
                className="text-[10px] font-semibold uppercase tracking-[0.12em] shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                Next
              </span>
              <span
                className="text-sm font-medium truncate group-hover:underline underline-offset-4"
                style={{ color: 'var(--text-primary)' }}
              >
                {metrics.spotlight.title}
              </span>
              {spotlightDue?.label && (
                <span
                  className="hidden sm:inline text-xs font-mono-num shrink-0"
                  style={{
                    color: spotlightDue.isOverdue
                      ? '#e5484d'
                      : spotlightDue.isToday
                      ? 'var(--text-secondary)'
                      : 'var(--text-muted)',
                  }}
                >
                  · {spotlightDue.isOverdue ? 'Overdue' : spotlightDue.label}
                </span>
              )}
              <ArrowUpRight
                className="w-3.5 h-3.5 shrink-0 opacity-0 group-hover:opacity-70 transition-opacity hidden sm:block"
                style={{ color: 'var(--text-muted)' }}
              />
            </button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => {
                playSound('click');
                triggerHaptic('tap');
                onFocusTask(metrics.spotlight!.id);
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-semibold shrink-0 transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-contrast)',
              }}
            >
              <Play className="w-3 h-3 fill-current" />
              Focus
            </motion.button>
          </div>
        )}
      </motion.div>
    </div>
  );
};
