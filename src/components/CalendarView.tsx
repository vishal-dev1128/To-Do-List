import React, { useMemo, useState } from 'react';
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
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ListTodo,
  Plus,
  Repeat,
} from 'lucide-react';
import type { Category, Task } from '../types';
import { dateToISO, todayISO, tomorrowISO } from '../lib/quickParse';
import { PRIORITY_META } from '../lib/themes';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

type CalendarSubMode = 'month' | 'timeline';

interface CalendarViewProps {
  tasks: Task[];
  categories: Category[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onReschedule: (taskId: string, dueDate: string) => void;
  onQuickAddOnDate: (title: string, dueDate: string) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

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
  if (iso < today) return { label: full, sub: 'Overdue' };
  return { label: full, sub: '' };
}

interface DraggableChipProps {
  task: Task;
  category?: Category;
  isSelected: boolean;
  compact?: boolean;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
}

const DraggableTaskChip: React.FC<DraggableChipProps> = ({
  task,
  category,
  isSelected,
  compact = false,
  onSelect,
  onToggleComplete,
}) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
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
      className={`min-h-[76px] sm:min-h-[108px] p-1.5 sm:p-2 rounded-2xl border flex flex-col gap-1 transition-colors cursor-pointer ${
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

export const CalendarView: React.FC<CalendarViewProps> = ({
  tasks,
  categories,
  selectedId,
  onSelect,
  onToggleComplete,
  onReschedule,
  onQuickAddOnDate,
}) => {
  const today = todayISO();
  const tomorrow = tomorrowISO();
  const [subMode, setSubMode] = useState<CalendarSubMode>('month');
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [dayDraft, setDayDraft] = useState('');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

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

  const unscheduled = useMemo(
    () => tasks.filter((t) => !t.dueDate),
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

  const jumpToday = () => {
    const now = new Date();
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
    setSelectedDate(today);
    playSound('click');
    triggerHaptic('select');
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveTaskId(String(event.active.id));
    playSound('dragStart');
    triggerHaptic('dragStart');
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveTaskId(null);
    if (!over) return;
    const taskId = String(active.id);
    const overId = String(over.id);
    const task = tasks.find((t) => t.id === taskId);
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

  const activeTask = activeTaskId ? tasks.find((t) => t.id === activeTaskId) ?? null : null;
  const selectedDayTasks = tasksByDate.get(selectedDate) ?? [];
  const selectedHeading = formatDayHeading(selectedDate, today, tomorrow);

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="space-y-4">
        {/* Calendar Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {subMode === 'month' && (
              <>
                <h2
                  className="text-base sm:text-lg font-display font-semibold min-w-[140px]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {monthLabel}
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    aria-label="Previous month"
                    className="p-1.5 rounded-xl border hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                    style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={jumpToday}
                    className="px-2.5 py-1.5 rounded-xl border text-xs font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                    style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    aria-label="Next month"
                    className="p-1.5 rounded-xl border hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                    style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </>
            )}
            {subMode === 'timeline' && (
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
                Drag any task onto a day to reschedule
              </p>
            )}
          </div>

          {/* Month / Timeline Switch */}
          <div
            className="flex items-center p-1 rounded-xl border"
            style={{ backgroundColor: 'var(--bg-glass)', borderColor: 'var(--border-glass)' }}
          >
            <button
              type="button"
              onClick={() => {
                setSubMode('month');
                playSound('click');
                triggerHaptic('select');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
              style={{
                backgroundColor: subMode === 'month' ? 'var(--accent)' : 'transparent',
                color: subMode === 'month' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
              }}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Month
            </button>
            <button
              type="button"
              onClick={() => {
                setSubMode('timeline');
                playSound('click');
                triggerHaptic('select');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
              style={{
                backgroundColor: subMode === 'timeline' ? 'var(--accent)' : 'transparent',
                color: subMode === 'timeline' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
              }}
            >
              <Clock className="w-3.5 h-3.5" />
              Timeline
            </button>
          </div>
        </div>

        {subMode === 'month' ? (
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

            {/* Selected Day Detail Panel (essential for mobile & quick scheduling) */}
            <div className="liquid-glass rounded-3xl p-4 space-y-3">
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
                <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {selectedDayTasks.length} {selectedDayTasks.length === 1 ? 'task' : 'tasks'}
                </span>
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
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold shrink-0"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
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
        ) : (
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

        {/* Unscheduled Backlog Drop Zone */}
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
