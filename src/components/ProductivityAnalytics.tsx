import React, { useId, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Check,
  ChevronDown,
  Clock,
  FileDown,
  Flame,
  Target,
  Trophy,
} from 'lucide-react';
import type { Category, Priority, Task } from '../types';
import { dateToISO, todayISO } from '../lib/quickParse';
import { PRIORITY_META } from '../lib/themes';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import { exportSummaryPdf } from '../lib/pdfExport';
import { SlidingPillGroup } from './SlidingPillGroup';

export type FocusDailyLog = Record<string, { sessions: number; minutes: number }>;
type AnalyticsRange = 7 | 14 | 30;

interface DayDatum {
  iso: string;
  label: string;
  fullLabel: string;
  completed: number;
  focusMinutes: number;
  focusSessions: number;
  isToday: boolean;
}

interface ProductivityAnalyticsProps {
  tasks: Task[];
  categories: Category[];
  completionLog: Record<string, number>;
  focusLog: FocusDailyLog;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  compact?: boolean;
}

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 7, label: '7D' },
  { id: 14, label: '14D' },
  { id: 30, label: '30D' },
];

function formatMinutes(total: number): string {
  const rounded = Math.max(0, Math.round(total));
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function shiftISO(baseDate: Date, deltaDays: number): Date {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + deltaDays);
  return d;
}

function computeStreaks(
  completionLog: Record<string, number>,
  focusLog: FocusDailyLog,
  today: string
): { current: number; longest: number; activeDaysTotal: number } {
  const activeDates = new Set<string>();
  for (const [k, v] of Object.entries(completionLog)) {
    if (v > 0 && /^\d{4}-\d{2}-\d{2}$/.test(k)) activeDates.add(k);
  }
  for (const [k, v] of Object.entries(focusLog)) {
    if (v && (v.minutes > 0 || v.sessions > 0) && /^\d{4}-\d{2}-\d{2}$/.test(k)) {
      activeDates.add(k);
    }
  }

  if (activeDates.size === 0) {
    return { current: 0, longest: 0, activeDaysTotal: 0 };
  }

  // Current streak: check ending today, or yesterday if nothing logged yet today
  const now = new Date();
  let cursor = activeDates.has(today) ? now : shiftISO(now, -1);
  let current = 0;
  while (activeDates.has(dateToISO(cursor))) {
    current += 1;
    cursor = shiftISO(cursor, -1);
    if (current > 3650) break;
  }

  // Longest streak across all recorded dates
  const sorted = Array.from(activeDates).sort();
  let longest = 0;
  let run = 0;
  let prevTime: number | null = null;

  for (const iso of sorted) {
    const [y, m, d] = iso.split('-').map(Number);
    const t = Date.UTC(y, m - 1, d);
    if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prevTime = t;
  }

  return { current, longest, activeDaysTotal: activeDates.size };
}

interface CustomTooltipPayloadItem {
  value?: number;
  payload?: DayDatum;
}

const CompletionTooltip: React.FC<{
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0].payload;
  if (!datum) return null;
  return (
    <div
      className="rounded-xl px-3 py-2 border shadow-xl text-xs"
      style={{
        backgroundColor: 'var(--bg-glass-strong)',
        borderColor: 'var(--border-glass-strong)',
        color: 'var(--text-primary)',
        backdropFilter: 'blur(20px)',
      }}
    >
      <div className="font-medium mb-0.5" style={{ color: 'var(--text-secondary)' }}>
        {datum.fullLabel}
      </div>
      <div className="font-mono-num font-semibold text-sm flex items-baseline gap-1.5">
        <span>{datum.completed}</span>
        <span className="text-[11px] font-sans font-normal" style={{ color: 'var(--text-muted)' }}>
          {datum.completed === 1 ? 'task completed' : 'tasks completed'}
        </span>
      </div>
    </div>
  );
};

const FocusTooltip: React.FC<{
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0].payload;
  if (!datum) return null;
  return (
    <div
      className="rounded-xl px-3 py-2 border shadow-xl text-xs"
      style={{
        backgroundColor: 'var(--bg-glass-strong)',
        borderColor: 'var(--border-glass-strong)',
        color: 'var(--text-primary)',
        backdropFilter: 'blur(20px)',
      }}
    >
      <div className="font-medium mb-0.5" style={{ color: 'var(--text-secondary)' }}>
        {datum.fullLabel}
      </div>
      <div className="font-mono-num font-semibold text-sm flex items-baseline gap-1.5">
        <span>{formatMinutes(datum.focusMinutes)}</span>
        <span className="text-[11px] font-sans font-normal" style={{ color: 'var(--text-muted)' }}>
          · {datum.focusSessions} {datum.focusSessions === 1 ? 'session' : 'sessions'}
        </span>
      </div>
    </div>
  );
};

export const ProductivityAnalytics: React.FC<ProductivityAnalyticsProps> = ({
  tasks,
  categories,
  completionLog,
  focusLog,
  collapsible = true,
  defaultExpanded = true,
  compact = false,
}) => {
  const [range, setRange] = useState<AnalyticsRange>(7);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [pdfSaved, setPdfSaved] = useState(false);
  const gradientId = useId().replace(/:/g, '');

  const handleExportPdf = () => {
    try {
      exportSummaryPdf({
        tasks,
        categories,
        completionLog,
        focusLog,
        rangeDays: range,
      });
      playSound('complete');
      triggerHaptic('complete');
      setPdfSaved(true);
      window.setTimeout(() => setPdfSaved(false), 1800);
    } catch {
      playSound('click');
    }
  };

  const today = todayISO();

  const analytics = useMemo(() => {
    const now = new Date();
    const days: DayDatum[] = [];
    let rangeCompleted = 0;
    let rangeFocusMinutes = 0;
    let rangeFocusSessions = 0;
    let activeDaysInRange = 0;

    for (let i = range - 1; i >= 0; i -= 1) {
      const d = shiftISO(now, -i);
      const iso = dateToISO(d);
      const completed = Math.max(0, Number(completionLog[iso] ?? 0));
      const fEntry = focusLog[iso];
      const focusMinutes = Math.max(0, Number(fEntry?.minutes ?? 0));
      const focusSessions = Math.max(0, Number(fEntry?.sessions ?? 0));

      rangeCompleted += completed;
      rangeFocusMinutes += focusMinutes;
      rangeFocusSessions += focusSessions;
      if (completed > 0 || focusMinutes > 0 || focusSessions > 0) {
        activeDaysInRange += 1;
      }

      const label =
        range === 7
          ? d.toLocaleDateString(undefined, { weekday: 'short' })
          : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const fullLabel = d.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });

      days.push({
        iso,
        label,
        fullLabel,
        completed,
        focusMinutes,
        focusSessions,
        isToday: iso === today,
      });
    }

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === 'done').length;
    const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    const streaks = computeStreaks(completionLog, focusLog, today);

    const priorityBreakdown: Array<{
      priority: Priority;
      label: string;
      color: string;
      total: number;
      done: number;
      rate: number;
    }> = (['urgent', 'high', 'medium', 'low'] as Priority[]).map((p) => {
      const bucket = tasks.filter((t) => t.priority === p);
      const done = bucket.filter((t) => t.status === 'done').length;
      return {
        priority: p,
        label: PRIORITY_META[p].label,
        color: PRIORITY_META[p].color,
        total: bucket.length,
        done,
        rate: bucket.length > 0 ? Math.round((done / bucket.length) * 100) : 0,
      };
    });

    const categoryBreakdown = categories
      .map((cat) => {
        const bucket = tasks.filter((t) => t.categoryId === cat.id);
        const done = bucket.filter((t) => t.status === 'done').length;
        return {
          id: cat.id,
          name: cat.name,
          color: cat.color,
          total: bucket.length,
          done,
          rate: bucket.length > 0 ? Math.round((done / bucket.length) * 100) : 0,
        };
      })
      .filter((c) => c.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);

    const hasAnyHistory =
      rangeCompleted > 0 ||
      rangeFocusMinutes > 0 ||
      streaks.activeDaysTotal > 0;

    const hasAnyTasks = totalTasks > 0;

    return {
      days,
      rangeCompleted,
      rangeFocusMinutes,
      rangeFocusSessions,
      activeDaysInRange,
      totalTasks,
      completedTasks,
      completionRate,
      streaks,
      priorityBreakdown,
      categoryBreakdown,
      hasAnyHistory,
      hasAnyTasks,
      avgCompletedPerDay:
        range > 0 ? Math.round((rangeCompleted / range) * 10) / 10 : 0,
      avgFocusPerDay:
        range > 0 ? Math.round(rangeFocusMinutes / range) : 0,
    };
  }, [tasks, categories, completionLog, focusLog, range, today]);

  const xAxisInterval = range === 30 ? 4 : range === 14 ? 2 : 0;

  return (
    <section
      aria-label="Productivity Analytics"
      className={
        compact
          ? 'space-y-4'
          : 'liquid-glass rounded-[24px] p-4 sm:p-5 space-y-5'
      }
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <BarChart3 className="w-4 h-4" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <h2
              className="text-sm sm:text-[15px] font-display font-semibold tracking-tight truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              Productivity Analytics
            </h2>
            <p
              className="text-[11px] truncate"
              style={{ color: 'var(--text-muted)' }}
            >
              Last {range} days · {analytics.streaks.activeDaysTotal}{' '}
              {analytics.streaks.activeDaysTotal === 1 ? 'active day' : 'active days'} logged
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <SlidingPillGroup
            activeId={String(range)}
            className="inline-flex items-center p-0.5 rounded-full border"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-glass)',
            }}
            pillClassName="rounded-full"
            pillStyle={{
              backgroundColor: 'var(--accent)',
            }}
          >
            {RANGE_OPTIONS.map((opt) => {
              const active = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-pill-id={String(opt.id)}
                  onClick={() => {
                    setRange(opt.id);
                    playSound('click');
                    triggerHaptic('select');
                  }}
                  className="relative z-10 px-2.5 py-1 rounded-full text-[11px] font-mono-num font-semibold transition-colors duration-200 active:scale-95"
                  style={{
                    color: active ? 'var(--accent-contrast)' : 'var(--text-muted)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </SlidingPillGroup>

          <button
            type="button"
            onClick={handleExportPdf}
            title={`Export ${range}-day PDF summary report`}
            aria-label={`Export ${range}-day PDF summary report`}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-full glass-btn text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors active:scale-95"
            style={{ color: pdfSaved ? '#10b981' : 'var(--text-primary)' }}
          >
            {pdfSaved ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Saved</span>
              </>
            ) : (
              <>
                <FileDown className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">PDF</span>
              </>
            )}
          </button>

          {collapsible && (
            <button
              type="button"
              onClick={() => {
                setExpanded((v) => !v);
                playSound('click');
                triggerHaptic('tap');
              }}
              aria-expanded={expanded}
              aria-label={expanded ? 'Collapse analytics' : 'Expand analytics'}
              className="w-8 h-8 rounded-full glass-btn flex items-center justify-center transition-transform"
              style={{ color: 'var(--text-secondary)' }}
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${
                  expanded ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {(!collapsible || expanded) && (
          <motion.div
            key="analytics-body"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="space-y-5"
          >
            {/* 4 Key Metrics — Single Hairline-Divided Strip (Zero Nested Card Soup) */}
            <div
              className="grid grid-cols-2 sm:grid-cols-4 border-y divide-y sm:divide-y-0 sm:divide-x"
              style={{
                borderColor: 'var(--border-glass)',
              }}
            >
              {/* Completion Rate */}
              <div
                className="py-3.5 pr-3 sm:px-3.5 sm:first:pl-0 border-r sm:border-r-0"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <div
                  className="flex items-center gap-1.5 text-[11px] font-medium mb-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Target className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span>Completion rate</span>
                </div>
                <div
                  className="text-2xl font-mono-num font-bold tracking-tight leading-none"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {analytics.completionRate}%
                </div>
                <div className="mt-2 h-1 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-input)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${analytics.completionRate}%`,
                      backgroundColor: 'var(--accent)',
                    }}
                  />
                </div>
                <p className="text-[11px] mt-1.5 font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {analytics.completedTasks}/{analytics.totalTasks} tasks done
                </p>
              </div>

              {/* Current Streak */}
              <div
                className="py-3.5 pl-3 sm:px-3.5"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <div
                  className="flex items-center gap-1.5 text-[11px] font-medium mb-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Flame className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  <span>Current streak</span>
                </div>
                <div
                  className="text-2xl font-mono-num font-bold tracking-tight leading-none"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {analytics.streaks.current}
                  <span className="text-xs font-sans font-medium ml-1" style={{ color: 'var(--text-muted)' }}>
                    {analytics.streaks.current === 1 ? 'day' : 'days'}
                  </span>
                </div>
                <p className="text-[11px] mt-2 font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {analytics.activeDaysInRange}/{range} active in {range}d
                </p>
              </div>

              {/* Longest Streak */}
              <div
                className="py-3.5 pr-3 sm:px-3.5 border-r sm:border-r-0"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <div
                  className="flex items-center gap-1.5 text-[11px] font-medium mb-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trophy className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                  <span>Best streak</span>
                </div>
                <div
                  className="text-2xl font-mono-num font-bold tracking-tight leading-none"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {analytics.streaks.longest}
                  <span className="text-xs font-sans font-medium ml-1" style={{ color: 'var(--text-muted)' }}>
                    {analytics.streaks.longest === 1 ? 'day' : 'days'}
                  </span>
                </div>
                <p className="text-[11px] mt-2 font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {analytics.rangeCompleted} done in {range}d
                </p>
              </div>

              {/* Focus Time */}
              <div
                className="py-3.5 pl-3 sm:px-3.5 sm:last:pr-0"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <div
                  className="flex items-center gap-1.5 text-[11px] font-medium mb-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span>Focus time</span>
                </div>
                <div
                  className="text-2xl font-mono-num font-bold tracking-tight leading-none"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {formatMinutes(analytics.rangeFocusMinutes)}
                </div>
                <p className="text-[11px] mt-2 font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {analytics.rangeFocusSessions}{' '}
                  {analytics.rangeFocusSessions === 1 ? 'session' : 'sessions'} · avg {analytics.avgFocusPerDay}m/d
                </p>
              </div>
            </div>

            {/* Subtle Empty History Banner (zero fake data) */}
            {!analytics.hasAnyHistory && (
              <div
                className="rounded-2xl border border-dashed px-4 py-3 text-xs flex items-center justify-between gap-3"
                style={{
                  borderColor: 'var(--border-glass-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>
                  No completion or focus history yet in the last {range} days. Complete a task or run a focus session to populate your charts.
                </span>
              </div>
            )}

            {/* Charts Grid */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {/* Tasks Completed BarChart */}
              <div className="min-w-0 space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3
                    className="text-xs font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Tasks completed
                  </h3>
                  <span
                    className="text-[11px] font-mono-num"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {analytics.rangeCompleted} total · {analytics.avgCompletedPerDay}/day
                  </span>
                </div>
                <div className="w-full h-[196px] min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analytics.days}
                      margin={{ top: 8, right: 6, left: -24, bottom: 2 }}
                    >
                      <CartesianGrid
                        vertical={false}
                        strokeDasharray="3 3"
                        stroke="var(--border-glass)"
                      />
                      <XAxis
                        dataKey="label"
                        interval={xAxisInterval}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                        dy={4}
                      />
                      <YAxis
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                        width={42}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--accent-soft)', opacity: 0.45 }}
                        content={<CompletionTooltip />}
                      />
                      <Bar
                        dataKey="completed"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={range === 7 ? 32 : range === 14 ? 20 : 12}
                        isAnimationActive={false}
                      >
                        {analytics.days.map((entry) => (
                          <Cell
                            key={entry.iso}
                            fill="var(--accent)"
                            fillOpacity={
                              entry.completed === 0 ? 0.15 : entry.isToday ? 1 : 0.72
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Focus Time AreaChart */}
              <div className="min-w-0 space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3
                    className="text-xs font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Focus time
                  </h3>
                  <span
                    className="text-[11px] font-mono-num"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {formatMinutes(analytics.rangeFocusMinutes)} · {analytics.rangeFocusSessions} sessions
                  </span>
                </div>
                <div className="w-full h-[196px] min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={analytics.days}
                      margin={{ top: 8, right: 6, left: -24, bottom: 2 }}
                    >
                      <defs>
                        <linearGradient id={`focusGrad-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.38} />
                          <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        vertical={false}
                        strokeDasharray="3 3"
                        stroke="var(--border-glass)"
                      />
                      <XAxis
                        dataKey="label"
                        interval={xAxisInterval}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                        dy={4}
                      />
                      <YAxis
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                        tickFormatter={(v) => `${v}m`}
                        width={42}
                      />
                      <Tooltip
                        cursor={{ stroke: 'var(--border-glass-strong)', strokeWidth: 1 }}
                        content={<FocusTooltip />}
                      />
                      <Area
                        type="monotone"
                        dataKey="focusMinutes"
                        stroke="var(--accent)"
                        strokeWidth={2}
                        fill={`url(#focusGrad-${gradientId})`}
                        activeDot={{ r: 4, fill: 'var(--accent)', strokeWidth: 0 }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Priority & Category Breakdown (only when tasks exist) */}
            {analytics.hasAnyTasks && (
              <div
                className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                <div className="space-y-2.5">
                  <h3
                    className="text-xs font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    By priority
                  </h3>
                  <div className="space-y-2">
                    {analytics.priorityBreakdown.map((item) => (
                      <div key={item.priority} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                            {item.label}
                          </span>
                          <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {item.done}/{item.total} · {item.rate}%
                          </span>
                        </div>
                        <div
                          className="h-1.5 w-full rounded-full overflow-hidden"
                          style={{ backgroundColor: 'var(--bg-input)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${item.rate}%`,
                              backgroundColor: item.color,
                              opacity: item.total === 0 ? 0.2 : 0.9,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {analytics.categoryBreakdown.length > 0 && (
                  <div className="space-y-2.5">
                    <h3
                      className="text-xs font-semibold uppercase tracking-[0.08em]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      By list
                    </h3>
                    <div className="space-y-2">
                      {analytics.categoryBreakdown.map((item) => (
                        <div key={item.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="inline-flex items-center gap-2 font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="truncate">{item.name}</span>
                            </span>
                            <span className="font-mono-num text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                              {item.done}/{item.total} · {item.rate}%
                            </span>
                          </div>
                          <div
                            className="h-1.5 w-full rounded-full overflow-hidden"
                            style={{ backgroundColor: 'var(--bg-input)' }}
                          >
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${item.rate}%`,
                                backgroundColor: item.color,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
