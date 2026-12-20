import React, { useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  GripVertical,
  Pin,
  Play,
  Repeat,
  Trash2,
} from 'lucide-react';
import type { Category, RowDensity, Task, TimeBlock } from '../types';
import { formatDurationLabel, formatMinuteLabel } from '../hooks/useDailyPlan';
import { formatDueDate, formatReminder, RECURRENCE_LABELS } from '../lib/quickParse';
import { PriorityIndicator } from './PriorityBadge';
import { useSpecular } from '../hooks/useSpecular';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface TaskRowProps {
  task: Task;
  category?: Category;
  isSelected: boolean;
  isFocused?: boolean;
  isTopThree?: boolean;
  timeBlock?: TimeBlock | null;
  density?: RowDensity;
  onSelect: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onFilterTag?: (tag: string) => void;
  onToggleTopThree?: (taskId: string) => void;
  onFocus: (taskId: string) => void;
  onDelete: (taskId: string) => void;
  isOverlay?: boolean;
}

const SWIPE_THRESHOLD = 76;

const SubtaskProgressRing: React.FC<{
  done: number;
  total: number;
  size?: number;
}> = ({ done, total, size = 20 }) => {
  const strokeWidth = 2.4;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const pct = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const dashOffset = circumference * (1 - pct);
  const allDone = total > 0 && done === total;

  return (
    <span
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90 block"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--border-glass-strong)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={allDone ? '#10b981' : 'var(--accent)'}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'stroke-dashoffset 280ms cubic-bezier(0.22, 1, 0.36, 1), stroke 180ms ease',
          }}
        />
      </svg>
      {allDone ? (
        <Check
          className="absolute w-2.5 h-2.5"
          style={{ color: '#10b981' }}
          strokeWidth={3}
        />
      ) : (
        <span
          className="absolute font-mono-num font-bold leading-none"
          style={{
            fontSize: size >= 20 ? '7px' : '6px',
            color: done > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
          }}
        >
          {Math.round(pct * 100)}
        </span>
      )}
    </span>
  );
};

export const TaskRow: React.FC<TaskRowProps> = ({
  task,
  category,
  isSelected,
  isFocused = false,
  isTopThree = false,
  timeBlock = null,
  density = 'comfortable',
  onSelect,
  onToggleComplete,
  onToggleSubtask,
  onFilterTag,
  onToggleTopThree,
  onFocus,
  onDelete,
  isOverlay = false,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number; locked: 'h' | 'v' | null; snapped: boolean } | null>(null);
  const { onPointerMove } = useSpecular();

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: isOverlay });

  const isCompact = density === 'compact';
  const isDone = task.status === 'done';
  const due = formatDueDate(task.dueDate);
  const reminder = formatReminder(task.reminderAt);
  const totalSubs = task.subtasks.length;
  const doneSubs = task.subtasks.filter((s) => s.completed).length;

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: isDragging ? undefined : transition,
    opacity: isDragging ? 0.32 : 1,
    zIndex: isOverlay ? 50 : undefined,
  };

  // Touch horizontal swipe gestures (right = complete, left = delete)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isOverlay || isDragging) return;
    const t = e.touches[0];
    if (!t) return;
    // Do not hijack drag handle touches
    if ((e.target as HTMLElement)?.closest('[data-drag-handle="true"]')) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY, locked: null, snapped: false };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (!start.locked) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        start.locked = 'h';
        setSwiping(true);
      } else if (Math.abs(dy) > 10) {
        start.locked = 'v';
        return;
      } else {
        return;
      }
    }

    if (start.locked === 'h') {
      const clamped = Math.max(-116, Math.min(116, dx));
      if (!start.snapped && Math.abs(clamped) >= SWIPE_THRESHOLD) {
        start.snapped = true;
        triggerHaptic('select');
      } else if (start.snapped && Math.abs(clamped) < SWIPE_THRESHOLD) {
        start.snapped = false;
      }
      setSwipeX(clamped);
    }
  };

  const handleTouchEnd = () => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (start?.locked === 'h') {
      if (swipeX >= SWIPE_THRESHOLD) {
        onToggleComplete(task.id);
      } else if (swipeX <= -SWIPE_THRESHOLD) {
        onDelete(task.id);
      }
    }
    setSwiping(false);
    setSwipeX(0);
  };

  const rightActive = swipeX >= SWIPE_THRESHOLD;
  const leftActive = swipeX <= -SWIPE_THRESHOLD;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="task-row-container relative rounded-2xl overflow-hidden touch-pan-y"
    >
      {/* Mobile Swipe Reveal Backdrops */}
      {swiping && (
        <div
          className="absolute inset-0 flex items-center justify-between px-5 rounded-2xl pointer-events-none"
          style={{
            backgroundColor:
              swipeX > 0
                ? rightActive
                  ? 'rgba(16, 185, 129, 0.28)'
                  : 'rgba(16, 185, 129, 0.14)'
                : leftActive
                  ? 'rgba(229, 72, 77, 0.28)'
                  : 'rgba(229, 72, 77, 0.14)',
          }}
        >
          <span
            className="inline-flex items-center gap-1.5 text-xs font-semibold transition-transform"
            style={{
              color: '#10b981',
              opacity: swipeX > 12 ? 1 : 0,
              transform: rightActive ? 'scale(1.08)' : 'scale(0.95)',
            }}
          >
            <Check className="w-4 h-4" strokeWidth={2.6} />
            {isDone ? 'Reopen' : 'Done'}
          </span>
          <span
            className="inline-flex items-center gap-1.5 text-xs font-semibold transition-transform"
            style={{
              color: '#e5484d',
              opacity: swipeX < -12 ? 1 : 0,
              transform: leftActive ? 'scale(1.08)' : 'scale(0.95)',
            }}
          >
            Delete
            <Trash2 className="w-4 h-4" />
          </span>
        </div>
      )}

      {/* Foreground Glass Card */}
      <div
        onPointerMove={onPointerMove}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform:
            swipeX !== 0
              ? `translate3d(${swipeX}px, 0, 0) rotate(${(swipeX * 0.015).toFixed(2)}deg)`
              : undefined,
          transition: swiping ? 'none' : 'transform 340ms cubic-bezier(0.22, 1.32, 0.36, 1)',
        }}
        className={`group specular-surface rounded-2xl transition-[background-color,border-color,box-shadow] duration-150 ${
          isOverlay ? 'liquid-glass-strong scale-[1.015] shadow-2xl' : 'liquid-glass-subtle'
        }`}
      >
        <div
          data-task-id={task.id}
          className={`flex items-center gap-2 sm:gap-3 rounded-2xl border transition-colors duration-150 ${
            isCompact ? 'px-2 sm:px-3 py-1.5' : 'px-2.5 sm:px-3.5 py-2.5 sm:py-3'
          }`}
          style={{
            borderColor: isSelected || isFocused ? 'var(--accent-ring)' : 'transparent',
            background: isSelected
              ? 'var(--accent-soft)'
              : isFocused
              ? 'color-mix(in srgb, var(--accent) 5%, transparent)'
              : 'transparent',
            boxShadow: isFocused && !isSelected ? '0 0 0 1px var(--accent-ring)' : undefined,
          }}
        >
          {/* Drag handle (touch-friendly target) */}
          <button
            type="button"
            data-drag-handle="true"
            aria-label="Reorder task"
            {...attributes}
            {...listeners}
            className={`flex items-center justify-center min-w-[30px] -ml-1 rounded-lg cursor-grab active:cursor-grabbing touch-none focus-visible:outline-2 ${
              isCompact ? 'min-h-[32px]' : 'min-h-[40px] sm:min-h-[36px]'
            }`}
            style={{ color: 'var(--text-muted)' }}
          >
            <GripVertical className="w-4 h-4 opacity-45 group-hover:opacity-100 transition-opacity" />
          </button>

          {/* Liquid Checkbox */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleComplete(task.id);
            }}
            aria-label={isDone ? 'Mark as incomplete' : 'Mark as complete'}
            className={`relative flex items-center justify-center shrink-0 focus-visible:outline-2 rounded-full ${
              isCompact ? 'min-w-[28px] min-h-[28px]' : 'min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[28px]'
            }`}
          >
            <motion.span
              whileTap={{ scale: 0.84 }}
              transition={{ type: 'spring', stiffness: 600, damping: 28 }}
              className={`${isCompact ? 'w-4 h-4' : 'w-5 h-5'} rounded-full flex items-center justify-center border transition-colors duration-150`}
              style={{
                backgroundColor: isDone ? 'var(--accent)' : 'transparent',
                borderColor: isDone ? 'var(--accent)' : 'var(--border-glass-strong)',
                color: 'var(--accent-contrast)',
              }}
            >
              <AnimatePresence initial={false}>
                {isDone && (
                  <motion.span
                    initial={{ scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.4, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 550, damping: 26 }}
                    className="flex items-center justify-center"
                  >
                    <Check className="w-3 h-3" strokeWidth={3} />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.span>
          </button>

          {/* Main clickable content */}
          <button
            type="button"
            onClick={() => {
              if (Math.abs(swipeX) > 6) return;
              playSound('click');
              triggerHaptic('tap');
              onSelect(task.id);
            }}
            className="flex-1 min-w-0 text-left py-0.5 focus-visible:outline-2 rounded-lg"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`${isCompact ? 'text-sm' : 'text-[15px]'} font-medium truncate transition-opacity duration-150 ${
                  isDone ? 'line-through opacity-55' : ''
                }`}
                style={{ color: 'var(--text-primary)' }}
              >
                {task.title}
              </span>
            </div>

            {/* Unboxed Zero-Pill Metadata Line */}
            {!isCompact && (
              <div
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs"
                style={{ color: 'var(--text-muted)' }}
              >
                <PriorityIndicator priority={task.priority} />
                {isTopThree && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold whitespace-nowrap" style={{ color: 'var(--accent)' }}>
                      Top 3
                    </span>
                  </>
                )}
                {timeBlock && !isDone && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className="inline-flex items-center gap-1 font-mono-num whitespace-nowrap"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Clock className="w-3 h-3" />
                      {formatMinuteLabel(timeBlock.startMinute)} · {formatDurationLabel(timeBlock.durationMinutes)}
                    </span>
                  </>
                )}
                {category && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: category.color }}
                        aria-hidden="true"
                      />
                      <span>{category.name}</span>
                    </span>
                  </>
                )}
                {task.status === 'in_progress' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span style={{ color: 'var(--text-primary)' }} className="font-medium whitespace-nowrap">
                      In Progress
                    </span>
                  </>
                )}
                {due.label && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className="font-mono-num whitespace-nowrap"
                      style={{
                        color:
                          due.isOverdue && !isDone
                            ? '#e5484d'
                            : due.isToday && !isDone
                              ? 'var(--text-primary)'
                              : 'var(--text-muted)',
                      }}
                    >
                      {due.isOverdue && !isDone ? `Overdue · ${due.label}` : due.label}
                    </span>
                  </>
                )}
                {task.recurrence && task.recurrence !== 'none' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Repeat className="w-3 h-3" />
                      {RECURRENCE_LABELS[task.recurrence]}
                    </span>
                  </>
                )}
                {reminder.label && !isDone && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className="inline-flex items-center gap-1 font-mono-num whitespace-nowrap"
                      style={{ color: reminder.isDue ? '#e5953c' : undefined }}
                    >
                      <Bell className="w-3 h-3" />
                      {reminder.label}
                    </span>
                  </>
                )}
                {task.tags && task.tags.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5 flex-wrap">
                      {task.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          onClick={(e) => {
                            if (!onFilterTag) return;
                            e.stopPropagation();
                            onFilterTag(tag);
                          }}
                          className={`whitespace-nowrap ${onFilterTag ? 'hover:underline cursor-pointer' : ''}`}
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          #{tag}
                        </span>
                      ))}
                      {task.tags.length > 3 && (
                        <span className="font-mono-num">+{task.tags.length - 3}</span>
                      )}
                    </span>
                  </>
                )}
              </div>
            )}
          </button>

          {/* Compact inline metadata on right */}
          {isCompact && (
            <div className="hidden sm:flex items-center gap-2.5 text-[11px] font-mono-num shrink-0" style={{ color: 'var(--text-muted)' }}>
              {isTopThree && (
                <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                  Top 3
                </span>
              )}
              {timeBlock && !isDone && (
                <span>{formatMinuteLabel(timeBlock.startMinute)}</span>
              )}
              {task.recurrence !== 'none' && <Repeat className="w-3 h-3" />}
              {reminder.label && !isDone && <Bell className="w-3 h-3" />}
              {due.label && (
                <span style={{ color: due.isOverdue && !isDone ? '#e5484d' : undefined }}>
                  {due.label}
                </span>
              )}
              <PriorityIndicator priority={task.priority} showLabel={false} />
            </div>
          )}

          {/* Right actions */}
          <div className="flex items-center gap-1 shrink-0">
            {totalSubs > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  playSound('click');
                  triggerHaptic('tap');
                  setExpanded((v) => !v);
                }}
                title={`${doneSubs} of ${totalSubs} subtasks completed`}
                aria-label={`${expanded ? 'Collapse' : 'Expand'} subtasks (${doneSubs} of ${totalSubs} completed)`}
                aria-expanded={expanded}
                className={`flex items-center gap-1.5 rounded-full glass-btn whitespace-nowrap ${
                  isCompact ? 'h-7 pl-1 pr-1.5' : 'h-8 pl-1.5 pr-2'
                }`}
                style={{
                  color: doneSubs === totalSubs ? '#10b981' : 'var(--text-primary)',
                }}
              >
                <SubtaskProgressRing
                  done={doneSubs}
                  total={totalSubs}
                  size={isCompact ? 18 : 20}
                />
                <span className="text-[11px] font-mono-num font-semibold leading-none">
                  {doneSubs}/{totalSubs}
                </span>
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 opacity-75" />
                )}
              </button>
            )}
            {onToggleTopThree && !isDone && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleTopThree(task.id);
                }}
                aria-label={isTopThree ? 'Unpin from Top 3' : 'Pin to Today Top 3'}
                className={`hidden sm:flex items-center justify-center w-8 h-8 rounded-full transition-opacity ${
                  isTopThree
                    ? 'glass-btn-accent opacity-100'
                    : 'glass-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                }`}
                style={isTopThree ? undefined : { color: 'var(--text-secondary)' }}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocus(task.id);
              }}
              aria-label="Start focus session"
              className="hidden sm:flex items-center justify-center w-8 h-8 rounded-full glass-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              style={{ color: 'var(--text-primary)' }}
            >
              <Play className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(task.id);
              }}
              aria-label="Delete task"
              className="hidden sm:flex items-center justify-center w-8 h-8 rounded-full glass-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-red-400"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Expandable Inline Subtasks */}
        <AnimatePresence initial={false}>
          {expanded && totalSubs > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="px-4 pb-3 pt-1 border-t space-y-1.5"
              style={{ borderColor: 'var(--border-glass)' }}
            >
              {task.subtasks.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onToggleSubtask(task.id, sub.id)}
                  className="w-full flex items-center gap-2.5 py-1.5 px-2 rounded-lg text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors min-h-[36px]"
                >
                  <span
                    className="w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors"
                    style={{
                      backgroundColor: sub.completed ? 'var(--accent)' : 'transparent',
                      borderColor: sub.completed ? 'var(--accent)' : 'var(--border-glass-strong)',
                      color: 'var(--accent-contrast)',
                    }}
                  >
                    {sub.completed && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                  </span>
                  <span
                    className={`text-sm truncate ${sub.completed ? 'line-through opacity-55' : ''}`}
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {sub.title}
                  </span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
