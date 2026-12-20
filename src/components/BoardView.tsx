import React, { useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Bell, Check, GripHorizontal, Plus, Repeat, X } from 'lucide-react';
import type { Category, Priority, RecurrenceRule, RowDensity, Task, TaskStatus } from '../types';
import { PRIORITY_META, STATUS_META } from '../lib/themes';
import { formatDueDate, formatReminder, RECURRENCE_LABELS, todayISO, tomorrowISO } from '../lib/quickParse';
import { PriorityIndicator } from './PriorityBadge';
import { PremiumSelect } from './PremiumSelect';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

export interface BoardAddPayload {
  title: string;
  status: TaskStatus;
  priority: Priority;
  categoryId?: string;
  dueDate?: string;
  recurrence?: RecurrenceRule;
}

const QUICK_LIST_PRESETS: Array<{ name: string; color: string }> = [
  { name: 'Grocery', color: '#22c55e' },
  { name: 'Errands', color: '#f59e0b' },
  { name: 'Bills', color: '#ef4444' },
  { name: 'Personal', color: '#3b82f6' },
  { name: 'Work', color: '#a855f7' },
];

const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low'];

interface BoardCardProps {
  task: Task;
  category?: Category;
  isSelected: boolean;
  density?: RowDensity;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
  isOverlay?: boolean;
}

const BoardCard: React.FC<BoardCardProps> = ({
  task,
  category,
  isSelected,
  density = 'comfortable',
  onSelect,
  onToggleComplete,
  isOverlay = false,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { status: task.status },
    disabled: isOverlay,
  });

  const due = formatDueDate(task.dueDate);
  const reminder = formatReminder(task.reminderAt);
  const doneSubs = task.subtasks.filter((s) => s.completed).length;
  const totalSubs = task.subtasks.length;
  const isDone = task.status === 'done';
  const isCompact = density === 'compact';

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: isDragging ? undefined : transition,
    opacity: isDragging ? 0.3 : 1,
    borderColor: isSelected ? 'var(--accent-ring)' : 'var(--border-glass)',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-2xl specular-surface luminous-tilt transition-shadow duration-150 ${isCompact ? 'p-2.5' : 'p-3.5'} ${
        isOverlay ? 'liquid-glass-strong shadow-2xl scale-[1.03]' : 'liquid-glass-subtle'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onToggleComplete(task.id)}
          aria-label={isDone ? 'Mark incomplete' : 'Mark complete'}
          className="mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors"
          style={{
            backgroundColor: isDone ? 'var(--accent)' : 'transparent',
            borderColor: isDone ? 'var(--accent)' : 'var(--border-glass-strong)',
            color: 'var(--accent-contrast)',
          }}
        >
          {isDone && <Check className="w-3 h-3" strokeWidth={3} />}
        </button>

        <button
          type="button"
          onClick={() => {
            playSound('click');
            triggerHaptic('tap');
            onSelect(task.id);
          }}
          className="flex-1 text-left min-w-0"
        >
          <p
            className={`text-sm font-medium leading-snug ${isDone ? 'line-through opacity-55' : ''}`}
            style={{ color: 'var(--text-primary)' }}
          >
            {task.title}
          </p>
        </button>

        <button
          type="button"
          aria-label="Drag card"
          {...attributes}
          {...listeners}
          className="p-1.5 -m-1.5 cursor-grab active:cursor-grabbing touch-none opacity-50 hover:opacity-100 transition-opacity shrink-0"
          style={{ color: 'var(--text-muted)' }}
        >
          <GripHorizontal className="w-4 h-4" />
        </button>
      </div>

      <div
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${isCompact ? 'mt-2' : 'mt-3'}`}
        style={{ color: 'var(--text-muted)' }}
      >
        <PriorityIndicator priority={task.priority} />
        {category && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 truncate max-w-[120px]">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: category.color }}
              />
              <span className="truncate">{category.name}</span>
            </span>
          </>
        )}
        {due.label && (
          <>
            <span aria-hidden="true">·</span>
            <span
              className="font-mono-num"
              style={{ color: due.isOverdue && !isDone ? '#e5484d' : undefined }}
            >
              {due.label}
            </span>
          </>
        )}
        {task.recurrence && task.recurrence !== 'none' && (
          <span
            className="inline-flex items-center gap-1 whitespace-nowrap"
            title={`Repeats ${RECURRENCE_LABELS[task.recurrence]}`}
          >
            <Repeat className="w-3 h-3" aria-hidden="true" />
            <span>{RECURRENCE_LABELS[task.recurrence]}</span>
          </span>
        )}
        {reminder.label && !isDone && (
          <Bell className="w-3 h-3" style={{ color: reminder.isDue ? '#e5953c' : undefined }} aria-label="Reminder set" />
        )}
      </div>

      {!isCompact && task.tags && task.tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {task.tags.slice(0, 4).map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
      )}

      {totalSubs > 0 && (
        <div className="mt-3">
          <div className="flex items-center justify-between text-[11px] mb-1 font-mono-num" style={{ color: 'var(--text-muted)' }}>
            <span>Subtasks</span>
            <span>{doneSubs}/{totalSubs}</span>
          </div>
          <div className="h-1 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-glass)' }}>
            <div
              className="h-full rounded-full transition-transform duration-200 origin-left"
              style={{
                backgroundColor: 'var(--accent)',
                transform: `scaleX(${doneSubs / totalSubs})`,
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface ColumnProps {
  status: TaskStatus;
  tasks: Task[];
  categories: Category[];
  categoryMap: Map<string, Category>;
  selectedId: string | null;
  density: RowDensity;
  defaultCategoryId: string;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onQuickAdd: (payload: BoardAddPayload) => void;
  onAddCategory: (name: string, color: string) => Category | null;
}

const BoardColumn: React.FC<ColumnProps> = ({
  status,
  tasks,
  categories,
  categoryMap,
  selectedId,
  density,
  defaultCategoryId,
  onSelect,
  onToggleComplete,
  onQuickAdd,
  onAddCategory,
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}`, data: { status } });
  const [draft, setDraft] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [categoryId, setCategoryId] = useState<string>(defaultCategoryId);
  const [dueDate, setDueDate] = useState<string>('');
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');
  const [adding, setAdding] = useState(false);
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  const today = todayISO();
  const tomorrow = tomorrowISO();

  const resolvedCategoryId = useMemo(() => {
    if (categories.some((c) => c.id === categoryId)) return categoryId;
    return defaultCategoryId || categories[0]?.id || 'cat_inbox';
  }, [categories, categoryId, defaultCategoryId]);

  const resetForm = () => {
    setDraft('');
    setPriority('medium');
    setDueDate('');
    setRecurrence('none');
    setCreatingCat(false);
    setNewCatName('');
    setAdding(false);
  };

  const handleOpenAdd = () => {
    if (!adding) {
      setCategoryId(defaultCategoryId || categories[0]?.id || 'cat_inbox');
      setAdding(true);
      playSound('click');
      triggerHaptic('tap');
    } else {
      resetForm();
    }
  };

  const handleCreateQuickCategory = (rawName?: string, color?: string) => {
    const clean = (rawName ?? newCatName).trim();
    if (!clean) return;
    const existing = categories.find(
      (c) => c.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (existing) {
      setCategoryId(existing.id);
      setCreatingCat(false);
      setNewCatName('');
      playSound('click');
      triggerHaptic('select');
      return;
    }
    const palette = ['#22c55e', '#f59e0b', '#3b82f6', '#ef4444', '#a855f7', '#06b6d4'];
    const pickedColor = color || palette[categories.length % palette.length];
    const created = onAddCategory(clean, pickedColor);
    if (created) {
      setCategoryId(created.id);
    }
    setCreatingCat(false);
    setNewCatName('');
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onQuickAdd({
      title: draft.trim(),
      status,
      priority,
      categoryId: resolvedCategoryId,
      dueDate,
      recurrence,
    });
    resetForm();
  };

  return (
    <div
      ref={setNodeRef}
      className="liquid-glass specular-surface rounded-3xl p-3.5 flex flex-col min-h-[380px] snap-center shrink-0 w-[86vw] sm:w-[320px] lg:w-auto lg:flex-1 transition-[border-color,background-color,box-shadow] duration-150"
      style={{
        borderColor: isOver ? 'var(--accent-ring)' : 'var(--border-glass)',
        boxShadow: isOver ? '0 0 0 2px color-mix(in srgb, var(--accent) 28%, transparent)' : undefined,
      }}
    >
      <div className="flex items-center justify-between px-1.5 pb-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            {STATUS_META[status].label}
          </h3>
          <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
            {tasks.length}
          </span>
        </div>
        <button
          type="button"
          onClick={handleOpenAdd}
          aria-label={`Add task to ${STATUS_META[status].label}`}
          className="flex items-center justify-center w-8 h-8 rounded-full glass-btn"
          style={{ color: 'var(--text-primary)' }}
        >
          {adding ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
        </button>
      </div>

      {adding && (
        <form
          onSubmit={submit}
          className="mb-3 rounded-2xl p-3 space-y-2.5 border"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: 'var(--border-glass-strong)',
          }}
        >
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                resetForm();
              }
            }}
            placeholder={`Add to ${STATUS_META[status].label}… (e.g. Buy milk)`}
            maxLength={200}
            className="w-full rounded-xl px-3 py-2 text-sm border focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-glass)',
              color: 'var(--text-primary)',
            }}
          />

          {/* Priority picker */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Priority
            </span>
            <div className="grid grid-cols-4 gap-1">
              {PRIORITIES.map((p) => {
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

          {/* Category / List picker + quick-create (Grocery, Errands, etc.) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                List / Category
              </span>
              <button
                type="button"
                onClick={() => setCreatingCat((v) => !v)}
                className="text-[11px] font-medium hover:opacity-100 opacity-80 transition-opacity"
                style={{ color: 'var(--accent)' }}
              >
                {creatingCat ? 'Close' : '+ New list'}
              </button>
            </div>
            {creatingCat ? (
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
                    placeholder="Grocery, Bills, Chores…"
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
                    className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold glass-btn-accent disabled:opacity-45 shrink-0"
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
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-medium glass-btn"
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
              <PremiumSelect
                value={resolvedCategoryId}
                onChange={(val) => setCategoryId(val)}
                options={categories.map((c) => ({
                  value: c.id,
                  label: c.name,
                  dotColor: c.color,
                }))}
                ariaLabel={`Category for ${STATUS_META[status].label} task`}
                size="sm"
              />
            )}
          </div>

          {/* Due date & Repeat controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDueDate(dueDate === today ? '' : today)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                dueDate === today ? 'glass-btn-accent' : 'glass-btn'
              }`}
              style={dueDate === today ? undefined : { color: 'var(--text-secondary)' }}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setDueDate(dueDate === tomorrow ? '' : tomorrow)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                dueDate === tomorrow ? 'glass-btn-accent' : 'glass-btn'
              }`}
              style={dueDate === tomorrow ? undefined : { color: 'var(--text-secondary)' }}
            >
              Tomorrow
            </button>
            <div className="flex-1 min-w-[116px]">
              <PremiumSelect
                value={recurrence}
                onChange={(val) => setRecurrence(val as RecurrenceRule)}
                options={(['none', 'daily', 'weekdays', 'weekly', 'monthly'] as RecurrenceRule[]).map(
                  (rule) => ({
                    value: rule,
                    label: rule === 'none' ? 'No repeat' : RECURRENCE_LABELS[rule],
                  })
                )}
                ariaLabel={`Repeat schedule for ${STATUS_META[status].label} task`}
                size="sm"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={resetForm}
              className="flex-1 py-2 rounded-xl text-xs font-medium glass-btn"
              style={{ color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!draft.trim()}
              className="flex-[1.5] py-2 rounded-xl text-xs font-semibold glass-btn-accent disabled:opacity-45"
            >
              Add to {STATUS_META[status].short}
            </button>
          </div>
        </form>
      )}

      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div className={`flex flex-col flex-1 ${density === 'compact' ? 'gap-2' : 'gap-2.5'}`}>
          {tasks.map((task) => (
            <BoardCard
              key={task.id}
              task={task}
              category={categoryMap.get(task.categoryId)}
              isSelected={selectedId === task.id}
              density={density}
              onSelect={onSelect}
              onToggleComplete={onToggleComplete}
            />
          ))}
          {tasks.length === 0 && !adding && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="flex-1 flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed text-xs py-10 transition-colors hover:opacity-100 opacity-80"
              style={{
                borderColor: isOver ? 'var(--accent-ring)' : 'var(--border-glass)',
                backgroundColor: isOver ? 'color-mix(in srgb, var(--accent) 8%, transparent)' : 'transparent',
                color: isOver ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              <span>{isOver ? `Drop into ${STATUS_META[status].label}` : `No tasks in ${STATUS_META[status].label}`}</span>
              {!isOver && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  <Plus className="w-3.5 h-3.5" />
                  Add task
                </span>
              )}
            </button>
          )}
        </div>
      </SortableContext>

      {!adding && tasks.length > 0 && (
        <button
          type="button"
          onClick={handleOpenAdd}
          className="mt-2.5 w-full py-2 rounded-2xl text-xs font-medium flex items-center justify-center gap-1.5 opacity-75 hover:opacity-100 transition-opacity glass-btn"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Plus className="w-3.5 h-3.5" />
          Add to {STATUS_META[status].label}
        </button>
      )}
    </div>
  );
};

interface BoardViewProps {
  tasks: Task[];
  categories: Category[];
  selectedId: string | null;
  density?: RowDensity;
  defaultCategoryId?: string;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onQuickAdd: (payload: BoardAddPayload) => void;
  onAddCategory: (name: string, color: string) => Category | null;
  onCommitOrders: (updates: Array<{ id: string; order: number; status?: TaskStatus }>) => void;
}

const COLUMNS: TaskStatus[] = ['todo', 'in_progress', 'done'];

const boardCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) {
    // Prefer specific cards inside a column over the column container itself
    const cardHit = pointerCollisions.find((c) => !String(c.id).startsWith('col:'));
    return cardHit ? [cardHit] : [pointerCollisions[0]];
  }
  return closestCorners(args);
};

export const BoardView: React.FC<BoardViewProps> = ({
  tasks,
  categories,
  selectedId,
  density = 'comfortable',
  defaultCategoryId,
  onSelect,
  onToggleComplete,
  onQuickAdd,
  onAddCategory,
  onCommitOrders,
}) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const grouped: Record<TaskStatus, Task[]> = useMemo(
    () => ({
      todo: tasks.filter((t) => t.status === 'todo'),
      in_progress: tasks.filter((t) => t.status === 'in_progress'),
      done: tasks.filter((t) => t.status === 'done'),
    }),
    [tasks]
  );

  const activeTask = activeId ? tasks.find((t) => t.id === activeId) || null : null;
  const fallbackCategoryId = defaultCategoryId || categories[0]?.id || 'cat_inbox';

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
    playSound('dragStart');
    triggerHaptic('dragStart');
  };

  const handleDragCancel = () => {
    setActiveId(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    if (!over) return;

    const draggedId = String(active.id);
    const overId = String(over.id);
    const draggedTask = tasks.find((t) => t.id === draggedId);
    if (!draggedTask) return;

    let targetStatus: TaskStatus = draggedTask.status;
    if (overId.startsWith('col:')) {
      const candidate = overId.replace('col:', '') as TaskStatus;
      if (COLUMNS.includes(candidate)) targetStatus = candidate;
    } else {
      const overTask = tasks.find((t) => t.id === overId);
      if (overTask) targetStatus = overTask.status;
    }

    if (targetStatus === draggedTask.status) {
      const col = grouped[targetStatus];
      const oldIndex = col.findIndex((t) => t.id === draggedId);
      const newIndex = col.findIndex((t) => t.id === overId);
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
      const reordered = arrayMove(col, oldIndex, newIndex);
      playSound('dragDrop');
      triggerHaptic('dragDrop');
      onCommitOrders(reordered.map((t, i) => ({ id: t.id, order: i })));
    } else {
      const targetCol = grouped[targetStatus].filter((t) => t.id !== draggedId);
      const overIdx = targetCol.findIndex((t) => t.id === overId);
      const insertIdx = overIdx >= 0 ? overIdx : targetCol.length;
      const updatedCol = [
        ...targetCol.slice(0, insertIdx),
        draggedTask,
        ...targetCol.slice(insertIdx),
      ];
      playSound(targetStatus === 'done' && draggedTask.status !== 'done' ? 'complete' : 'dragDrop');
      triggerHaptic(targetStatus === 'done' ? 'complete' : 'dragDrop');
      onCommitOrders(
        updatedCol.map((t, i) => ({
          id: t.id,
          order: i,
          status: t.id === draggedId ? targetStatus : undefined,
        }))
      );
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={boardCollisionDetection}
      onDragStart={handleDragStart}
      onDragCancel={handleDragCancel}
      onDragEnd={handleDragEnd}
    >
      <div className="flex lg:grid lg:grid-cols-3 gap-4 overflow-x-auto pb-4 snap-x snap-mandatory -mx-4 px-4 lg:mx-0 lg:px-0">
        {COLUMNS.map((status) => (
          <BoardColumn
            key={status}
            status={status}
            tasks={grouped[status]}
            categories={categories}
            categoryMap={categoryMap}
            selectedId={selectedId}
            density={density}
            defaultCategoryId={fallbackCategoryId}
            onSelect={onSelect}
            onToggleComplete={onToggleComplete}
            onQuickAdd={onQuickAdd}
            onAddCategory={onAddCategory}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
        {activeTask ? (
          <BoardCard
            task={activeTask}
            category={categoryMap.get(activeTask.categoryId)}
            isSelected={false}
            density={density}
            onSelect={() => {}}
            onToggleComplete={() => {}}
            isOverlay
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
};
