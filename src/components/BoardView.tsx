import React, { useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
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
import { Bell, Check, GripHorizontal, Plus, Repeat } from 'lucide-react';
import type { Category, RowDensity, Task, TaskStatus } from '../types';
import { STATUS_META } from '../lib/themes';
import { formatDueDate, formatReminder } from '../lib/quickParse';
import { PriorityIndicator } from './PriorityBadge';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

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
      className={`rounded-2xl transition-shadow duration-150 ${isCompact ? 'p-2.5' : 'p-3.5'} ${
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
          className="p-1 -m-1 cursor-grab active:cursor-grabbing touch-none opacity-45 hover:opacity-100 transition-opacity"
          style={{ color: 'var(--text-muted)' }}
        >
          <GripHorizontal className="w-4 h-4" />
        </button>
      </div>

      {/* Unboxed zero-pill metadata */}
      <div
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${isCompact ? 'mt-2' : 'mt-3'}`}
        style={{ color: 'var(--text-muted)' }}
      >
        <PriorityIndicator priority={task.priority} />
        {category && (
          <>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-[110px]">{category.name}</span>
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
          <Repeat className="w-3 h-3" aria-label="Recurring task" />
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
  categoryMap: Map<string, Category>;
  selectedId: string | null;
  density: RowDensity;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onQuickAdd: (title: string, status: TaskStatus) => void;
}

const BoardColumn: React.FC<ColumnProps> = ({
  status,
  tasks,
  categoryMap,
  selectedId,
  density,
  onSelect,
  onToggleComplete,
  onQuickAdd,
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}`, data: { status } });
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onQuickAdd(draft, status);
    setDraft('');
    setAdding(false);
  };

  return (
    <div
      ref={setNodeRef}
      className="liquid-glass rounded-3xl p-3.5 flex flex-col min-h-[380px] snap-center shrink-0 w-[84vw] sm:w-[300px] lg:w-auto lg:flex-1 transition-[border-color,background-color] duration-150"
      style={{
        borderColor: isOver ? 'var(--accent-ring)' : 'var(--border-glass)',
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
          onClick={() => setAdding((v) => !v)}
          aria-label={`Add task to ${STATUS_META[status].label}`}
          className="flex items-center justify-center w-7 h-7 rounded-lg hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {adding && (
        <form onSubmit={submit} className="mb-2.5">
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (!draft.trim()) setAdding(false);
            }}
            placeholder="Task title…"
            className="w-full rounded-xl px-3 py-2 text-sm border focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-glass-strong)',
              color: 'var(--text-primary)',
            }}
          />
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
          {tasks.length === 0 && (
            <div
              className="flex-1 flex items-center justify-center rounded-2xl border border-dashed text-xs py-10"
              style={{
                borderColor: 'var(--border-glass)',
                color: 'var(--text-muted)',
              }}
            >
              Drop tasks here
            </div>
          )}
        </div>
      </SortableContext>
    </div>
  );
};

interface BoardViewProps {
  tasks: Task[];
  categories: Category[];
  selectedId: string | null;
  density?: RowDensity;
  onSelect: (id: string) => void;
  onToggleComplete: (id: string) => void;
  onQuickAdd: (title: string, status: TaskStatus) => void;
  onCommitOrders: (updates: Array<{ id: string; order: number; status?: TaskStatus }>) => void;
}

const COLUMNS: TaskStatus[] = ['todo', 'in_progress', 'done'];

export const BoardView: React.FC<BoardViewProps> = ({
  tasks,
  categories,
  selectedId,
  density = 'comfortable',
  onSelect,
  onToggleComplete,
  onQuickAdd,
  onCommitOrders,
}) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const grouped: Record<TaskStatus, Task[]> = {
    todo: tasks.filter((t) => t.status === 'todo'),
    in_progress: tasks.filter((t) => t.status === 'in_progress'),
    done: tasks.filter((t) => t.status === 'done'),
  };

  const activeTask = activeId ? tasks.find((t) => t.id === activeId) || null : null;

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
    playSound('dragStart');
    triggerHaptic('dragStart');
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
      targetStatus = overId.replace('col:', '') as TaskStatus;
    } else {
      const overTask = tasks.find((t) => t.id === overId);
      if (overTask) targetStatus = overTask.status;
    }

    playSound(targetStatus === 'done' && draggedTask.status !== 'done' ? 'complete' : 'dragDrop');
    triggerHaptic('dragDrop');

    if (targetStatus === draggedTask.status) {
      const col = grouped[targetStatus];
      const oldIndex = col.findIndex((t) => t.id === draggedId);
      const newIndex = col.findIndex((t) => t.id === overId);
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;
      const reordered = arrayMove(col, oldIndex, newIndex);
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
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex lg:grid lg:grid-cols-3 gap-4 overflow-x-auto pb-4 snap-x snap-mandatory -mx-4 px-4 lg:mx-0 lg:px-0">
        {COLUMNS.map((status) => (
          <BoardColumn
            key={status}
            status={status}
            tasks={grouped[status]}
            categoryMap={categoryMap}
            selectedId={selectedId}
            density={density}
            onSelect={onSelect}
            onToggleComplete={onToggleComplete}
            onQuickAdd={onQuickAdd}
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
