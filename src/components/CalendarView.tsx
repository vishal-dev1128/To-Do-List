import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  closestCorners,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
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
import type { CalendarSubMode, Category, Priority, RecurrenceRule, Task, TimeBlock } from '../types';
import { formatDurationLabel, formatMinuteLabel } from '../hooks/useDailyPlan';
import { dateToISO, RECURRENCE_LABELS, todayISO, tomorrowISO } from '../lib/quickParse';
import { PRIORITY_META } from '../lib/themes';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import { PremiumSelect } from './PremiumSelect';
import { SlidingPillGroup } from './SlidingPillGroup';

export interface CalendarAddPayload {
  title: string;
  dueDate: string;
  priority: Priority;
  categoryId?: string;
  recurrence?: RecurrenceRule;
}

interface CalendarViewProps {
  tasks: Task[];
  allTasks?: Task[];
  categories: Category[];
  selectedId: string | null;
  defaultCategoryId?: string;
  subMode?: CalendarSubMode;
  onSubModeChange?: (mode: CalendarSubMode) => void;
  topThreeIds?: string[];
  timeBlocks?: TimeBlock[];
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onReschedule: (taskId: string, dueDate: string) => void;
  onQuickAddOnDate: (payload: CalendarAddPayload) => void;
  onAddCategory?: (name: string, color: string) => Category | null;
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
    payload: CalendarAddPayload,
    startMinute: number,
    durationMinutes?: number
  ) => void;
  onOpenRitual?: (initialStep?: 'priorities' | 'schedule') => void;
  onFocusTask?: (taskId: string) => void;
  findNextOpenMinute?: (date?: string, preferredStart?: number, durationMinutes?: number) => number;
}

const WEEKDAYS_FULL = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_START_HOUR = 6;
const DAY_END_HOUR = 22;
const HOUR_HEIGHT = 64;
const DAY_HOURS = Array.from(
  { length: DAY_END_HOUR - DAY_START_HOUR + 1 },
  (_, i) => DAY_START_HOUR + i
);
const DURATION_CHOICES = [30, 45, 60, 90, 120];
const PRIORITY_ORDER: Priority[] = ['urgent', 'high', 'medium', 'low'];
const PRESET_LISTS = [
  { name: 'Grocery', color: '#22c55e' },
  { name: 'Errands', color: '#f59e0b' },
  { name: 'Bills', color: '#ef4444' },
  { name: 'Personal', color: '#3b82f6' },
  { name: 'Work', color: '#8b5cf6' },
];

type QueueFilter = 'today' | 'open' | 'unscheduled';

function addDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return dateToISO(new Date(y, (m || 1) - 1, (d || 1) + delta));
}

function formatDayHeading(
  iso: string,
  today: string,
  tomorrow: string
): { label: string; sub: string } {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const full = dt.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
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

const calendarCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) return pointerCollisions;
  return closestCorners(args);
};

interface InlinePlannerComposerProps {
  placeholder: string;
  submitLabel: string;
  categories: Category[];
  defaultCategoryId?: string;
  initialPriority?: Priority;
  onAddCategory?: (name: string, color: string) => Category | null;
  onSubmit: (payload: {
    title: string;
    priority: Priority;
    categoryId?: string;
    recurrence?: RecurrenceRule;
  }) => void;
  onCancel?: () => void;
  extraRow?: React.ReactNode;
  autoFocus?: boolean;
}

const InlinePlannerComposer: React.FC<InlinePlannerComposerProps> = ({
  placeholder,
  submitLabel,
  categories,
  defaultCategoryId,
  initialPriority = 'medium',
  onAddCategory,
  onSubmit,
  onCancel,
  extraRow,
  autoFocus = false,
}) => {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<Priority>(initialPriority);
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');
  const [categoryId, setCategoryId] = useState(
    defaultCategoryId || categories[0]?.id || 'cat_inbox'
  );
  const [expanded, setExpanded] = useState(Boolean(autoFocus));
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  useEffect(() => {
    if (!categories.some((c) => c.id === categoryId)) {
      setCategoryId(defaultCategoryId || categories[0]?.id || 'cat_inbox');
    }
  }, [categories, categoryId, defaultCategoryId]);

  const handleCreateCategory = (name: string, color = '#22c55e') => {
    if (!onAddCategory) return;
    const clean = name.trim();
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
    const created = onAddCategory(clean, color);
    if (created) {
      setCategoryId(created.id);
    }
    setCreatingCat(false);
    setNewCatName('');
    playSound('add');
    triggerHaptic('select');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    onSubmit({ title: clean, priority, categoryId, recurrence });
    setTitle('');
    setPriority('medium');
    setRecurrence('none');
    setCreatingCat(false);
    setNewCatName('');
    if (!autoFocus) setExpanded(false);
  };

  const missingPresets = PRESET_LISTS.filter(
    (p) => !categories.some((c) => c.name.trim().toLowerCase() === p.name.toLowerCase())
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      <div className="flex items-center gap-2">
        <input
          autoFocus={autoFocus}
          value={title}
          onFocus={() => setExpanded(true)}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={placeholder}
          maxLength={200}
          className="flex-1 min-w-0 h-10 rounded-xl px-3.5 text-sm border focus-visible:outline-2"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: expanded ? 'var(--accent-ring)' : 'var(--border-glass)',
            color: 'var(--text-primary)',
          }}
        />
        <button
          type="submit"
          disabled={!title.trim()}
          className="inline-flex items-center gap-1 h-10 px-4 rounded-xl text-xs font-semibold shrink-0 disabled:opacity-40 whitespace-nowrap transition-opacity"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-contrast)',
          }}
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={2.4} />
          {submitLabel}
        </button>
      </div>

      {expanded && (
        <div className="space-y-2.5 pt-0.5">
          {extraRow}

          {/* Priority selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium mr-0.5" style={{ color: 'var(--text-muted)' }}>
              Priority
            </span>
            <div
              className="inline-flex items-center p-0.5 rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-glass)',
              }}
            >
              {PRIORITY_ORDER.map((p) => {
                const active = priority === p;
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
                    className="h-7 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
                    style={{
                      backgroundColor: active ? meta.bg : 'transparent',
                      color: active ? meta.color : 'var(--text-muted)',
                      boxShadow: active ? `inset 0 0 0 1px ${meta.color}` : 'none',
                    }}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Category + inline New list creator */}
          <div className="flex flex-wrap items-center gap-2">
            {!creatingCat ? (
              <>
                <div className="min-w-[144px] max-w-[200px]">
                  <PremiumSelect
                    value={categoryId}
                    onChange={(val) => setCategoryId(val)}
                    options={categories.map((c) => ({
                      value: c.id,
                      label: c.name,
                      dotColor: c.color,
                    }))}
                    ariaLabel="Task list category"
                    size="sm"
                  />
                </div>
                <div className="min-w-[126px] max-w-[158px]">
                  <PremiumSelect
                    value={recurrence}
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
                {onAddCategory && (
                  <button
                    type="button"
                    onClick={() => setCreatingCat(true)}
                    className="h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap"
                    style={{
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-secondary)',
                      backgroundColor: 'var(--bg-input)',
                    }}
                  >
                    + New list
                  </button>
                )}
                {onCancel && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="ml-auto h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Cancel
                  </button>
                )}
              </>
            ) : (
              <div className="w-full space-y-2">
                <div className="flex items-center gap-1.5">
                  <input
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCreateCategory(newCatName);
                      }
                    }}
                    placeholder="List name (e.g. Grocery)"
                    maxLength={40}
                    className="flex-1 min-w-0 h-8 rounded-lg px-2.5 text-xs border focus-visible:outline-1"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateCategory(newCatName)}
                    disabled={!newCatName.trim()}
                    className="h-8 px-3 rounded-lg text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-contrast)',
                    }}
                  >
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreatingCat(false)}
                    aria-label="Cancel new list"
                    className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0"
                    style={{
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {missingPresets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {missingPresets.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => handleCreateCategory(p.name, p.color)}
                        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap"
                        style={{
                          borderColor: 'var(--border-glass)',
                          color: 'var(--text-secondary)',
                          backgroundColor: 'var(--bg-input)',
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: p.color }}
                        />
                        {p.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </form>
  );
};

interface DraggableTaskRowProps {
  task: Task;
  dragId?: string;
  category?: Category;
  isSelected: boolean;
  isTopThree?: boolean;
  timeBlock?: TimeBlock | null;
  trailing?: React.ReactNode;
  compact?: boolean;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
}

const DraggableTaskRow: React.FC<DraggableTaskRowProps> = ({
  task,
  dragId,
  category,
  isSelected,
  isTopThree = false,
  timeBlock,
  trailing,
  compact = false,
  onSelect,
  onToggleComplete,
}) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dragId ?? task.id,
    data: { taskId: task.id },
  });
  const done = task.status === 'done';
  const priorityMeta = PRIORITY_META[task.priority];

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
      className={`group flex items-center gap-2.5 rounded-xl cursor-grab active:cursor-grabbing transition-colors select-none ${
        compact ? 'px-1.5 py-1 text-[11px]' : 'px-3 py-2.5 min-h-[48px]'
      } ${
        isDragging
          ? 'opacity-30'
          : isSelected
          ? ''
          : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
      }`}
      style={{
        backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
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
        className={`shrink-0 rounded-full border flex items-center justify-center transition-colors ${
          compact ? 'w-3.5 h-3.5' : 'w-[18px] h-[18px]'
        }`}
        style={{
          backgroundColor: done ? 'var(--accent)' : 'transparent',
          borderColor: done ? 'var(--accent)' : priorityMeta.color,
          color: 'var(--accent-contrast)',
        }}
      >
        {done && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
      </button>

      <div className="flex-1 min-w-0">
        <div
          className={`truncate ${
            compact ? 'text-[11px] font-medium' : 'text-sm font-medium'
          } ${done ? 'line-through opacity-50' : ''}`}
        >
          {task.title}
        </div>
        {!compact && (
          <div
            className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 mt-0.5 text-[11.5px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span style={{ color: done ? undefined : priorityMeta.color }}>
              {priorityMeta.label}
            </span>
            {isTopThree && (
              <>
                <span aria-hidden="true">·</span>
                <span style={{ color: 'var(--text-primary)' }}>Top 3</span>
              </>
            )}
            {category && (
              <>
                <span aria-hidden="true">·</span>
                <span>{category.name}</span>
              </>
            )}
            {timeBlock && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                  {formatMinuteLabel(timeBlock.startMinute)} ({formatDurationLabel(timeBlock.durationMinutes)})
                </span>
              </>
            )}
            {task.recurrence !== 'none' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-0.5">
                  <Repeat className="w-2.5 h-2.5" />
                  {task.recurrence}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {trailing && (
        <div
          className="flex items-center gap-1 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {trailing}
        </div>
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
  blockCount: number;
  onSelectDate: (iso: string) => void;
  onSelectTask: (id: string) => void;
  onToggleComplete: (id: string) => void;
  categoryMap: Map<string, Category>;
  selectedId: string | null;
}

const CalendarDayCell: React.FC<DayCellProps> = ({
  iso,
  dayNum,
  inMonth,
  isToday,
  isSelected,
  tasks,
  blockCount,
  onSelectDate,
  onSelectTask,
  onToggleComplete,
  categoryMap,
  selectedId,
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: `date:${iso}` });
  const openTasks = tasks.filter((t) => t.status !== 'done');
  const visibleDesktop = tasks.slice(0, 2);
  const extra = tasks.length - visibleDesktop.length;

  return (
    <div
      ref={setNodeRef}
      role="button"
      tabIndex={0}
      onClick={() => {
        onSelectDate(iso);
        playSound('click');
        triggerHaptic('select');
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectDate(iso);
        }
      }}
      className={`relative min-h-[48px] sm:min-h-[84px] p-1 sm:p-1.5 flex flex-col gap-1 border-b border-r transition-colors cursor-pointer select-none ${
        inMonth ? '' : 'opacity-35'
      }`}
      style={{
        borderColor: 'var(--border-glass)',
        backgroundColor: isOver
          ? 'var(--accent-soft)'
          : isSelected
          ? 'color-mix(in srgb, var(--accent) 9%, transparent)'
          : 'transparent',
        boxShadow: isOver || isSelected ? 'inset 0 0 0 1px var(--accent-ring)' : 'none',
      }}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[11.5px] font-mono-num ${
            isToday || isSelected ? 'font-bold' : 'font-medium'
          }`}
          style={{
            backgroundColor: isToday ? 'var(--accent)' : 'transparent',
            color: isToday
              ? 'var(--accent-contrast)'
              : isSelected
              ? 'var(--text-primary)'
              : 'var(--text-secondary)',
          }}
        >
          {dayNum}
        </span>
        {(openTasks.length > 0 || blockCount > 0) && (
          <span
            className="hidden sm:inline text-[10px] font-mono-num pr-0.5"
            style={{ color: 'var(--text-muted)' }}
          >
            {openTasks.length > 0 ? openTasks.length : ''}
          </span>
        )}
      </div>

      {/* Desktop compact preview items (max 2) */}
      <div className="hidden sm:flex flex-col gap-0.5 min-w-0 flex-1">
        {visibleDesktop.map((task) => (
          <DraggableTaskRow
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
          <span
            className="text-[10px] font-mono-num px-1.5"
            style={{ color: 'var(--text-muted)' }}
          >
            +{extra}
          </span>
        )}
      </div>

      {/* Mobile clean dot indicators */}
      {tasks.length > 0 && (
        <div className="flex sm:hidden items-center justify-center gap-0.5 mt-auto pb-0.5">
          {tasks.slice(0, 3).map((t) => (
            <span
              key={t.id}
              className="w-1 h-1 rounded-full"
              style={{
                backgroundColor:
                  t.status === 'done'
                    ? 'var(--text-muted)'
                    : PRIORITY_META[t.priority].color,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

interface DroppableZoneProps {
  id: string;
  children: React.ReactNode;
  className?: string;
}

const DroppableZone: React.FC<DroppableZoneProps> = ({ id, children, className = '' }) => {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`transition-colors ${className}`}
      style={{
        backgroundColor: isOver ? 'var(--accent-soft)' : undefined,
        boxShadow: isOver ? 'inset 0 0 0 1px var(--accent-ring)' : undefined,
      }}
    >
      {children}
    </div>
  );
};

interface HourSlotRowProps {
  hour: number;
  isActiveSlot: boolean;
  onTapEmpty: (minute: number) => void;
}

const HourSlotRow: React.FC<HourSlotRowProps> = ({ hour, isActiveSlot, onTapEmpty }) => {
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
        backgroundColor:
          isOver || isActiveSlot ? 'var(--accent-soft)' : 'transparent',
      }}
    >
      <span
        className="w-12 sm:w-14 shrink-0 -mt-2 pr-2 text-right text-[10.5px] font-mono-num select-none"
        style={{ color: isActiveSlot ? 'var(--text-primary)' : 'var(--text-muted)' }}
      >
        {formatHourAxis(hour)}
      </span>
      <div
        className="flex-1 h-full border-l relative"
        style={{ borderColor: 'var(--border-glass)' }}
      >
        <div
          className="absolute inset-x-0 top-1/2 border-t border-dashed opacity-30 pointer-events-none"
          style={{ borderColor: 'var(--border-glass)' }}
        />
        <span
          className="inline-flex items-center gap-1 absolute right-2.5 top-2 text-[11px] opacity-0 group-hover:opacity-75 transition-opacity pointer-events-none"
          style={{ color: 'var(--text-muted)' }}
        >
          <Plus className="w-3 h-3" />
          Add {formatHourAxis(hour)}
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
  const dotColor = category?.color || PRIORITY_META[task.priority].color;
  const widthPct = 100 / Math.max(1, colCount);
  const leftPct = colIndex * widthPct;

  const cycleDuration = () => {
    const idx = DURATION_CHOICES.indexOf(block.durationMinutes);
    const next =
      idx !== -1 ? DURATION_CHOICES[(idx + 1) % DURATION_CHOICES.length] : 60;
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
        opacity: isDragging ? 0.3 : 1,
        backgroundColor: isSelected
          ? 'var(--accent-soft)'
          : 'var(--bg-glass-strong)',
        borderColor: isSelected
          ? 'var(--accent-ring)'
          : 'var(--border-glass-strong)',
      }}
      className="absolute z-10 rounded-xl border px-2.5 py-1.5 flex items-start justify-between gap-2 overflow-hidden select-none shadow-sm"
    >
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
            className={`text-xs sm:text-[13px] font-semibold truncate flex items-center gap-1.5 ${
              done ? 'line-through opacity-50' : ''
            }`}
            style={{ color: 'var(--text-primary)' }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: dotColor }}
            />
            <span className="truncate">{task.title}</span>
          </div>
          <div
            className="text-[10.5px] font-mono-num truncate mt-0.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            {formatMinuteLabel(block.startMinute)}–
            {formatMinuteLabel(block.startMinute + block.durationMinutes)}
            {isTopThree ? ' · Top 3' : ''}
          </div>
        </div>
      </div>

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
          className="hidden sm:flex w-6 h-6 rounded-lg border items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
          style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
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
          className="hidden sm:flex w-6 h-6 rounded-lg border items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
          style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            cycleDuration();
          }}
          aria-label="Change block duration"
          className="h-6 px-1.5 rounded-lg border text-[10px] font-mono-num font-semibold"
          style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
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
            className="w-6 h-6 rounded-lg border flex items-center justify-center"
            style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
          >
            <Play className="w-2.5 h-2.5 fill-current" />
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
          className="w-6 h-6 rounded-lg border flex items-center justify-center hover:text-red-400"
          style={{ borderColor: 'var(--border-glass)', color: 'var(--text-muted)' }}
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

export const CalendarView: React.FC<CalendarViewProps> = ({
  tasks,
  allTasks,
  categories,
  selectedId,
  defaultCategoryId,
  subMode: controlledSubMode,
  onSubModeChange,
  topThreeIds = [],
  timeBlocks = [],
  onSelect,
  onToggleComplete,
  onReschedule,
  onQuickAddOnDate,
  onAddCategory,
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
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('today');
  const [slotModalMinute, setSlotModalMinute] = useState<number | null>(null);
  const [slotDuration, setSlotDuration] = useState<number>(60);
  const [agendaAddingDate, setAgendaAddingDate] = useState<string | null>(null);
  const [showAllOverdue, setShowAllOverdue] = useState(false);
  const [activeDragItem, setActiveDragItem] = useState<{ taskId: string } | null>(null);
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  const dayGridScrollRef = useRef<HTMLDivElement>(null);
  const daySectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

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

  const blocksCountByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of timeBlocks) {
      if (!taskMap.has(b.taskId)) continue;
      map.set(b.date, (map.get(b.date) ?? 0) + 1);
    }
    return map;
  }, [timeBlocks, taskMap]);

  const blockByTaskForSelectedDate = useMemo(() => {
    const map = new Map<string, TimeBlock>();
    for (const b of timeBlocks) {
      if (b.date === selectedDate && !map.has(b.taskId)) {
        map.set(b.taskId, b);
      }
    }
    return map;
  }, [timeBlocks, selectedDate]);

  const unscheduled = useMemo(
    () => tasks.filter((t) => !t.dueDate && t.status !== 'done'),
    [tasks]
  );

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

  const stripDays = useMemo(() => timelineDays.slice(0, 7), [timelineDays]);

  const selectedDayBlocks = useMemo(() => {
    return timeBlocks
      .filter((b) => b.date === selectedDate && taskMap.has(b.taskId))
      .sort((a, b) => a.startMinute - b.startMinute);
  }, [timeBlocks, selectedDate, taskMap]);

  // Auto-scroll Day grid to working hour / first block / current hour
  useEffect(() => {
    if (subMode !== 'day') return;
    const scroller = dayGridScrollRef.current;
    if (!scroller) return;
    const targetMinute =
      selectedDayBlocks.length > 0
        ? Math.max(DAY_START_HOUR * 60, selectedDayBlocks[0].startMinute - 45)
        : selectedDate === today
        ? Math.max(8 * 60, nowMinutes - 60)
        : 8 * 60;
    const offset = ((targetMinute - DAY_START_HOUR * 60) / 60) * HOUR_HEIGHT;
    scroller.scrollTop = Math.max(0, Math.min(scroller.scrollHeight, offset));
  }, [subMode, selectedDate]); // eslint-disable-line react-hooks/exhaustive-deps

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
        items[i].colIndex = overlapping.indexOf(i);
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
    const available = tasks.filter(
      (t) => t.status !== 'done' && !blockedTaskIdsForSelectedDate.has(t.id)
    );
    if (queueFilter === 'unscheduled') {
      return available.filter((t) => !t.dueDate);
    }
    if (queueFilter === 'open') {
      return [...available].sort(
        (a, b) => PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank
      );
    }
    const list: Task[] = [];
    const seen = new Set<string>();
    if (selectedDate === today) {
      for (const id of topThreeIds) {
        const t = taskMap.get(id);
        if (t && t.status !== 'done' && !blockedTaskIdsForSelectedDate.has(t.id) && !seen.has(t.id)) {
          seen.add(t.id);
          list.push(t);
        }
      }
    }
    for (const t of available) {
      if (seen.has(t.id)) continue;
      if (t.dueDate === selectedDate || (t.dueDate && t.dueDate < today)) {
        seen.add(t.id);
        list.push(t);
      }
    }
    if (list.length === 0) {
      for (const t of available.slice(0, 6)) {
        if (!seen.has(t.id)) list.push(t);
      }
    }
    return list;
  }, [tasks, blockedTaskIdsForSelectedDate, queueFilter, selectedDate, today, topThreeIds, taskMap]);

  const totalDayBlockedMins = useMemo(
    () => selectedDayBlocks.reduce((sum, b) => sum + b.durationMinutes, 0),
    [selectedDayBlocks]
  );

  const selectedDayTasks = tasksByDate.get(selectedDate) ?? [];
  const selectedDayOpenCount = selectedDayTasks.filter((t) => t.status !== 'done').length;
  const selectedHeading = formatDayHeading(selectedDate, today, tomorrow);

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
        onMoveTimeBlock?.(activeId.slice('block:'.length), startMinute);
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

  const handleBlockTaskQuick = (taskId: string, durationMinutes = 60) => {
    if (!onUpsertTimeBlock) return;
    const startMinute = findNextOpenMinute
      ? findNextOpenMinute(selectedDate, undefined, durationMinutes)
      : 540;
    onUpsertTimeBlock({
      taskId,
      date: selectedDate,
      startMinute,
      durationMinutes,
    });
    playSound('add');
    triggerHaptic('select');
  };

  const handleMoveAllOverdueToday = () => {
    for (const t of overdue) {
      onReschedule(t.id, today);
    }
    playSound('add');
    triggerHaptic('select');
  };

  const activeTask = activeDragItem ? taskMap.get(activeDragItem.taskId) ?? null : null;
  const nowLineOffset =
    selectedDate === today &&
    nowMinutes >= DAY_START_HOUR * 60 &&
    nowMinutes <= (DAY_END_HOUR + 1) * 60
      ? ((nowMinutes - DAY_START_HOUR * 60) / 60) * HOUR_HEIGHT
      : null;

  const renderTaskQuickActions = (task: Task, showDateActions = true) => {
    const isBlocked = blockByTaskForSelectedDate.has(task.id);
    return (
      <>
        {showDateActions && task.dueDate !== today && (
          <button
            type="button"
            onClick={() => {
              onReschedule(task.id, today);
              playSound('click');
              triggerHaptic('select');
            }}
            className="h-7 px-2 rounded-lg border text-[11px] font-medium whitespace-nowrap hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
            style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
          >
            Today
          </button>
        )}
        {showDateActions && task.dueDate !== tomorrow && (
          <button
            type="button"
            onClick={() => {
              onReschedule(task.id, tomorrow);
              playSound('click');
              triggerHaptic('select');
            }}
            className="hidden sm:inline-flex items-center h-7 px-2 rounded-lg border text-[11px] font-medium whitespace-nowrap hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
            style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
          >
            Tmrw
          </button>
        )}
        {onUpsertTimeBlock && !isBlocked && task.status !== 'done' && (
          <button
            type="button"
            onClick={() => handleBlockTaskQuick(task.id)}
            className="h-7 px-2 rounded-lg border text-[11px] font-medium whitespace-nowrap hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
            style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
          >
            + Block
          </button>
        )}
        {onFocusTask && task.status !== 'done' && (
          <button
            type="button"
            onClick={() => onFocusTask(task.id)}
            aria-label={`Focus on ${task.title}`}
            className="w-7 h-7 rounded-lg border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
            style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
          >
            <Play className="w-3 h-3 fill-current" />
          </button>
        )}
      </>
    );
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={calendarCollisionDetection}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveDragItem(null)}
    >
      <div className="space-y-4">
        {/* Clean Planner Header Strip (Single Elevation) */}
        <div
          className="rounded-2xl border p-3.5 sm:p-4 flex flex-col gap-3"
          style={{
            backgroundColor: 'var(--bg-glass)',
            borderColor: 'var(--border-glass)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Active Date / Month Controls */}
            <div className="flex items-center gap-2 min-w-0">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <h2
                    className="text-base sm:text-lg font-display font-semibold truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {subMode === 'month'
                      ? monthLabel
                      : subMode === 'day'
                      ? selectedHeading.label
                      : 'Upcoming'}
                  </h2>
                  {subMode === 'day' && selectedHeading.sub && (
                    <span
                      className="text-xs font-mono-num whitespace-nowrap"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {selectedHeading.sub}
                    </span>
                  )}
                </div>
                <div
                  className="text-xs font-mono-num mt-0.5 flex items-center gap-1.5 flex-wrap"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>
                    {selectedDayOpenCount} open
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatDurationLabel(totalDayBlockedMins || 0)} blocked
                  </span>
                  {overdue.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span style={{ color: '#e5484d' }}>{overdue.length} overdue</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Navigation + View Switcher */}
            <div className="flex items-center gap-2 flex-wrap">
              {subMode !== 'timeline' && (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => (subMode === 'month' ? shiftMonth(-1) : shiftSelectedDay(-1))}
                    aria-label={subMode === 'month' ? 'Previous month' : 'Previous day'}
                    className="w-8 h-8 rounded-lg border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                    style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={jumpToday}
                    className="h-8 px-2.5 rounded-lg border text-xs font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06] whitespace-nowrap"
                    style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => (subMode === 'month' ? shiftMonth(1) : shiftSelectedDay(1))}
                    aria-label={subMode === 'month' ? 'Next month' : 'Next day'}
                    className="w-8 h-8 rounded-lg border flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                    style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {onOpenRitual && (
                <button
                  type="button"
                  onClick={() => {
                    playSound('click');
                    triggerHaptic('tap');
                    onOpenRitual(subMode === 'day' ? 'schedule' : 'priorities');
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Plan Day
                </button>
              )}
            </div>
          </div>

          {/* Sub-mode Segmented Control */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-glass)' }}>
            <SlidingPillGroup
              activeId={subMode}
              className="inline-flex items-center p-0.5 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-glass)',
              }}
              pillClassName="rounded-lg"
              pillStyle={{
                backgroundColor: 'var(--accent)',
              }}
            >
              {(
                [
                  { id: 'month', label: 'Month', icon: CalendarDays },
                  { id: 'day', label: 'Schedule', icon: CalendarClock },
                  { id: 'timeline', label: 'Agenda', icon: Clock },
                ] as const
              ).map((mode) => {
                const Icon = mode.icon;
                const active = subMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    data-pill-id={mode.id}
                    onClick={() => {
                      setSubMode(mode.id);
                      setSlotModalMinute(null);
                      playSound('click');
                      triggerHaptic('select');
                    }}
                    className="relative z-10 inline-flex items-center gap-1.5 px-3 h-7 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors"
                    style={{
                      color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {mode.label}
                  </button>
                );
              })}
            </SlidingPillGroup>

            <span className="hidden sm:inline text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
              {unscheduled.length} unscheduled
            </span>
          </div>
        </div>

        {/* Overdue Recovery Banner (Visible across ALL modes when overdue tasks exist) */}
        {overdue.length > 0 && (
          <div
            className="rounded-2xl border p-3 sm:px-4 space-y-2"
            style={{
              backgroundColor: 'rgba(229, 72, 77, 0.06)',
              borderColor: 'rgba(229, 72, 77, 0.24)',
            }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold" style={{ color: '#e5484d' }}>
                  Overdue tasks
                </span>
                <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {overdue.length}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {overdue.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllOverdue((v) => !v)}
                    className="text-[11px] font-medium hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {showAllOverdue ? 'Show less' : `View all ${overdue.length}`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleMoveAllOverdueToday}
                  className="h-7 px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap"
                  style={{
                    borderColor: 'rgba(229, 72, 77, 0.35)',
                    color: '#e5484d',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  Move all to Today
                </button>
              </div>
            </div>
            <div className="divide-y" style={{ borderColor: 'rgba(229, 72, 77, 0.14)' }}>
              {(showAllOverdue ? overdue : overdue.slice(0, 3)).map((t) => (
                <DraggableTaskRow
                  key={t.id}
                  task={t}
                  category={categoryMap.get(t.categoryId)}
                  isSelected={selectedId === t.id}
                  onSelect={onSelect}
                  onToggleComplete={onToggleComplete}
                  trailing={renderTaskQuickActions(t)}
                />
              ))}
            </div>
          </div>
        )}

        {/* MONTH VIEW — Split Side-by-Side on Desktop, Stacked Compact on Mobile */}
        {subMode === 'month' && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.85fr)] gap-4 items-start">
            {/* Clean Hairline Month Table */}
            <div
              className="rounded-2xl border overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <div
                className="grid grid-cols-7 border-b"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                {WEEKDAYS_FULL.map((day, idx) => (
                  <span
                    key={day}
                    className="py-2 text-center text-[11px] font-semibold border-r last:border-r-0"
                    style={{
                      color: 'var(--text-muted)',
                      borderColor: 'var(--border-glass)',
                    }}
                  >
                    <span className="hidden sm:inline">{day}</span>
                    <span className="sm:hidden">{WEEKDAYS_SHORT[idx]}</span>
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-7 [&>*:nth-child(7n)]:border-r-0 [&>*:nth-last-child(-n+7)]:border-b-0">
                {monthCells.map((cell) => (
                  <CalendarDayCell
                    key={cell.iso}
                    iso={cell.iso}
                    dayNum={cell.dayNum}
                    inMonth={cell.inMonth}
                    isToday={cell.iso === today}
                    isSelected={cell.iso === selectedDate}
                    tasks={tasksByDate.get(cell.iso) ?? []}
                    blockCount={blocksCountByDate.get(cell.iso) ?? 0}
                    categoryMap={categoryMap}
                    selectedId={selectedId}
                    onSelectDate={setSelectedDate}
                    onSelectTask={onSelect}
                    onToggleComplete={onToggleComplete}
                  />
                ))}
              </div>
            </div>

            {/* Selected Day Inspector / Composer Panel */}
            <div
              className="rounded-2xl border p-4 space-y-3.5"
              style={{
                backgroundColor: 'var(--bg-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <h3 className="text-base font-display font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                    {selectedHeading.label}
                  </h3>
                  {selectedHeading.sub && (
                    <span className="text-xs font-mono-num whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                      {selectedHeading.sub}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSubMode('day');
                    playSound('click');
                  }}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                  style={{ borderColor: 'var(--border-glass)', color: 'var(--text-primary)' }}
                >
                  <CalendarClock className="w-3 h-3" />
                  Schedule
                </button>
              </div>

              <InlinePlannerComposer
                placeholder={`Add task for ${selectedHeading.label}…`}
                submitLabel="Add"
                categories={categories}
                defaultCategoryId={defaultCategoryId}
                onAddCategory={onAddCategory}
                onSubmit={(payload) =>
                  onQuickAddOnDate({
                    ...payload,
                    dueDate: selectedDate,
                  })
                }
              />

              {selectedDayTasks.length === 0 ? (
                <p className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
                  No tasks scheduled for {selectedHeading.label}. Add one above or drag a task onto the date.
                </p>
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--border-glass)' }}>
                  {selectedDayTasks.map((t) => (
                    <DraggableTaskRow
                      key={t.id}
                      task={t}
                      category={categoryMap.get(t.categoryId)}
                      isSelected={selectedId === t.id}
                      isTopThree={selectedDate === today && topThreeSet.has(t.id)}
                      timeBlock={blockByTaskForSelectedDate.get(t.id) ?? null}
                      onSelect={onSelect}
                      onToggleComplete={onToggleComplete}
                      trailing={renderTaskQuickActions(t, false)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* DAY / SCHEDULE TIME-BLOCK VIEW */}
        {subMode === 'day' && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.45fr)] gap-4 items-start">
            {/* Hourly Time-Block Grid */}
            <div
              className="rounded-2xl border overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <div
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b text-xs"
                style={{ borderColor: 'var(--border-glass)', color: 'var(--text-muted)' }}
              >
                <span>Tap any hour to schedule or drag a task</span>
                <span className="font-mono-num">
                  {selectedDayBlocks.length} blocks · {formatDurationLabel(totalDayBlockedMins || 0)}
                </span>
              </div>

              <div
                ref={dayGridScrollRef}
                className="max-h-[62vh] sm:max-h-[68vh] overflow-y-auto px-2 py-2.5"
              >
                <div className="relative" style={{ height: `${DAY_HOURS.length * HOUR_HEIGHT}px` }}>
                  {DAY_HOURS.map((hour) => (
                    <HourSlotRow
                      key={hour}
                      hour={hour}
                      isActiveSlot={slotModalMinute === hour * 60}
                      onTapEmpty={(minute) => {
                        setSlotModalMinute(minute);
                        playSound('click');
                        triggerHaptic('tap');
                      }}
                    />
                  ))}

                  {/* Current-Time Line */}
                  {nowLineOffset !== null && (
                    <div
                      className="pointer-events-none absolute left-12 sm:left-14 right-0 z-20 flex items-center"
                      style={{ top: `${nowLineOffset}px` }}
                    >
                      <span
                        className="w-2 h-2 -ml-1 rounded-full shrink-0"
                        style={{ backgroundColor: '#e5484d' }}
                      />
                      <div className="flex-1 h-[1.5px]" style={{ backgroundColor: '#e5484d' }} />
                    </div>
                  )}

                  {/* Time Blocks */}
                  <div className="pointer-events-none absolute inset-y-0 left-12 sm:left-14 right-0">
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

            {/* Right Sidebar Queue — ALL open / today / unscheduled tasks available to block */}
            <div
              className="rounded-2xl border p-3.5 space-y-3"
              style={{
                backgroundColor: 'var(--bg-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Tasks to block
                </span>
                <div
                  className="inline-flex items-center p-0.5 rounded-lg border text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass)',
                  }}
                >
                  {(
                    [
                      { id: 'today', label: 'Today' },
                      { id: 'open', label: 'All' },
                      { id: 'unscheduled', label: 'No date' },
                    ] as const
                  ).map((f) => {
                    const active = queueFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setQueueFilter(f.id);
                          playSound('click');
                        }}
                        className="px-2 h-6 rounded-md font-semibold transition-colors whitespace-nowrap"
                        style={{
                          backgroundColor: active ? 'var(--accent)' : 'transparent',
                          color: active ? 'var(--accent-contrast)' : 'var(--text-muted)',
                        }}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {dayQueueTasks.length === 0 ? (
                <p className="text-xs py-4 text-center" style={{ color: 'var(--text-muted)' }}>
                  Nothing left to block here. Switch filter above or tap an hour to add a new task.
                </p>
              ) : (
                <div className="divide-y max-h-[48vh] overflow-y-auto" style={{ borderColor: 'var(--border-glass)' }}>
                  {dayQueueTasks.map((t) => (
                    <DraggableTaskRow
                      key={t.id}
                      task={t}
                      dragId={`queue:${t.id}`}
                      category={categoryMap.get(t.categoryId)}
                      isSelected={selectedId === t.id}
                      isTopThree={selectedDate === today && topThreeSet.has(t.id)}
                      onSelect={onSelect}
                      onToggleComplete={onToggleComplete}
                      trailing={
                        onUpsertTimeBlock ? (
                          <button
                            type="button"
                            onClick={() => handleBlockTaskQuick(t.id)}
                            className="h-7 px-2.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                            style={{
                              borderColor: 'var(--border-glass)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            + Block
                          </button>
                        ) : null
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* AGENDA / 14-DAY TIMELINE VIEW */}
        {subMode === 'timeline' && (
          <div className="space-y-4">
            {/* Quick 7-Day Jump Strip */}
            <div
              className="rounded-2xl border p-2 grid grid-cols-7 gap-1"
              style={{
                backgroundColor: 'var(--bg-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              {stripDays.map((iso) => {
                const [y, m, d] = iso.split('-').map(Number);
                const dt = new Date(y, (m || 1) - 1, d || 1);
                const count = (tasksByDate.get(iso) ?? []).filter((t) => t.status !== 'done').length;
                const isToday = iso === today;
                const isActive = iso === selectedDate;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => {
                      setSelectedDate(iso);
                      const el = daySectionRefs.current[iso];
                      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      playSound('click');
                      triggerHaptic('select');
                    }}
                    className="py-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors"
                    style={{
                      backgroundColor: isActive
                        ? 'var(--accent)'
                        : isToday
                        ? 'var(--accent-soft)'
                        : 'transparent',
                      color: isActive ? 'var(--accent-contrast)' : 'var(--text-primary)',
                    }}
                  >
                    <span
                      className="text-[10px] font-medium"
                      style={{
                        color: isActive ? 'var(--accent-contrast)' : 'var(--text-muted)',
                      }}
                    >
                      {WEEKDAYS_SHORT[dt.getDay()]}
                    </span>
                    <span className="text-xs sm:text-sm font-mono-num font-bold">
                      {dt.getDate()}
                    </span>
                    <span
                      className="w-1 h-1 rounded-full"
                      style={{
                        backgroundColor:
                          count > 0
                            ? isActive
                              ? 'var(--accent-contrast)'
                              : 'var(--text-secondary)'
                            : 'transparent',
                      }}
                    />
                  </button>
                );
              })}
            </div>

            {/* Hairline-Divided Day Sections */}
            <div
              className="rounded-2xl border divide-y overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              {timelineDays.map((iso) => {
                const dayTasks = tasksByDate.get(iso) ?? [];
                const heading = formatDayHeading(iso, today, tomorrow);
                const isToday = iso === today;
                const isAdding = agendaAddingDate === iso;

                return (
                  <DroppableZone
                    key={iso}
                    id={`date:${iso}`}
                    className="p-3.5 sm:px-4 scroll-mt-20"
                  >
                    <div
                      ref={(node) => {
                        daySectionRefs.current[iso] = node;
                      }}
                      className="space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span
                            className="text-sm font-display font-semibold"
                            style={{ color: isToday ? 'var(--text-primary)' : 'var(--text-primary)' }}
                          >
                            {heading.label}
                          </span>
                          {heading.sub && (
                            <span
                              className="text-xs font-mono-num"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {heading.sub}
                            </span>
                          )}
                          {dayTasks.length > 0 && (
                            <span
                              className="text-xs font-mono-num"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              · {dayTasks.length}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAgendaAddingDate(isAdding ? null : iso);
                            playSound('click');
                          }}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                          style={{
                            borderColor: 'var(--border-glass)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <Plus className="w-3 h-3" />
                          Add
                        </button>
                      </div>

                      {isAdding && (
                        <div className="pt-1 pb-2">
                          <InlinePlannerComposer
                            autoFocus
                            placeholder={`Add task on ${heading.label}…`}
                            submitLabel="Add"
                            categories={categories}
                            defaultCategoryId={defaultCategoryId}
                            onAddCategory={onAddCategory}
                            onCancel={() => setAgendaAddingDate(null)}
                            onSubmit={(payload) => {
                              onQuickAddOnDate({ ...payload, dueDate: iso });
                              setAgendaAddingDate(null);
                            }}
                          />
                        </div>
                      )}

                      {dayTasks.length > 0 && (
                        <div className="divide-y" style={{ borderColor: 'var(--border-glass)' }}>
                          {dayTasks.map((t) => (
                            <DraggableTaskRow
                              key={t.id}
                              task={t}
                              category={categoryMap.get(t.categoryId)}
                              isSelected={selectedId === t.id}
                              isTopThree={isToday && topThreeSet.has(t.id)}
                              onSelect={onSelect}
                              onToggleComplete={onToggleComplete}
                              trailing={renderTaskQuickActions(t)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </DroppableZone>
                );
              })}
            </div>
          </div>
        )}

        {/* Unscheduled Backlog (Always visible in Month & Agenda; one-tap Today/Tomorrow) */}
        {subMode !== 'day' && (
          <DroppableZone
            id="unscheduled"
            className="rounded-2xl border p-3.5 sm:px-4 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-2 text-xs font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                <ListTodo className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                Unscheduled backlog
              </span>
              <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                {unscheduled.length}
              </span>
            </div>

            {unscheduled.length === 0 ? (
              <p className="text-xs py-1" style={{ color: 'var(--text-muted)' }}>
                All open tasks have a date. Drop any task here to clear its date.
              </p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--border-glass)' }}>
                {unscheduled.map((t) => (
                  <DraggableTaskRow
                    key={t.id}
                    task={t}
                    category={categoryMap.get(t.categoryId)}
                    isSelected={selectedId === t.id}
                    onSelect={onSelect}
                    onToggleComplete={onToggleComplete}
                    trailing={renderTaskQuickActions(t)}
                  />
                ))}
              </div>
            )}
          </DroppableZone>
        )}
      </div>

      {/* Anchored Slot Scheduler Sheet (Never lost 700px off-screen!) */}
      {slotModalMinute !== null && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => setSlotModalMinute(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Schedule at ${formatMinuteLabel(slotModalMinute)}`}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border p-4 sm:p-5 space-y-4 shadow-2xl pb-[max(1rem,env(safe-area-inset-bottom))]"
            style={{
              backgroundColor: 'var(--bg-glass-strong)',
              borderColor: 'var(--border-glass-strong)',
              backdropFilter: 'blur(28px) saturate(160%)',
              WebkitBackdropFilter: 'blur(28px) saturate(160%)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-display font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Schedule at {formatMinuteLabel(slotModalMinute)}
                </h3>
                <p className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {selectedHeading.label}
                  {selectedHeading.sub ? ` · ${selectedHeading.sub}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSlotModalMinute(null)}
                aria-label="Close scheduler"
                className="w-8 h-8 rounded-lg border flex items-center justify-center"
                style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Duration selector */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-medium mr-0.5" style={{ color: 'var(--text-muted)' }}>
                Length
              </span>
              {DURATION_CHOICES.map((mins) => {
                const active = slotDuration === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setSlotDuration(mins);
                      playSound('click');
                    }}
                    className="h-7 px-2.5 rounded-lg border text-xs font-mono-num font-semibold"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--bg-input)',
                      color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-glass)',
                    }}
                  >
                    {formatDurationLabel(mins)}
                  </button>
                );
              })}
            </div>

            {/* Existing open tasks quick-pick */}
            {dayQueueTasks.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Place existing task
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-[110px] overflow-y-auto">
                  {dayQueueTasks.slice(0, 8).map((t) => (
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
                      className="h-8 px-2.5 rounded-lg border text-xs font-medium truncate max-w-[200px] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                      style={{
                        borderColor: 'var(--border-glass)',
                        backgroundColor: 'var(--bg-input)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {t.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Create & block brand-new task with priority & category */}
            <div className="pt-2 border-t" style={{ borderColor: 'var(--border-glass)' }}>
              <span className="block text-[11px] font-medium mb-2" style={{ color: 'var(--text-muted)' }}>
                Or create new task
              </span>
              <InlinePlannerComposer
                autoFocus
                placeholder={`New task at ${formatMinuteLabel(slotModalMinute)}…`}
                submitLabel="Block"
                categories={categories}
                defaultCategoryId={defaultCategoryId}
                onAddCategory={onAddCategory}
                onCancel={() => setSlotModalMinute(null)}
                onSubmit={(payload) => {
                  onQuickAddAndBlock?.(
                    { ...payload, dueDate: selectedDate },
                    slotModalMinute,
                    slotDuration
                  );
                  setSlotModalMinute(null);
                }}
              />
            </div>
          </div>
        </div>
      )}

      <DragOverlay dropAnimation={{ duration: 150, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
        {activeTask ? (
          <div
            className="max-w-[220px] rounded-xl border px-3 py-2 text-xs font-semibold shadow-2xl truncate"
            style={{
              backgroundColor: 'var(--bg-glass-strong)',
              borderColor: 'var(--accent-ring)',
              color: 'var(--text-primary)',
            }}
          >
            {activeTask.title}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
};
