import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, Flame, Play } from 'lucide-react';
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

const FLOW_EASE = [0.16, 1, 0.3, 1] as const;

const FLOW_SPRING = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 30,
  mass: 0.9,
};

const CLEAN_SURFACE_STYLES = `
  .cos17-hero-root,
  .cos17-hero-root * {
    -webkit-tap-highlight-color: transparent;
  }

  .cos17-hero-surface {
    position: relative;
    overflow: hidden;
    isolation: isolate;
    box-shadow:
      inset 0 1px 0 0 color-mix(in srgb, white 20%, transparent),
      inset 0 -1px 0 0 color-mix(in srgb, var(--border-glass) 60%, transparent),
      0 14px 36px -18px color-mix(in srgb, black 22%, transparent),
      0 2px 8px -2px color-mix(in srgb, black 10%, transparent);
  }

  .cos17-hero-surface::before,
  .cos17-hero-surface::after {
    content: none !important;
    display: none !important;
    opacity: 0 !important;
    background: none !important;
    animation: none !important;
  }

  .cos17-tap-clean {
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    box-shadow: none !important;
    filter: none !important;
  }

  .cos17-tap-clean:hover,
  .cos17-tap-clean:active {
    box-shadow: none !important;
    filter: none !important;
  }

  .cos17-tap-clean:focus:not(:focus-visible) {
    outline: none;
  }

  .cos17-tap-clean:focus-visible {
    outline: 1.5px solid color-mix(in srgb, var(--accent) 55%, transparent);
    outline-offset: 2px;
  }

  .cos17-tap-clean::before,
  .cos17-tap-clean::after {
    content: none !important;
    display: none !important;
    opacity: 0 !important;
    background: none !important;
    animation: none !important;
  }

  .cos17-focus-btn {
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    position: relative;
    overflow: hidden;
    box-shadow:
      inset 0 1px 0 0 color-mix(in srgb, white 28%, transparent),
      0 1px 3px 0 color-mix(in srgb, black 14%, transparent) !important;
    transition: opacity 0.18s ease, filter 0.18s ease !important;
  }

  .cos17-focus-btn::before,
  .cos17-focus-btn::after {
    content: none !important;
    display: none !important;
    opacity: 0 !important;
    background: none !important;
    animation: none !important;
  }

  .cos17-focus-btn:hover {
    filter: brightness(1.04);
  }

  .cos17-focus-btn:active {
    filter: none !important;
    box-shadow: inset 0 1px 0 0 color-mix(in srgb, white 18%, transparent) !important;
  }

  .cos17-focus-btn:focus:not(:focus-visible) {
    outline: none;
  }

  .cos17-focus-btn:focus-visible {
    outline: 1.5px solid color-mix(in srgb, var(--accent) 65%, transparent);
    outline-offset: 2px;
  }

  .cos17-no-scrollbar::-webkit-scrollbar {
    display: none;
  }

  .cos17-no-scrollbar {
    -ms-overflow-style: none;
    scrollbar-width: none;
  }
`;

function getGreeting(hour: number): string {
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const HomeHero: React.FC<HomeHeroProps> = ({
  scope,
  tasks,
  completionLog,
  onSelectScope,
  onSelectTask,
  onFocusTask,
}) => {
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

    const spotlight =
      [...active].sort((a, b) => {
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

    return {
      total,
      done,
      activeCount: active.length,
      dueToday,
      overdue,
      urgent,
      progress,
      spotlight,
    };
  }, [tasks, today]);

  const weekly = useMemo(() => {
    const days: Array<{
      iso: string;
      label: string;
      labelFull: string;
      count: number;
      isToday: boolean;
    }> = [];
    const now = new Date();
    const todayStr = dateToISO(now);

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const iso = dateToISO(d);
      days.push({
        iso,
        label: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
        labelFull: d.toLocaleDateString(undefined, { weekday: 'short' }),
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

  const scopeTabs: Array<{
    key: FilterScope;
    label: string;
    count: number;
    hasAlert: boolean;
  }> = [
    { key: 'today', label: 'today', count: metrics.dueToday, hasAlert: metrics.dueToday > 0 },
    { key: 'urgent', label: 'urgent', count: metrics.urgent, hasAlert: metrics.urgent > 0 },
    { key: 'all', label: 'open', count: metrics.activeCount, hasAlert: false },
  ];

  const spotlightDue = metrics.spotlight ? formatDueDate(metrics.spotlight.dueDate) : null;
  const pct = Math.round(metrics.progress * 100);

  return (
    <div className="cos17-hero-root space-y-3.5 pt-1">
      <style>{CLEAN_SURFACE_STYLES}</style>

      {/* Editorial Header + Streak Pill */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: FLOW_EASE }}
        className="flex items-end justify-between gap-3"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor:
                  metrics.activeCount === 0 && metrics.total > 0
                    ? 'var(--accent)'
                    : 'color-mix(in srgb, var(--accent) 75%, transparent)',
              }}
              aria-hidden="true"
            />
            <p
              className="text-[11px] font-medium uppercase tracking-[0.14em]"
              style={{ color: 'var(--text-muted)' }}
            >
              {dateLabel}
            </p>
          </div>
          <h1
            className="text-[26px] sm:text-[38px] leading-[1.08] font-display font-bold tracking-[-0.04em]"
            style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
          >
            {greeting}
          </h1>
        </div>

        <div
          className="hidden sm:inline-flex items-center gap-2 h-8 px-3.5 rounded-full border text-[11px] font-mono-num whitespace-nowrap shrink-0 mb-1"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--text-primary) 4.5%, transparent)',
            borderColor: 'color-mix(in srgb, var(--border-glass-strong) 72%, transparent)',
            color: 'var(--text-secondary)',
            boxShadow: 'inset 0 1px 0 0 color-mix(in srgb, white 18%, transparent)',
            backdropFilter: 'blur(14px)',
          }}
        >
          <Flame
            className="w-3.5 h-3.5 shrink-0"
            style={{
              color: weekly.streak > 0 ? 'var(--accent)' : 'var(--text-muted)',
              fill: weekly.streak > 0 ? 'color-mix(in srgb, var(--accent) 22%, transparent)' : 'none',
            }}
          />
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {weekly.streak}d
          </span>
          <span style={{ color: 'var(--text-muted)' }}>streak</span>
          <span
            className="w-1 h-1 rounded-full"
            style={{ backgroundColor: 'color-mix(in srgb, var(--text-muted) 45%, transparent)' }}
            aria-hidden="true"
          />
          <span>{weekly.weekTotal} this week</span>
        </div>
      </motion.div>

      {/* Primary Hero Surface (no radial glow blobs, crisp rim bevel) */}
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.42, ease: FLOW_EASE }}
        className="liquid-glass cos17-hero-surface rounded-[24px] sm:rounded-[32px] p-3.5 sm:p-6"
      >
        <div
          className="pointer-events-none absolute inset-x-8 top-0 h-px"
          style={{
            background:
              'linear-gradient(90deg, transparent, color-mix(in srgb, white 32%, transparent), transparent)',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-stretch justify-between gap-3.5 sm:gap-6">
          {/* Left: Completion + Progress + Single-Row Mobile Metrics */}
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-3 sm:gap-4">
            <div className="space-y-2.5 sm:space-y-3">
              <div className="flex items-end justify-between gap-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <motion.span
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.36, delay: 0.04, ease: FLOW_EASE }}
                    className="text-[36px] sm:text-[46px] leading-none font-bold font-mono-num tracking-tight shrink-0"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {pct}
                    <span
                      className="text-[20px] sm:text-[26px] font-semibold ml-0.5 align-top"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      %
                    </span>
                  </motion.span>

                  <span
                    className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-medium whitespace-nowrap truncate border"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--text-primary) 4%, transparent)',
                      borderColor: 'color-mix(in srgb, var(--border-glass) 85%, transparent)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {metrics.total === 0
                      ? 'Ready to begin'
                      : metrics.activeCount === 0
                      ? 'All caught up'
                      : `${metrics.done} of ${metrics.total} done`}
                  </span>
                </div>

                <span
                  className="sm:hidden inline-flex items-center gap-1 h-7 px-2.5 rounded-full border text-[11px] font-mono-num whitespace-nowrap shrink-0"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--text-primary) 4%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--border-glass) 85%, transparent)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Flame
                    className="w-3 h-3"
                    style={{
                      color: weekly.streak > 0 ? 'var(--accent)' : 'var(--text-muted)',
                      fill:
                        weekly.streak > 0
                          ? 'color-mix(in srgb, var(--accent) 22%, transparent)'
                          : 'none',
                    }}
                  />
                  {weekly.streak}d
                </span>
              </div>

              {/* Optical Progress Bar */}
              <div
                className="relative w-full h-[7px] sm:h-[8px] rounded-full overflow-hidden"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--border-glass-strong) 55%, transparent)',
                  boxShadow: 'inset 0 1px 2px color-mix(in srgb, black 12%, transparent)',
                }}
                role="progressbar"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Workspace completion progress"
              >
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: metrics.progress }}
                  transition={{ duration: 0.62, delay: 0.06, ease: FLOW_EASE }}
                  className="relative h-full w-full origin-left rounded-full"
                  style={{
                    background:
                      'linear-gradient(90deg, color-mix(in srgb, var(--accent) 82%, transparent) 0%, var(--accent) 60%, color-mix(in srgb, var(--accent) 88%, white 24%) 100%)',
                    boxShadow: 'inset 0 1px 0 color-mix(in srgb, white 35%, transparent)',
                  }}
                />
              </div>
            </div>

            {/* Single-Row Mobile Metric Rail + Overdue Pill */}
            <div className="cos17-no-scrollbar flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 sm:pb-0 sm:overflow-visible">
              <div
                className="inline-flex items-center p-0.5 sm:p-1 rounded-full border gap-0.5 shrink-0"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--text-primary) 4%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--border-glass) 90%, transparent)',
                  boxShadow: 'inset 0 1px 2px color-mix(in srgb, black 6%, transparent)',
                }}
                role="group"
                aria-label="Quick scope filters"
              >
                {scopeTabs.map((tab) => {
                  const isActive = scope === tab.key;
                  return (
                    <motion.button
                      key={tab.key}
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      transition={FLOW_SPRING}
                      aria-pressed={isActive}
                      onClick={() => {
                        onSelectScope(tab.key);
                        playSound('click');
                        triggerHaptic('select');
                      }}
                      className="cos17-tap-clean relative h-7 px-2 sm:px-3 rounded-full text-[11px] sm:text-xs inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer"
                      style={{
                        color: isActive
                          ? 'var(--text-primary)'
                          : tab.hasAlert
                          ? 'var(--text-secondary)'
                          : 'var(--text-muted)',
                        fontWeight: isActive ? 600 : 500,
                      }}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="home-hero-scope-capsule"
                          transition={FLOW_SPRING}
                          className="absolute inset-0 rounded-full border z-0"
                          style={{
                            backgroundColor:
                              'color-mix(in srgb, var(--text-primary) 9%, transparent)',
                            borderColor:
                              'color-mix(in srgb, var(--border-glass-strong) 85%, transparent)',
                            boxShadow:
                              'inset 0 1px 0 0 color-mix(in srgb, white 24%, transparent)',
                          }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className="relative z-10 font-mono-num font-semibold"
                        style={{
                          color:
                            isActive || tab.hasAlert ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        {tab.count}
                      </span>
                      <span className="relative z-10">{tab.label}</span>
                    </motion.button>
                  );
                })}
              </div>

              <span
                className="inline-flex items-center gap-1 h-7 px-2 sm:px-2.5 rounded-full text-[11px] sm:text-xs whitespace-nowrap border shrink-0"
                style={{
                  backgroundColor:
                    metrics.overdue > 0
                      ? 'color-mix(in srgb, #e5484d 10%, transparent)'
                      : 'transparent',
                  borderColor:
                    metrics.overdue > 0
                      ? 'color-mix(in srgb, #e5484d 26%, transparent)'
                      : 'color-mix(in srgb, var(--border-glass) 70%, transparent)',
                  color: metrics.overdue > 0 ? '#e5484d' : 'var(--text-muted)',
                }}
              >
                <span className="font-mono-num font-semibold">{metrics.overdue}</span>
                <span>overdue</span>
              </span>
            </div>
          </div>

          {/* Right: 7-Day Capsule Deck */}
          <div
            className="w-full sm:w-[214px] shrink-0 rounded-[18px] sm:rounded-[22px] border p-3 sm:p-3.5 flex flex-col justify-between"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--text-primary) 3.5%, transparent)',
              borderColor: 'color-mix(in srgb, var(--border-glass) 90%, transparent)',
              boxShadow: 'inset 0 1px 0 0 color-mix(in srgb, white 16%, transparent)',
            }}
          >
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-[11px] font-medium tracking-[0.01em]"
                style={{ color: 'var(--text-muted)' }}
              >
                Last 7 days
              </span>
              <span
                className="text-[11px] font-mono-num font-semibold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {weekly.weekTotal} done
              </span>
            </div>

            <div
              className="grid grid-cols-7 gap-1.5 sm:gap-2 items-end h-[58px] sm:h-[62px]"
              role="img"
              aria-label={`Weekly completions: ${weekly.weekTotal} tasks`}
            >
              {weekly.days.map((day, idx) => {
                const ratio = day.count > 0 ? Math.max(0.24, day.count / weekly.maxCount) : 0;
                return (
                  <div
                    key={day.iso}
                    className="flex flex-col items-center gap-1.5 h-full justify-end"
                    title={`${day.labelFull} (${day.iso}): ${day.count} completed`}
                  >
                    <div
                      className="w-3 sm:w-3.5 h-9 sm:h-10 flex items-end rounded-full overflow-hidden"
                      style={{
                        backgroundColor:
                          'color-mix(in srgb, var(--border-glass-strong) 42%, transparent)',
                        boxShadow: 'inset 0 1px 2px color-mix(in srgb, black 8%, transparent)',
                      }}
                    >
                      {day.count > 0 && (
                        <motion.div
                          initial={{ scaleY: 0 }}
                          animate={{ scaleY: ratio }}
                          transition={{
                            duration: 0.52,
                            delay: 0.08 + idx * 0.04,
                            ease: FLOW_EASE,
                          }}
                          className="w-full h-full rounded-full origin-bottom"
                          style={{
                            background: day.isToday
                              ? 'linear-gradient(180deg, color-mix(in srgb, var(--accent) 88%, white 22%) 0%, var(--accent) 100%)'
                              : 'linear-gradient(180deg, color-mix(in srgb, var(--text-primary) 58%, transparent) 0%, color-mix(in srgb, var(--text-primary) 34%, transparent) 100%)',
                          }}
                        />
                      )}
                    </div>

                    <div className="flex flex-col items-center gap-0.5">
                      <span
                        className="text-[10px] font-mono-num leading-none"
                        style={{
                          color: day.isToday ? 'var(--text-primary)' : 'var(--text-muted)',
                          fontWeight: day.isToday ? 700 : 500,
                        }}
                      >
                        {day.label}
                      </span>
                      <span
                        className="w-1 h-1 rounded-full"
                        style={{
                          backgroundColor: day.isToday ? 'var(--accent)' : 'transparent',
                        }}
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Next Focus Dock */}
        {metrics.spotlight && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.34, delay: 0.14, ease: FLOW_EASE }}
            className="relative z-10 mt-3.5 sm:mt-5 p-2 pl-2.5 sm:p-3 sm:pl-4 rounded-[16px] sm:rounded-[20px] border flex items-center justify-between gap-2 sm:gap-3"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--text-primary) 4%, transparent)',
              borderColor: 'color-mix(in srgb, var(--border-glass) 95%, transparent)',
              boxShadow: 'inset 0 1px 0 0 color-mix(in srgb, white 16%, transparent)',
            }}
          >
            <motion.button
              type="button"
              whileTap={{ scale: 0.988 }}
              transition={FLOW_SPRING}
              onClick={() => {
                playSound('click');
                triggerHaptic('tap');
                onSelectTask(metrics.spotlight!.id);
              }}
              className="cos17-tap-clean group flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
            >
              <span
                className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.1em] px-1.5 sm:px-2 py-0.5 rounded-full shrink-0 border"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--text-primary) 5%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--border-glass) 85%, transparent)',
                  color: 'var(--text-muted)',
                }}
              >
                Next
              </span>
              <span
                className="text-[13px] sm:text-sm font-medium truncate group-hover:underline underline-offset-4"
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
                className="w-3.5 h-3.5 shrink-0 opacity-0 group-hover:opacity-75 group-hover:translate-x-[1px] group-hover:-translate-y-[1px] transition-all hidden sm:block"
                style={{ color: 'var(--text-muted)' }}
              />
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              transition={FLOW_SPRING}
              onClick={() => {
                playSound('click');
                triggerHaptic('tap');
                onFocusTask(metrics.spotlight!.id);
              }}
              className="cos17-focus-btn inline-flex items-center gap-1 sm:gap-1.5 h-8 sm:h-9 px-3 sm:px-4 rounded-full glass-btn-accent text-[11px] sm:text-xs font-semibold shrink-0 cursor-pointer"
            >
              <Play className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-current" />
              Focus
            </motion.button>
          </motion.div>
        )}
      </motion.div>
    </div>
  );
};