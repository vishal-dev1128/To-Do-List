import React, { useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  ListTodo,
  Play,
  Plus,
  Repeat,
  Sparkles,
  X,
} from 'lucide-react';
import type { CalendarSubMode, Category, Task, TimeBlock } from '../types';
import { formatDurationLabel, formatMinuteLabel } from '../hooks/useDailyPlan';
import { dateToISO, todayISO, tomorrowISO } from '../lib/quickParse';
import { PRIORITY_META } from '../lib/themes';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import { SlidingPillGroup } from './SlidingPillGroup';

interface CalendarViewProps {
  tasks: Task[];
  allTasks?: Task[];
  categories: Category[];
  selectedId: string | null;
  subMode?: CalendarSubMode;
  onSubModeChange?: (mode: CalendarSubMode) => void;
  topThreeIds?: string[];
  timeBlocks?: TimeBlock[];
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onReschedule: (taskId: string, dueDate: string) => void;
  onQuickAddOnDate: (title: string, dueDate: string) => void;
  onUpsertTimeBlock?: (input: {
    taskId: string;
    date: string;
    startMinute: number;
    durationMinutes?: number;
  }) => void;
  onMoveTimeBlock?: (blockId: string, startMinute: number) => void;
  onResizeTimeBlock?: (blockId: string, durationMinutes: number) => void;
  onRemoveTimeBlock?: (blockId: string) => void;
  onQuickAddAndBlock?: (
    title: string,
    date: string,
    startMinute: number,
    durationMinutes?: number
  ) => void;
  onOpenRitual?: (initialStep?: 'priorities' | 'schedule') => void;
  onFocusTask?: (taskId: string) => void;
  findNextOpenMinute?: (date?: string, preferredStart?: number, durationMinutes?: number) => number;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_START_HOUR = 6;
const DAY_END_HOUR = 22;
const HOUR_HEIGHT = 68;
const DAY_HOURS = Array.from(
  { length: DAY_END_HOUR - DAY_START_HOUR + 1 },
  (_, i) => DAY_START_HOUR + i
);
const DURATION_CYCLE = [30, 45, 60, 90, 120];

function addDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return dateToISO(new Date(y, (m || 1) - 1, (d || 1) + delta));
}

function formatDayHeading(iso: string, today: string, tomorrow: string): { label: string; sub: string } {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const full = dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (iso === today) return { label: 'Today', sub: full };
  if (iso === tomorrow) return { label: 'Tomorrow', sub: full };
  if (iso < today) return { label: full, sub: 'Past' };
  return { label: full, sub: '' };
}

function formatHourAxis(hour24: number): string {
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${h12} ${period}`;
}

interface DraggableChipProps {
  task: Task;
  dragId?: string;
  category?: Category;
  isSelected: boolean;
  compact?: boolean;
  isTopThree?: boolean;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
}

const DraggableTaskChip: React.FC<DraggableChipProps> = ({
  task,
  dragId,
  category,
  isSelected,
  compact = false,
  isTopThree = false,
  onSelect,
  onToggleComplete,
}) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dragId ?? task.id,
    data: { taskId: task.id },
  });
  const done = task.status === 'done';
  const priorityColor = PRIORITY_META[task.priority].color;

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(task.id);
        playSound('click');
        triggerHaptic('select');
      }}
      className={`group flex items-center gap-1.5 rounded-lg border cursor-grab active:cursor-grabbing transition-colors select-none ${
        compact ? 'px-1.5 py-1 text-[11px]' : 'px-2.5 py-2 text-xs'
      } ${isDragging ? 'opacity-30' : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'}`}
      style={{
        backgroundColor: isSelected ? 'var(--accent-soft)' : 'var(--bg-input)',
        borderColor: isSelected ? 'var(--accent-ring)' : 'var(--border-glass)',
        color: 'var(--text-primary)',
      }}
    >
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onToggleComplete(task.id);
        }}
        aria-label={done ? 'Mark incomplete' : 'Mark complete'}
        className="shrink-0 w-3.5 h-3.5 rounded-full border flex items-center justify-center transition-colors"
        style={{
          backgroundColor: done ? 'var(--accent)' : 'transparent',
          borderColor: done ? 'var(--accent)' : priorityColor,
          color: 'var(--accent-contrast)',
        }}
      >
        {done && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
      </button>
      {isTopThree && !compact && (
        <span className="text-[10px] font-mono-num font-bold shrink-0" style={{ color: 'var(--accent)' }}>
          Top 3
        </span>
      )}
      <span className={`truncate flex-1 ${done ? 'line-through opacity-50' : ''}`}>
        {task.title}
      </span>
      {!compact && task.recurrence !== 'none' && (
        <Repeat className="w-3 h-3 shrink-0 opacity-55" style={{ color: 'var(--text-muted)' }} />
      )}
      {!compact && category && (
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: category.color }}
          title={category.name}
        />
      )}
    </div>
  );
};

interface DayCellProps {
  iso: string;
  dayNum: number;
  inMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  tasks: Task[];
  categoryMap: Map<string, Category>;
  selectedId: string | null;
  onSelectDate: (iso: string) => void;
  onSelectTask: (id: string) => void;
  onToggleComplete: (id: string) => void;
}

const CalendarDayCell: React.FC<DayCellProps> = ({
  iso,
  dayNum,
  inMonth,
  isToday,
  isSelected,
  tasks,
  categoryMap,
  selectedId,
  onSelectDate,
  onSelectTask,
  onToggleComplete,
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: `date:${iso}` });
  const visible = tasks.slice(0, 3);
  const extra = tasks.length - visible.length;

  return (
    <div
      ref={setNodeRef}
      onClick={() => {
        onSelectDate(iso);
        playSound('click');
        triggerHaptic('select');
      }}
      className={`min-h-[76px] sm:min-h-[108px] p-1.5 sm:p-2 rounded-2xl border flex flex-col gap-1 transition-colors cursor-pointer specular-surface luminous-tilt ${
        inMonth ? '' : 'opacity-40'
      }`}
      style={{
        backgroundColor: isOver
          ? 'var(--accent-soft)'
          : isSelected
          ? 'color-mix(in srgb, var(--accent) 8%, var(--bg-glass))'
          : 'var(--bg-glass)',
        borderColor: isOver
          ? 'var(--accent)'
          : isSelected
          ? 'var(--accent-ring)'
          : 'var(--border-glass)',
      }}
    >
      <div className="flex items-center justify-between">
        <span
          className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-mono-num ${
            isToday ? 'font-bold' : 'font-medium'
          }`}
          style={{
            backgroundColor: isToday ? 'var(--accent)' : 'transparent',
            color: isToday ? 'var(--accent-contrast)' : 'var(--text-secondary)',
          }}
        >
          {dayNum}
        </span>
        {tasks.length > 0 && (
          <span className="text-[10px] font-mono-num sm:hidden" style={{ color: 'var(--text-muted)' }}>
            {tasks.length}
          </span>
        )}
      </div>

      {/* Desktop task chips */}
      <div className="hidden sm:flex flex-col gap-1 min-w-0 flex-1">
        {visible.map((task) => (
          <DraggableTaskChip
            key={task.id}
            task={task}
            category={categoryMap.get(task.categoryId)}
            isSelected={selectedId === task.id}
            compact
            onSelect={onSelectTask}
            onToggleComplete={onToggleComplete}
          />
        ))}
        {extra > 0 && (
          <span className="text-[10px] font-mono-num px-1" style={{ color: 'var(--text-muted)' }}>
            +{extra} more
          </span>
        )}
      </div>

      {/* Mobile indicator dots */}
      {tasks.length > 0 && (
        <div className="flex sm:hidden flex-wrap gap-1 mt-auto pt-1">
          {tasks.slice(0, 4).map((t) => (
            <span
              key={t.id}
              className="w-1.5 h-1.5 rounded-full"
              style={{
                backgroundColor:
                  t.status === 'done' ? 'var(--text-muted)' : PRIORITY_META[t.priority].color,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

interface DroppableBucketProps {
  id: string;
  children: React.ReactNode;
  className?: string;
}

const DroppableBucket: React.FC<DroppableBucketProps> = ({ id, children, className = '' }) => {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`transition-colors rounded-2xl ${className}`}
      style={{
        outline: isOver ? '1.5px solid var(--accent)' : 'none',
        backgroundColor: isOver ? 'var(--accent-soft)' : undefined,
      }}
    >
      {children}
    </div>
  );
};

interface HourSlotRowProps {
  hour: number;
  onTapEmpty: (minute: number) => void;
}

const HourSlotRow: React.FC<HourSlotRowProps> = ({ hour, onTapEmpty }) => {
  const minute = hour * 60;
  const { setNodeRef, isOver } = useDroppable({ id: `slot:${minute}` });

  return (
    <div
      ref={setNodeRef}
      onClick={() => onTapEmpty(minute)}
      className="group relative flex items-start border-t cursor-pointer transition-colors"
      style={{
        height: `${HOUR_HEIGHT}px`,
        borderColor: 'var(--border-glass)',
        backgroundColor: isOver ? 'var(--accent-soft)' : 'transparent',
      }}
    >
      <span
        className="w-14 sm:w-16 shrink-0 -mt-2 pr-2.5 text-right text-[11px] font-mono-num select-none"
        style={{ color: 'var(--text-muted)' }}
      >
        {formatHourAxis(hour)}
      </span>
      <div className="flex-1 h-full border-l relative" style={{ borderColor: 'var(--border-glass)' }}>
        <div
          className="absolute inset-x-0 top-1/2 border-t border-dashed opacity-35 pointer-events-none"
          style={{ borderColor: 'var(--border-glass)' }}
        />
        <span
          className="hidden sm:inline-flex items-center gap-1 absolute right-3 top-2 text-[11px] opacity-0 group-hover:opacity-75 transition-opacity pointer-events-none"
          style={{ color: 'var(--text-muted)' }}
        >
          <Plus className="w-3 h-3" />
          Schedule {formatHourAxis(hour)}
        </span>
      </div>
    </div>
  );
};

interface PositionedBlockCardProps {
  block: TimeBlock;
  task: Task;
  category?: Category;
  isTopThree: boolean;
  isSelected: boolean;
  colIndex: number;
  colCount: number;
  onSelect: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onMove: (blockId: string, nextStart: number) => void;
  onResize: (blockId: string, nextDuration: number) => void;
  onRemove: (blockId: string) => void;
  onFocus?: (taskId: string) => void;
}

const PositionedBlockCard: React.FC<PositionedBlockCardProps> = ({
  block,
  task,
  category,
  isTopThree,
  isSelected,
  colIndex,
  colCount,
  onSelect,
  onToggleComplete,
  onMove,
  onResize,
  onRemove,
  onFocus,
}) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `block:${block.id}`,
    data: { blockId: block.id, taskId: task.id },
  });

  const topPx = ((block.startMinute - DAY_START_HOUR * 60) / 60) * HOUR_HEIGHT;
  const heightPx = Math.max(46, (block.durationMinutes / 60) * HOUR_HEIGHT - 4);
  const done = task.status === 'done';
  const accentColor = category?.color || PRIORITY_META[task.priority].color;
  const widthPct = 100 / Math.max(1, colCount);
  const leftPct = colIndex * widthPct;

  const cycleDuration = () => {
    const idx = DURATION_CYCLE.indexOf(block.durationMinutes);
    const next =
      idx !== -1
        ? DURATION_CYCLE[(idx + 1) % DURATION_CYCLE.length]
        : 60;
    onResize(block.id, next);
    playSound('click');
    triggerHaptic('select');
  };

  return (
    <div
      ref={setNodeRef}
      style={{
        top: `${topPx + 2}px`,
        height: `${heightPx}px`,
        left: `calc(${leftPct}% + 4px)`,
        width: `calc(${widthPct}% - 8px)`,
        opacity: isDragging ? 0.32 : 1,
        backgroundColor: isSelected
          ? 'var(--accent-soft)'
          : 'color-mix(in srgb, var(--bg-glass) 88%, var(--accent-soft))',
        borderColor: isSelected ? 'var(--accent-ring)' : 'var(--border-glass-strong)',
        backdropFilter: 'blur(18px) saturate(140%)',
        WebkitBackdropFilter: 'blur(18px) saturate(140%)',
      }}
      className="absolute z-10 rounded-2xl border shadow-sm overflow-hidden flex items-stretch transition-[background-color,border-color] select-none"
    >
      {/* Left accent stripe */}
      <span
        className="w-1 shrink-0"
        style={{ backgroundColor: done ? 'var(--text-muted)' : accentColor }}
      />

      <div className="flex-1 min-w-0 px-2.5 py-1.5 flex items-start justify-between gap-2">
        <div
          {...attributes}
          {...listeners}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(task.id);
            playSound('click');
            triggerHaptic('select');
          }}
          className="flex-1 min-w-0 flex items-start gap-2 cursor-grab active:cursor-grabbing"
        >
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleComplete(task.id);
            }}
            aria-label={done ? 'Mark incomplete' : 'Mark complete'}
            className="mt-0.5 shrink-0 w-4 h-4 rounded-full border flex items-center justify-center transition-colors"
            style={{
              backgroundColor: done ? 'var(--accent)' : 'transparent',
              borderColor: done ? 'var(--accent)' : PRIORITY_META[task.priority].color,
              color: 'var(--accent-contrast)',
            }}
          >
            {done && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
          </button>

          <div className="min-w-0 flex-1">
            <div
              className={`text-xs sm:text-[13px] font-semibold truncate ${
                done ? 'line-through opacity-55' : ''
              }`}
              style={{ color: 'var(--text-primary)' }}
            >
              {task.title}
            </div>
            <div
              className="flex items-center gap-1.5 text-[10.5px] font-mono-num truncate"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>
                {formatMinuteLabel(block.startMinute)} · {formatDurationLabel(block.durationMinutes)}
              </span>
              {isTopThree && (
                <>
                  <span aria-hidden="true">·</span>
                  <span style={{ color: 'var(--accent)' }}>Top 3</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Touch-friendly nudge, duration, focus, & remove controls */}
        <div
          className="flex items-center gap-1 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMove(block.id, block.startMinute - 30);
              playSound('click');
              triggerHaptic('tap');
            }}
            aria-label="Move 30 minutes earlier"
            className="hidden sm:flex w-6 h-6 rounded-full glass-btn items-center justify-center"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMove(block.id, block.startMinute + 30);
              playSound('click');
              triggerHaptic('tap');
            }}
            aria-label="Move 30 minutes later"
            className="hidden sm:flex w-6 h-6 rounded-full glass-btn items-center justify-center"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              cycleDuration();
            }}
            aria-label="Change block length"
            className="h-6 px-2 rounded-full glass-btn text-[10px] font-mono-num font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            {formatDurationLabel(block.durationMinutes)}
          </button>
          {onFocus && !done && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocus(task.id);
              }}
              aria-label={`Focus on ${task.title}`}
              className="w-6 h-6 rounded-full glass-btn flex items-center justify-center"
              style={{ color: 'var(--text-primary)' }}
            >
              <Play className="w-3 h-3 fill-current" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(block.id);
              playSound('click');
              triggerHaptic('tap');
            }}
            aria-label="Remove time block"
            className="w-6 h-6 rounded-full glass-btn flex items-center justify-center hover:text-red-400"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const CalendarView: React.FC<CalendarViewProps> = ({
  tasks,
  allTasks,
  categories,
  selectedId,
  subMode: controlledSubMode,
  onSubModeChange,
  topThreeIds = [],
  timeBlocks = [],
  onSelect,
  onToggleComplete,
  onReschedule,
  onQuickAddOnDate,
  onUpsertTimeBlock,
  onMoveTimeBlock,
  onResizeTimeBlock,
  onRemoveTimeBlock,
  onQuickAddAndBlock,
  onOpenRitual,
  onFocusTask,
  findNextOpenMinute,
}) => {
  const today = todayISO();
  const tomorrow = tomorrowISO();
  const [internalSubMode, setInternalSubMode] = useState<CalendarSubMode>('month');
  const subMode = controlledSubMode ?? internalSubMode;
  const setSubMode = (next: CalendarSubMode) => {
    setInternalSubMode(next);
    onSubModeChange?.(next);
  };

  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [dayDraft, setDayDraft] = useState('');
  const [slotModalMinute, setSlotModalMinute] = useState<number | null>(null);
  const [slotNewTitle, setSlotNewTitle] = useState('');
  const [slotDuration, setSlotDuration] = useState<number>(60);
  const [activeDragItem, setActiveDragItem] = useState<{ taskId: string } | null>(null);
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  useEffect(() => {
    if (subMode !== 'day') return;
    const timer = window.setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [subMode]);

  const lookupTasks = allTasks ?? tasks;
  const taskMap = useMemo(() => new Map(lookupTasks.map((t) => [t.id, t])), [lookupTasks]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const topThreeSet = useMemo(() => new Set(topThreeIds), [topThreeIds]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 8 } })
  );

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      if (!t.dueDate) continue;
      const list = map.get(t.dueDate) ?? [];
      list.push(t);
      map.set(t.dueDate, list);
    }
    return map;
  }, [tasks]);

  const unscheduled = useMemo(() => tasks.filter((t) => !t.dueDate), [tasks]);

  const overdue = useMemo(
    () => tasks.filter((t) => t.dueDate && t.dueDate < today && t.status !== 'done'),
    [tasks, today]
  );

  const monthCells = useMemo(() => {
    const firstOfMonth = new Date(cursor.year, cursor.month, 1);
    const startOffset = firstOfMonth.getDay();
    const startDate = new Date(cursor.year, cursor.month, 1 - startOffset);
    const cells: Array<{ iso: string; dayNum: number; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
      cells.push({
        iso: dateToISO(d),
        dayNum: d.getDate(),
        inMonth: d.getMonth() === cursor.month,
      });
    }
    return cells;
  }, [cursor]);

  const timelineDays = useMemo(() => {
    const dates = new Set<string>();
    for (let i = 0; i < 14; i++) {
      dates.add(addDays(today, i));
    }
    for (const t of tasks) {
      if (t.dueDate && t.dueDate >= today) dates.add(t.dueDate);
    }
    return Array.from(dates).sort();
  }, [tasks, today]);

  const selectedDayBlocks = useMemo(() => {
    return timeBlocks
      .filter((b) => b.date === selectedDate && taskMap.has(b.taskId))
      .sort((a, b) => a.startMinute - b.startMinute);
  }, [timeBlocks, selectedDate, taskMap]);

  // Compute simple overlap columns so overlapping blocks sit neatly side-by-side
  const positionedBlocks = useMemo(() => {
    const items = selectedDayBlocks.map((b) => ({ block: b, colIndex: 0, colCount: 1 }));
    for (let i = 0; i < items.length; i++) {
      const a = items[i].block;
      const aEnd = a.startMinute + a.durationMinutes;
      const overlapping: number[] = [];
      for (let j = 0; j < items.length; j++) {
        const b = items[j].block;
        const bEnd = b.startMinute + b.durationMinutes;
        if (a.startMinute < bEnd && aEnd > b.startMinute) {
          overlapping.push(j);
        }
      }
      if (overlapping.length > 1) {
        const pos = overlapping.indexOf(i);
        items[i].colIndex = pos;
        items[i].colCount = overlapping.length;
      }
    }
    return items;
  }, [selectedDayBlocks]);

  const blockedTaskIdsForSelectedDate = useMemo(
    () => new Set(selectedDayBlocks.map((b) => b.taskId)),
    [selectedDayBlocks]
  );

  const dayQueueTasks = useMemo(() => {
    const list: Task[] = [];
    const seen = new Set<string>();

    // First: Top 3 (if viewing today)
    if (selectedDate === today) {
      for (const id of topThreeIds) {
        const t = taskMap.get(id);
        if (t && t.status !== 'done' && !blockedTaskIdsForSelectedDate.has(t.id) && !seen.has(t.id)) {
          seen.add(t.id);
          list.push(t);
        }
      }
    }
    // Next: Due on selectedDate
    for (const t of tasks) {
      if (t.status === 'done' || blockedTaskIdsForSelectedDate.has(t.id) || seen.has(t.id)) continue;
      if (t.dueDate === selectedDate) {
        seen.add(t.id);
        list.push(t);
      }
    }
    // Next: High / Urgent open tasks
    for (const t of tasks) {
      if (t.status === 'done' || blockedTaskIdsForSelectedDate.has(t.id) || seen.has(t.id)) continue;
      if (t.priority === 'urgent' || t.priority === 'high') {
        seen.add(t.id);
        list.push(t);
      }
    }
    return list.slice(0, 12);
  }, [selectedDate, today, topThreeIds, taskMap, tasks, blockedTaskIdsForSelectedDate]);

  const totalDayBlockedMins = useMemo(
    () => selectedDayBlocks.reduce((sum, b) => sum + b.durationMinutes, 0),
    [selectedDayBlocks]
  );

  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });

  const shiftMonth = (delta: number) => {
    setCursor((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
    playSound('click');
    triggerHaptic('select');
  };

  const shiftSelectedDay = (delta: number) => {
    setSelectedDate((prev) => addDays(prev, delta));
    setSlotModalMinute(null);
    playSound('click');
    triggerHaptic('select');
  };

  const jumpToday = () => {
    const now = new Date();
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
    setSelectedDate(today);
    setSlotModalMinute(null);
    playSound('click');
    triggerHaptic('select');
  };

  const handleDragStart = (event: DragStartEvent) => {
    const dataTaskId = event.active.data.current?.taskId;
    const rawId = String(event.active.id);
    const resolvedTaskId =
      typeof dataTaskId === 'string'
        ? dataTaskId
        : rawId.startsWith('queue:')
        ? rawId.slice('queue:'.length)
        : rawId;
    setActiveDragItem({ taskId: resolvedTaskId });
    playSound('dragStart');
    triggerHaptic('dragStart');
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDragItem(null);
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    if (overId.startsWith('slot:')) {
      const startMinute = Number(overId.slice('slot:'.length));
      if (!Number.isFinite(startMinute)) return;
      if (activeId.startsWith('block:')) {
        const blockId = activeId.slice('block:'.length);
        onMoveTimeBlock?.(blockId, startMinute);
        playSound('dragDrop');
        triggerHaptic('dragDrop');
        return;
      }
      const taskId = activeId.startsWith('queue:') ? activeId.slice('queue:'.length) : activeId;
      if (taskMap.has(taskId)) {
        onUpsertTimeBlock?.({
          taskId,
          date: selectedDate,
          startMinute,
          durationMinutes: 60,
        });
        playSound('dragDrop');
        triggerHaptic('dragDrop');
      }
      return;
    }

    const taskId = activeId.startsWith('queue:') ? activeId.slice('queue:'.length) : activeId;
    const task = taskMap.get(taskId);
    if (!task) return;

    if (overId.startsWith('date:')) {
      const targetDate = overId.slice('date:'.length);
      if (task.dueDate !== targetDate) {
        onReschedule(taskId, targetDate);
        playSound('dragDrop');
        triggerHaptic('dragDrop');
      }
    } else if (overId === 'unscheduled') {
      if (task.dueDate !== '') {
        onReschedule(taskId, '');
        playSound('dragDrop');
        triggerHaptic('dragDrop');
      }
    }
  };

  const handleDayQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dayDraft.trim()) return;
    onQuickAddOnDate(dayDraft.trim(), selectedDate);
    setDayDraft('');
  };

  const handleSlotNewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (slotModalMinute === null || !slotNewTitle.trim()) return;
    onQuickAddAndBlock?.(slotNewTitle.trim(), selectedDate, slotModalMinute, slotDuration);
    setSlotNewTitle('');
    setSlotModalMinute(null);
  };

  const activeTask = activeDragItem ? taskMap.get(activeDragItem.taskId) ?? null : null;
  const selectedDayTasks = tasksByDate.get(selectedDate) ?? [];
  const selectedHeading = formatDayHeading(selectedDate, today, tomorrow);
  const nowLineOffset =
    selectedDate === today && nowMinutes >= DAY_START_HOUR * 60 && nowMinutes <= (DAY_END_HOUR + 1) * 60
      ? ((nowMinutes - DAY_START_HOUR * 60) / 60) * HOUR_HEIGHT
      : null;

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="space-y-4">
        {/* Calendar Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            {subMode === 'month' && (
              <>
                <h2
                  className="text-base sm:text-lg font-display font-semibold min-w-0 sm:min-w-[140px]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {monthLabel}
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    aria-label="Previous month"
                    className="w-8 h-8 rounded-full glass-btn flex items-center justify-center"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={jumpToday}
                    className="h-8 px-3 rounded-full glass-btn text-xs font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    aria-label="Next month"
                    className="w-8 h-8 rounded-full glass-btn flex items-center justify-center"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </>
            )}

            {subMode === 'day' && (
              <>
                <div className="flex items-baseline gap-2 min-w-0 sm:min-w-[148px]">
                  <h2
                    className="text-base sm:text-lg font-display font-semibold truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {selectedHeading.label}
                  </h2>
                  {selectedHeading.sub && (
                    <span className="text-xs font-mono-num whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                      {selectedHeading.sub}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => shiftSelectedDay(-1)}
                    aria-label="Previous day"
                    className="w-8 h-8 rounded-full glass-btn flex items-center justify-center"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={jumpToday}
                    className="h-8 px-3 rounded-full glass-btn text-xs font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftSelectedDay(1)}
                    aria-label="Next day"
                    className="w-8 h-8 rounded-full glass-btn flex items-center justify-center"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  {onOpenRitual && (
                    <button
                      type="button"
                      onClick={() => {
                        playSound('click');
                        triggerHaptic('tap');
                        onOpenRitual('schedule');
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full glass-btn text-xs font-semibold whitespace-nowrap"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Plan Day
                    </button>
                  )}
                </div>
              </>
            )}

            {subMode === 'timeline' && (
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
                Drag any task onto a day to reschedule
              </p>
            )}
          </div>

          {/* Month / Day / Timeline Switch */}
          <SlidingPillGroup
            activeId={subMode}
            className="inline-flex items-center p-1 rounded-full border"
            style={{ backgroundColor: 'var(--bg-glass)', borderColor: 'var(--border-glass)' }}
            pillClassName="rounded-full"
            pillStyle={{
              backgroundColor: 'var(--accent)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.28)',
            }}
          >
            <button
              type="button"
              data-pill-id="month"
              onClick={() => {
                setSubMode('month');
                playSound('click');
                triggerHaptic('select');
              }}
              className="relative z-10 inline-flex items-center gap-1.5 px-3 h-7 rounded-full text-xs font-semibold transition-colors duration-200 active:scale-95 whitespace-nowrap"
              style={{
                color: subMode === 'month' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
              }}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Month
            </button>
            <button
              type="button"
              data-pill-id="day"
              onClick={() => {
                setSubMode('day');
                playSound('click');
                triggerHaptic('select');
              }}
              className="relative z-10 inline-flex items-center gap-1.5 px-3 h-7 rounded-full text-xs font-semibold transition-colors duration-200 active:scale-95 whitespace-nowrap"
              style={{
                color: subMode === 'day' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
              }}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              Day
            </button>
            <button
              type="button"
              data-pill-id="timeline"
              onClick={() => {
                setSubMode('timeline');
                playSound('click');
                triggerHaptic('select');
              }}
              className="relative z-10 inline-flex items-center gap-1.5 px-3 h-7 rounded-full text-xs font-semibold transition-colors duration-200 active:scale-95 whitespace-nowrap"
              style={{
                color: subMode === 'timeline' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
              }}
            >
              <Clock className="w-3.5 h-3.5" />
              Timeline
            </button>
          </SlidingPillGroup>
        </div>

        {subMode === 'month' && (
          <div className="space-y-4">
            {/* Weekday headers */}
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2 px-1">
              {WEEKDAYS.map((day) => (
                <span
                  key={day}
                  className="text-center text-[11px] font-medium"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {day}
                </span>
              ))}
            </div>

            {/* 6x7 Month Grid */}
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {monthCells.map((cell) => (
                <CalendarDayCell
                  key={cell.iso}
                  iso={cell.iso}
                  dayNum={cell.dayNum}
                  inMonth={cell.inMonth}
                  isToday={cell.iso === today}
                  isSelected={cell.iso === selectedDate}
                  tasks={tasksByDate.get(cell.iso) ?? []}
                  categoryMap={categoryMap}
                  selectedId={selectedId}
                  onSelectDate={setSelectedDate}
                  onSelectTask={onSelect}
                  onToggleComplete={onToggleComplete}
                />
              ))}
            </div>

            {/* Selected Day Detail Panel */}
            <div className="liquid-glass specular-surface rounded-3xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {selectedHeading.label}
                  </h3>
                  {selectedHeading.sub && (
                    <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      {selectedHeading.sub}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    {selectedDayTasks.length} {selectedDayTasks.length === 1 ? 'task' : 'tasks'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSubMode('day');
                      playSound('click');
                    }}
                    className="h-7 px-2.5 rounded-full glass-btn text-[11px] font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Time Block
                  </button>
                </div>
              </div>

              <form onSubmit={handleDayQuickAdd} className="flex items-center gap-2">
                <input
                  value={dayDraft}
                  onChange={(e) => setDayDraft(e.target.value)}
                  placeholder={`Schedule task on ${selectedHeading.label}…`}
                  className="flex-1 rounded-xl px-3 py-2 text-xs sm:text-sm border focus-visible:outline-2"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full glass-btn-accent text-xs font-semibold shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </form>

              {selectedDayTasks.length === 0 ? (
                <p className="text-xs py-2" style={{ color: 'var(--text-muted)' }}>
                  No tasks scheduled for this day. Drag a task onto the date cell or add one above.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {selectedDayTasks.map((t) => (
                    <DraggableTaskChip
                      key={t.id}
                      task={t}
                      category={categoryMap.get(t.categoryId)}
                      isSelected={selectedId === t.id}
                      onSelect={onSelect}
                      onToggleComplete={onToggleComplete}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {subMode === 'day' && (
          <div className="space-y-4">
            {/* Unblocked Queue Tray */}
            <div className="liquid-glass rounded-3xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Ready to schedule (drag onto an hour or tap Block)
                </span>
                <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {selectedDayBlocks.length} blocks · {formatDurationLabel(totalDayBlockedMins || 0)}
                </span>
              </div>

              {dayQueueTasks.length === 0 ? (
                <p className="text-xs py-1" style={{ color: 'var(--text-muted)' }}>
                  All priority &amp; today tasks are time-blocked. Tap any empty hour below to add more.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {dayQueueTasks.map((t) => (
                    <div key={t.id} className="flex items-center gap-1.5 min-w-0">
                      <div className="flex-1 min-w-0">
                        <DraggableTaskChip
                          task={t}
                          dragId={`queue:${t.id}`}
                          category={categoryMap.get(t.categoryId)}
                          isSelected={selectedId === t.id}
                          isTopThree={selectedDate === today && topThreeSet.has(t.id)}
                          onSelect={onSelect}
                          onToggleComplete={onToggleComplete}
                        />
                      </div>
                      {onUpsertTimeBlock && (
                        <button
                          type="button"
                          onClick={() => {
                            const startMinute = findNextOpenMinute
                              ? findNextOpenMinute(selectedDate, undefined, 60)
                              : 540;
                            onUpsertTimeBlock({
                              taskId: t.id,
                              date: selectedDate,
                              startMinute,
                              durationMinutes: 60,
                            });
                            playSound('add');
                            triggerHaptic('select');
                          }}
                          className="h-8 px-2.5 rounded-xl glass-btn text-[11px] font-semibold shrink-0 whitespace-nowrap"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          + Block
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Inline Quick-Schedule Slot Bar when an empty hour is tapped */}
            {slotModalMinute !== null && (
              <div
                className="liquid-glass-strong rounded-3xl p-4 space-y-3 border"
                style={{ borderColor: 'var(--accent-ring)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Schedule at {formatMinuteLabel(slotModalMinute)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSlotModalMinute(null)}
                    aria-label="Close slot scheduler"
                    className="w-7 h-7 rounded-full glass-btn flex items-center justify-center"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Duration pills */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs mr-1" style={{ color: 'var(--text-muted)' }}>
                    Length:
                  </span>
                  {[30, 45, 60, 90, 120].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => {
                        setSlotDuration(mins);
                        playSound('click');
                      }}
                      className={`h-7 px-2.5 rounded-full text-xs font-mono-num font-semibold ${
                        slotDuration === mins ? 'glass-btn-accent' : 'glass-btn'
                      }`}
                      style={slotDuration === mins ? undefined : { color: 'var(--text-secondary)' }}
                    >
                      {formatDurationLabel(mins)}
                    </button>
                  ))}
                </div>

                {/* Pick existing open task */}
                {dayQueueTasks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {dayQueueTasks.slice(0, 6).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onUpsertTimeBlock?.({
                            taskId: t.id,
                            date: selectedDate,
                            startMinute: slotModalMinute,
                            durationMinutes: slotDuration,
                          });
                          setSlotModalMinute(null);
                          playSound('add');
                          triggerHaptic('select');
                        }}
                        className="h-7 px-3 rounded-full glass-btn text-xs font-medium truncate max-w-[220px]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {selectedDate === today && topThreeSet.has(t.id) ? '★ ' : ''}
                        {t.title}
                      </button>
                    ))}
                  </div>
                )}

                {/* Or create & block brand-new task */}
                <form onSubmit={handleSlotNewSubmit} className="flex items-center gap-2">
                  <input
                    autoFocus
                    value={slotNewTitle}
                    onChange={(e) => setSlotNewTitle(e.target.value)}
                    placeholder={`New task at ${formatMinuteLabel(slotModalMinute)}…`}
                    maxLength={200}
                    className="flex-1 rounded-xl px-3 py-2 text-xs sm:text-sm border focus-visible:outline-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={!slotNewTitle.trim()}
                    className="inline-flex items-center gap-1 h-9 px-3.5 rounded-full glass-btn-accent text-xs font-semibold shrink-0 disabled:opacity-45"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add &amp; Block
                  </button>
                </form>
              </div>
            )}

            {/* Hourly Schedule Grid (06:00 - 22:00) */}
            <div className="liquid-glass specular-surface rounded-3xl p-3 sm:p-4 overflow-hidden">
              <div className="relative" style={{ height: `${DAY_HOURS.length * HOUR_HEIGHT}px` }}>
                {DAY_HOURS.map((hour) => (
                  <HourSlotRow
                    key={hour}
                    hour={hour}
                    onTapEmpty={(minute) => {
                      setSlotModalMinute(minute);
                      setSlotNewTitle('');
                      playSound('click');
                      triggerHaptic('tap');
                    }}
                  />
                ))}

                {/* Live Current-Time Line */}
                {nowLineOffset !== null && (
                  <div
                    className="pointer-events-none absolute left-14 sm:left-16 right-0 z-20 flex items-center"
                    style={{ top: `${nowLineOffset}px` }}
                  >
                    <span
                      className="w-2 h-2 -ml-1 rounded-full shrink-0"
                      style={{ backgroundColor: '#e5484d' }}
                    />
                    <div className="flex-1 h-[1.5px]" style={{ backgroundColor: '#e5484d' }} />
                  </div>
                )}

                {/* Positioned Time Blocks Overlay Column */}
                <div className="pointer-events-none absolute inset-y-0 left-14 sm:left-16 right-0">
                  <div className="relative w-full h-full pointer-events-auto">
                    {positionedBlocks.map(({ block, colIndex, colCount }) => {
                      const task = taskMap.get(block.taskId);
                      if (!task) return null;
                      return (
                        <PositionedBlockCard
                          key={block.id}
                          block={block}
                          task={task}
                          category={categoryMap.get(task.categoryId)}
                          isTopThree={selectedDate === today && topThreeSet.has(task.id)}
                          isSelected={selectedId === task.id}
                          colIndex={colIndex}
                          colCount={colCount}
                          onSelect={onSelect}
                          onToggleComplete={onToggleComplete}
                          onMove={(id, start) => onMoveTimeBlock?.(id, start)}
                          onResize={(id, dur) => onResizeTimeBlock?.(id, dur)}
                          onRemove={(id) => onRemoveTimeBlock?.(id)}
                          onFocus={onFocusTask}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {subMode === 'timeline' && (
          /* Timeline / Agenda View */
          <div className="space-y-3">
            {overdue.length > 0 && (
              <div className="liquid-glass rounded-3xl p-4 space-y-2.5 border border-red-500/25">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-red-400">Overdue</span>
                  <span className="text-xs font-mono-num text-red-400/80">{overdue.length}</span>
                </div>
                <div className="space-y-1.5">
                  {overdue.map((t) => (
                    <DraggableTaskChip
                      key={t.id}
                      task={t}
                      category={categoryMap.get(t.categoryId)}
                      isSelected={selectedId === t.id}
                      onSelect={onSelect}
                      onToggleComplete={onToggleComplete}
                    />
                  ))}
                </div>
              </div>
            )}

            {timelineDays.map((iso) => {
              const dayTasks = tasksByDate.get(iso) ?? [];
              const heading = formatDayHeading(iso, today, tomorrow);
              const isToday = iso === today;
              return (
                <DroppableBucket key={iso} id={`date:${iso}`} className="liquid-glass p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span
                        className="text-sm font-semibold"
                        style={{ color: isToday ? 'var(--accent)' : 'var(--text-primary)' }}
                      >
                        {heading.label}
                      </span>
                      {heading.sub && (
                        <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                          {heading.sub}
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      {dayTasks.length}
                    </span>
                  </div>
                  {dayTasks.length === 0 ? (
                    <p className="text-xs py-1" style={{ color: 'var(--text-muted)' }}>
                      Open day — drop tasks here
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {dayTasks.map((t) => (
                        <DraggableTaskChip
                          key={t.id}
                          task={t}
                          category={categoryMap.get(t.categoryId)}
                          isSelected={selectedId === t.id}
                          onSelect={onSelect}
                          onToggleComplete={onToggleComplete}
                        />
                      ))}
                    </div>
                  )}
                </DroppableBucket>
              );
            })}
          </div>
        )}

        {/* Unscheduled Backlog Drop Zone (in Month & Timeline modes) */}
        {subMode !== 'day' && (
          <DroppableBucket id="unscheduled" className="liquid-glass p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                <ListTodo className="w-3.5 h-3.5" />
                Unscheduled
              </span>
              <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                {unscheduled.length}
              </span>
            </div>
            {unscheduled.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Every task is scheduled. Drop a task here to clear its due date.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {unscheduled.map((t) => (
                  <DraggableTaskChip
                    key={t.id}
                    task={t}
                    category={categoryMap.get(t.categoryId)}
                    isSelected={selectedId === t.id}
                    onSelect={onSelect}
                    onToggleComplete={onToggleComplete}
                  />
                ))}
              </div>
            )}
          </DroppableBucket>
        )}
      </div>

      <DragOverlay dropAnimation={{ duration: 160, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
        {activeTask ? (
          <div className="max-w-[240px] shadow-2xl">
            <DraggableTaskChip
              task={activeTask}
              category={categoryMap.get(activeTask.categoryId)}
              isSelected={false}
              compact
              onSelect={() => {}}
              onToggleComplete={() => {}}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
};
