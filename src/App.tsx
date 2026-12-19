import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  Bell,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Cloud,
  CloudOff,
  Columns3,
  Home,
  Inbox,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  Settings,
  SlidersHorizontal,
  Timer,
  Pause,
  Play,
  Undo2,
  X,
} from 'lucide-react';
import { useTaskStore } from './hooks/useTaskStore';
import { useOnlineStatus } from './hooks/usePWA';
import { useReminders } from './hooks/useReminders';
import { formatClock, PHASE_LABELS, usePomodoro } from './hooks/usePomodoro';
import { LiquidBackdrop } from './components/LiquidBackdrop';
import { Sidebar } from './components/Sidebar';
import { HomeHero } from './components/HomeHero';
import { PomodoroView } from './components/PomodoroView';
import { TaskRow } from './components/TaskRow';
import { BoardView } from './components/BoardView';
import { CalendarView } from './components/CalendarView';
import { TaskInspector } from './components/TaskInspector';
import { SyncModal } from './components/SyncModal';
import { SettingsModal } from './components/SettingsModal';
import { CommandBar } from './components/CommandBar';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SmartFilterModal } from './components/SmartFilterModal';
import { PRIORITY_META, THEME_MAP } from './lib/themes';
import { parseQuickTask, todayISO, tomorrowISO } from './lib/quickParse';
import { loadSavedFilters, matchesSavedFilter, persistSavedFilters } from './lib/savedFilters';
import { playSound } from './lib/audio';
import { triggerHaptic } from './lib/haptics';
import type { FilterScope, Priority, SavedFilter, SortMode, TaskStatus } from './types';

export default function App() {
  const isOnline = useOnlineStatus();
  const store = useTaskStore(isOnline);

  const [scope, setScope] = useState<FilterScope>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const pomodoro = usePomodoro({
    onNotify: (msg) => store.showNotice(msg),
  });

  const isFocusView = store.preferences.viewMode === 'focus';

  const handleSelectScope = (nextScope: FilterScope) => {
    setScope(nextScope);
    if (store.preferences.viewMode === 'focus') {
      store.updatePreferences({ viewMode: 'list' });
    }
  };

  const handleOpenTaskFocus = (taskId: string) => {
    pomodoro.startTaskFocus(taskId);
    store.updatePreferences({ viewMode: 'focus' });
    playSound('click');
    triggerHaptic('select');
  };
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [quickDraft, setQuickDraft] = useState('');
  const [quickPriority, setQuickPriority] = useState<Priority>('medium');
  const [quickDue, setQuickDue] = useState<string>('');
  const [quickOpen, setQuickOpen] = useState(false);

  const [showSync, setShowSync] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCommand, setShowCommand] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showNewFilter, setShowNewFilter] = useState(false);
  const [showFiltersPopover, setShowFiltersPopover] = useState(false);
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(() => loadSavedFilters());
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const quickInputRef = useRef<HTMLInputElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    persistSavedFilters(savedFilters);
  }, [savedFilters]);

  useEffect(() => {
    if (!showFiltersPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      if (filtersRef.current && !filtersRef.current.contains(e.target as Node)) {
        setShowFiltersPopover(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowFiltersPopover(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showFiltersPopover]);

  const handleSaveFilter = (filter: SavedFilter) => {
    setSavedFilters((prev) => [...prev, filter]);
    setScope(`filter:${filter.id}`);
    playSound('add');
    triggerHaptic('select');
  };

  const handleDeleteSavedFilter = (id: string) => {
    setSavedFilters((prev) => prev.filter((f) => f.id !== id));
    if (scope === `filter:${id}`) setScope('all');
    playSound('delete');
    triggerHaptic('tap');
  };

  const categoryMap = useMemo(
    () => new Map(store.categories.map((c) => [c.id, c])),
    [store.categories]
  );

  const selectedTask = useMemo(
    () => store.tasks.find((t) => t.id === selectedTaskId) ?? null,
    [store.tasks, selectedTaskId]
  );

  // Aggregate unique tags across tasks (show active counts, keep all used tags selectable)
  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of store.tasks) {
      for (const tag of task.tags) {
        const prev = counts.get(tag) ?? 0;
        counts.set(tag, prev + (task.status !== 'done' ? 1 : 0));
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [store.tasks]);

  const suggestedTags = useMemo(() => allTags.map((x) => x.tag), [allTags]);

  // Scheduled browser + in-app reminders
  useReminders({
    tasks: store.tasks,
    remindersEnabled: store.preferences.remindersEnabled,
    onTrigger: (task) => store.showNotice(`Reminder: ${task.title}`),
  });

  // Filter & sort tasks cleanly
  const today = todayISO();
  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const activeSavedFilter = scope.startsWith('filter:')
      ? savedFilters.find((f) => f.id === scope.slice('filter:'.length)) ?? null
      : null;

    let list = store.tasks.filter((t) => {
      if (scope === 'all' && t.status === 'done' && store.preferences.viewMode === 'list') {
        // Show active tasks in All Tasks list view; completed stay in Completed view
        // Keep Board and Calendar views showing all tasks including Done
        return false;
      }
      if (scope === 'today' && (t.status === 'done' || t.dueDate !== today)) return false;
      if (scope === 'upcoming' && (t.status === 'done' || !t.dueDate || t.dueDate <= today)) return false;
      if (scope === 'urgent' && (t.status === 'done' || t.priority !== 'urgent')) return false;
      if (scope === 'completed' && t.status !== 'done') return false;
      if (scope.startsWith('category:')) {
        const catId = scope.slice('category:'.length);
        if (t.categoryId !== catId) return false;
      }
      if (scope.startsWith('tag:')) {
        const tag = scope.slice('tag:'.length);
        if (!t.tags.includes(tag)) return false;
      }
      if (activeSavedFilter && !matchesSavedFilter(t, activeSavedFilter, today)) {
        return false;
      }
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.notes.toLowerCase().includes(q) &&
        !t.tags.some((tag) => tag.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });

    const sort = store.preferences.sortMode;
    list = [...list].sort((a, b) => {
      if (sort === 'priority') {
        return PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank || a.order - b.order;
      }
      if (sort === 'due') {
        if (!a.dueDate && !b.dueDate) return a.order - b.order;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate) || a.order - b.order;
      }
      if (sort === 'created') {
        return b.createdAt - a.createdAt;
      }
      return a.order - b.order || b.createdAt - a.createdAt;
    });
    return list;
  }, [store.tasks, scope, savedFilters, searchQuery, priorityFilter, store.preferences.sortMode, store.preferences.viewMode, today]);

  const completedInScope = useMemo(
    () => store.tasks.filter((t) => t.status === 'done').length,
    [store.tasks]
  );

  const scopeTitle = useMemo(() => {
    if (scope === 'all') return 'All Tasks';
    if (scope === 'today') return 'Today';
    if (scope === 'upcoming') return 'Upcoming';
    if (scope === 'urgent') return 'Urgent';
    if (scope === 'completed') return 'Completed';
    if (scope.startsWith('category:')) {
      const cat = categoryMap.get(scope.slice('category:'.length));
      return cat ? cat.name : 'Category';
    }
    if (scope.startsWith('tag:')) {
      return `#${scope.slice('tag:'.length)}`;
    }
    if (scope.startsWith('filter:')) {
      const sf = savedFilters.find((f) => f.id === scope.slice('filter:'.length));
      return sf ? sf.name : 'Smart Filter';
    }
    return 'All Tasks';
  }, [scope, categoryMap, savedFilters]);

  // Smoothly scroll keyboard-focused task row into view
  useEffect(() => {
    if (!focusedTaskId) return;
    const el = document.querySelector(`[data-task-id="${focusedTaskId}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [focusedTaskId]);

  // Global power-user keyboard navigation & shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommand((v) => !v);
        playSound('click');
        return;
      }

      if (e.key === 'Escape') {
        if (showCommand) setShowCommand(false);
        else if (showShortcuts) setShowShortcuts(false);
        else if (showNewFilter) setShowNewFilter(false);
        else if (showSync) setShowSync(false);
        else if (showSettings) setShowSettings(false);
        else if (selectedTaskId) setSelectedTaskId(null);
        else if (focusedTaskId) setFocusedTaskId(null);
        return;
      }

      if (isTyping || showCommand || showSync || showSettings || showShortcuts || showNewFilter) {
        return;
      }

      const key = e.key.toLowerCase();

      if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts(true);
        playSound('click');
        return;
      }

      if (e.key === '/' || key === 'n') {
        e.preventDefault();
        quickInputRef.current?.focus();
        return;
      }

      if (e.key === '1') {
        store.updatePreferences({ viewMode: 'list' });
        playSound('click');
        return;
      }
      if (e.key === '2') {
        store.updatePreferences({ viewMode: 'board' });
        playSound('click');
        return;
      }
      if (e.key === '3') {
        store.updatePreferences({ viewMode: 'calendar' });
        playSound('click');
        return;
      }
      if (e.key === '4') {
        store.updatePreferences({ viewMode: 'focus' });
        playSound('click');
        return;
      }

      // Row navigation in list view (j/k or ArrowUp/ArrowDown)
      if (filteredTasks.length === 0) return;

      if (key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        const cur = focusedTaskId ? filteredTasks.findIndex((t) => t.id === focusedTaskId) : -1;
        const nextIdx = cur < filteredTasks.length - 1 ? cur + 1 : 0;
        setFocusedTaskId(filteredTasks[nextIdx].id);
        return;
      }

      if (key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        const cur = focusedTaskId ? filteredTasks.findIndex((t) => t.id === focusedTaskId) : 0;
        const prevIdx = cur > 0 ? cur - 1 : filteredTasks.length - 1;
        setFocusedTaskId(filteredTasks[prevIdx].id);
        return;
      }

      const activeId = focusedTaskId || selectedTaskId;
      if (!activeId) return;

      if (key === 'x' || e.key === ' ') {
        e.preventDefault();
        store.toggleTaskComplete(activeId);
        return;
      }
      if (key === 'e' || e.key === 'Enter') {
        e.preventDefault();
        setSelectedTaskId(activeId);
        playSound('click');
        return;
      }
      if (key === 'f') {
        e.preventDefault();
        handleOpenTaskFocus(activeId);
        return;
      }
      if (key === 'd') {
        e.preventDefault();
        store.deleteTask(activeId);
        if (selectedTaskId === activeId) setSelectedTaskId(null);
        setFocusedTaskId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showCommand,
    showShortcuts,
    showNewFilter,
    showSync,
    showSettings,
    selectedTaskId,
    focusedTaskId,
    filteredTasks,
    store,
  ]);

  // DnD sensors for 120Hz mouse (Windows) & touch (Android)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const activeDragTask = activeDragId
    ? store.tasks.find((t) => t.id === activeDragId) ?? null
    : null;

  const handleListDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
    playSound('dragStart');
    triggerHaptic('dragStart');
  };

  const handleListDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDragId(null);
    if (!over || active.id === over.id) return;

    const oldIndex = filteredTasks.findIndex((t) => t.id === String(active.id));
    const newIndex = filteredTasks.findIndex((t) => t.id === String(over.id));
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(filteredTasks, oldIndex, newIndex);
    store.commitTaskOrders(reordered.map((t, idx) => ({ id: t.id, order: idx })));
    playSound('dragDrop');
    triggerHaptic('dragDrop');
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseQuickTask(quickDraft, store.categories);
    if (!parsed.title) return;

    const defaultCategory = scope.startsWith('category:')
      ? scope.slice('category:'.length)
      : store.categories[0]?.id;

    const defaultDue =
      scope === 'today' ? today : scope === 'upcoming' ? tomorrowISO() : quickDue;

    store.addTask({
      title: parsed.title,
      priority: parsed.priority ?? (scope === 'urgent' ? 'urgent' : quickPriority),
      categoryId: parsed.categoryId ?? defaultCategory,
      dueDate: parsed.dueDate ?? defaultDue,
      recurrence: parsed.recurrence ?? undefined,
      tags: scope.startsWith('tag:')
        ? Array.from(new Set([scope.slice('tag:'.length), ...parsed.tags])).slice(0, 8)
        : parsed.tags,
      status: scope === 'completed' ? 'done' : 'todo',
    });

    setQuickDraft('');
    setQuickDue('');
    setQuickPriority('medium');
    setQuickOpen(false);
  };

  const handleToggleSubtask = (taskId: string, subtaskId: string) => {
    const target = store.tasks.find((t) => t.id === taskId);
    if (!target) return;
    const next = target.subtasks.map((s) =>
      s.id === subtaskId ? { ...s, completed: !s.completed } : s
    );
    store.updateTask(taskId, { subtasks: next });
    playSound('subtask');
    triggerHaptic('tap');
  };

  const handleBoardQuickAdd = (raw: string, status: TaskStatus) => {
    const parsed = parseQuickTask(raw, store.categories);
    if (!parsed.title) return;
    const defaultCategory = scope.startsWith('category:')
      ? scope.slice('category:'.length)
      : store.categories[0]?.id;
    store.addTask({
      title: parsed.title,
      priority: parsed.priority ?? 'medium',
      categoryId: parsed.categoryId ?? defaultCategory,
      dueDate: parsed.dueDate ?? '',
      recurrence: parsed.recurrence ?? undefined,
      tags: scope.startsWith('tag:')
        ? Array.from(new Set([scope.slice('tag:'.length), ...parsed.tags])).slice(0, 8)
        : parsed.tags,
      status,
    });
  };

  const activeFilterCount =
    (priorityFilter !== 'all' ? 1 : 0) +
    (store.preferences.sortMode !== 'manual' ? 1 : 0);

  const topNavItems: Array<{ id: FilterScope; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'today', label: 'Today' },
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'urgent', label: 'Urgent' },
    { id: 'completed', label: 'Done' },
  ];

  const isDarkMode = (THEME_MAP[store.preferences.themeId]?.mode ?? 'dark') === 'dark';

  return (
    <MotionConfig reducedMotion={store.preferences.reducedMotion ? 'always' : 'user'}>
      <div className="min-h-screen flex flex-col relative">
        <LiquidBackdrop />

        {/* Minimal Architectural Top Bar */}
        <header
          className="sticky top-0 z-30 h-[56px] px-4 sm:px-6 flex items-center justify-between gap-4 border-b"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 76%, transparent)',
            backdropFilter: 'blur(26px) saturate(145%)',
            WebkitBackdropFilter: 'blur(26px) saturate(145%)',
            borderColor: 'var(--border-glass)',
          }}
        >
          {/* Left: Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setScope('all');
              store.updatePreferences({ viewMode: 'list' });
              playSound('click');
            }}
            className="text-[17px] font-display font-extrabold tracking-[0.18em] whitespace-nowrap shrink-0 hover:opacity-80 transition-opacity"
            style={{ color: 'var(--text-primary)' }}
          >
            ACE
          </button>

          {/* Center: Quiet Command Trigger (desktop) */}
          <button
            type="button"
            onClick={() => {
              setShowCommand(true);
              playSound('click');
            }}
            className="hidden md:flex items-center justify-between gap-6 w-full max-w-[340px] h-9 px-3.5 rounded-full border text-xs transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
            style={{
              backgroundColor: 'var(--bg-glass)',
              borderColor: 'var(--border-glass)',
              color: 'var(--text-muted)',
            }}
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Search tasks or run command…</span>
            </span>
            <kbd
              className="text-[10px] font-mono-num px-1.5 py-0.5 rounded border shrink-0"
              style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-muted)' }}
            >
              ⌘K
            </kbd>
          </button>

          {/* Right: Actions (theme switching lives inside Settings) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowSync(true);
                playSound('click');
                triggerHaptic('tap');
              }}
              aria-label="Open Cloud Sync"
              className="hidden sm:inline-flex lg:hidden items-center justify-center w-9 h-9 rounded-full border transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
              style={{
                backgroundColor: 'var(--bg-glass)',
                borderColor: 'var(--border-glass)',
                color: store.sync.status === 'synced' ? '#10b981' : 'var(--text-secondary)',
              }}
            >
              <Cloud className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSettings(true);
                playSound('click');
                triggerHaptic('tap');
              }}
              aria-label="Open Settings"
              className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-full border transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:scale-95"
              style={{
                backgroundColor: 'var(--bg-glass)',
                borderColor: 'var(--border-glass)',
                color: 'var(--text-primary)',
              }}
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCommand(true);
                playSound('click');
                triggerHaptic('tap');
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 sm:px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-transform active:scale-95"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-contrast)',
              }}
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              New Task
            </button>
          </div>
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 pt-4 pb-24 lg:pb-8 flex gap-5 items-start">
          {/* Desktop Sidebar */}
          <Sidebar
            scope={scope}
            onSelectScope={handleSelectScope}
            tasks={store.tasks}
            categories={store.categories}
            allTags={allTags}
            savedFilters={savedFilters}
            completionLog={store.completionLog}
            onAddCategory={store.addCategory}
            onDeleteCategory={store.deleteCategory}
            onOpenNewFilter={() => {
              setShowNewFilter(true);
              playSound('click');
            }}
            onDeleteSavedFilter={handleDeleteSavedFilter}
            onOpenShortcuts={() => {
              setShowShortcuts(true);
              playSound('click');
            }}
            onOpenThemes={() => {
              setShowSettings(true);
              playSound('click');
            }}
            onOpenSync={() => {
              setShowSync(true);
              playSound('click');
            }}
            onOpenFocus={() => {
              store.updatePreferences({ viewMode: 'focus' });
            }}
            isFocusView={isFocusView}
            focusLabel={pomodoro.isDirty ? formatClock(pomodoro.remaining) : null}
            focusRunning={pomodoro.running}
            syncStatus={store.sync.status}
          />

          {/* Center Canvas */}
          <section className="flex-1 min-w-0 space-y-5">
            {/* Editorial Home Hero / Compact Scope Header */}
            {isFocusView ? (
              <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <p
                    className="text-[11px] font-medium uppercase tracking-[0.12em] mb-1"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Pomodoro Studio
                  </p>
                  <h1
                    className="text-[28px] sm:text-[34px] leading-tight font-display font-bold tracking-tight"
                    style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
                  >
                    Focus Timer
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    store.updatePreferences({ viewMode: 'list' });
                    playSound('click');
                  }}
                  className="h-9 px-3.5 rounded-full text-xs font-medium border hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                  style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
                >
                  Back to Tasks
                </button>
              </div>
            ) : (
              <HomeHero
                scope={scope}
                scopeTitle={scopeTitle}
                filteredCount={filteredTasks.length}
                tasks={store.tasks}
                completionLog={store.completionLog}
                completedInScope={completedInScope}
                onSelectScope={handleSelectScope}
                onSelectTask={setSelectedTaskId}
                onFocusTask={handleOpenTaskFocus}
                onClearCompleted={store.clearCompleted}
              />
            )}

            {/* Mobile / Tablet Minimal Underline Scope Tabs + Unboxed Secondary Links */}
            {!isFocusView && (
            <div className="lg:hidden space-y-2.5">
              <div
                className="flex items-center gap-5 overflow-x-auto border-b -mx-4 px-4"
                style={{ borderColor: 'var(--border-glass)' }}
              >
                {topNavItems.map((item) => {
                  const active = scope === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setScope(item.id);
                        playSound('click');
                        triggerHaptic('select');
                      }}
                      className="relative pb-2.5 text-[13px] whitespace-nowrap shrink-0 transition-colors"
                      style={{
                        color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                        fontWeight: active ? 600 : 500,
                      }}
                    >
                      {item.label}
                      {active && (
                        <motion.span
                          layoutId="mobile-scope-underline"
                          transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                          className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full"
                          style={{ backgroundColor: 'var(--accent)' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {(store.categories.length > 0 || savedFilters.length > 0 || allTags.length > 0) && (
                <div className="flex items-center gap-4 overflow-x-auto -mx-4 px-4 text-xs">
                  {store.categories.map((cat) => {
                    const s: FilterScope = `category:${cat.id}`;
                    const active = scope === s;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setScope(active ? 'all' : s);
                          playSound('click');
                          triggerHaptic('select');
                        }}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 py-0.5 transition-colors"
                        style={{
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: cat.color }} />
                        {cat.name}
                      </button>
                    );
                  })}
                  {savedFilters.map((filter) => {
                    const s: FilterScope = `filter:${filter.id}`;
                    const active = scope === s;
                    return (
                      <button
                        key={filter.id}
                        type="button"
                        onClick={() => {
                          setScope(active ? 'all' : s);
                          playSound('click');
                          triggerHaptic('select');
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 py-0.5 transition-colors"
                        style={{
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        <SlidersHorizontal className="w-3 h-3 opacity-70" />
                        {filter.name}
                      </button>
                    );
                  })}
                  {allTags.slice(0, 8).map(({ tag }) => {
                    const s: FilterScope = `tag:${tag}`;
                    const active = scope === s;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setScope(active ? 'all' : s);
                          playSound('click');
                          triggerHaptic('select');
                        }}
                        className="whitespace-nowrap shrink-0 py-0.5 transition-colors"
                        style={{
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            )}

            {/* Elevated Smart Quick-Add Composer (hidden in dedicated Focus view) */}
            {!isFocusView && (
            <form
              onSubmit={handleQuickSubmit}
              className="liquid-glass rounded-[22px] px-3.5 py-2.5 sm:px-4 sm:py-3 transition-shadow focus-within:ring-1"
              style={{ '--tw-ring-color': 'var(--accent-ring)' } as React.CSSProperties}
            >
              <div className="flex items-center gap-3">
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Plus className="w-4 h-4" strokeWidth={2.2} />
                </span>
                <input
                  ref={quickInputRef}
                  value={quickDraft}
                  onFocus={() => setQuickOpen(true)}
                  onChange={(e) => setQuickDraft(e.target.value)}
                  placeholder="Capture a task… !urgent #work +tag @today ~daily"
                  maxLength={200}
                  className="flex-1 bg-transparent text-sm sm:text-[15px] focus:outline-none min-w-0 placeholder:opacity-70"
                  style={{ color: 'var(--text-primary)' }}
                />
                {quickDraft.trim() ? (
                  <button
                    type="submit"
                    className="px-3.5 h-8 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-transform active:scale-95"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-contrast)',
                    }}
                  >
                    Add
                  </button>
                ) : (
                  <kbd
                    className="hidden sm:inline-flex items-center justify-center px-2 h-6 rounded-md text-[10px] font-mono-num border shrink-0"
                    style={{ borderColor: 'var(--border-glass)', color: 'var(--text-muted)' }}
                  >
                    /
                  </kbd>
                )}
              </div>

              <AnimatePresence initial={false}>
                {quickOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.14 }}
                    className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-2.5 border-t"
                    style={{ borderColor: 'var(--border-glass)' }}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['urgent', 'high', 'medium', 'low'] as Priority[]).map((p) => {
                        const active = quickPriority === p;
                        const meta = PRIORITY_META[p];
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setQuickPriority(p)}
                            className="px-2.5 py-1 rounded-full text-xs font-medium border transition-colors"
                            style={{
                              backgroundColor: active ? meta.bg : 'transparent',
                              borderColor: active ? meta.color : 'var(--border-glass)',
                              color: active ? meta.color : 'var(--text-muted)',
                            }}
                          >
                            {meta.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setQuickDue(quickDue === today ? '' : today)}
                        className="px-2.5 py-1 rounded-full text-xs font-medium border transition-colors"
                        style={{
                          backgroundColor: quickDue === today ? 'var(--accent-soft)' : 'transparent',
                          borderColor: quickDue === today ? 'var(--accent-ring)' : 'var(--border-glass)',
                          color: quickDue === today ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickDue(quickDue === tomorrowISO() ? '' : tomorrowISO())}
                        className="px-2.5 py-1 rounded-full text-xs font-medium border transition-colors"
                        style={{
                          backgroundColor: quickDue === tomorrowISO() ? 'var(--accent-soft)' : 'transparent',
                          borderColor: quickDue === tomorrowISO() ? 'var(--accent-ring)' : 'var(--border-glass)',
                          color: quickDue === tomorrowISO() ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        Tomorrow
                      </button>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <span className="hidden sm:inline">Enter to add · Esc to close</span>
                      <button
                        type="button"
                        onClick={() => setQuickOpen(false)}
                        className="p-1 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10"
                        aria-label="Hide options"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </form>
            )}

            {/* Streamlined Workspace Toolbar */}
            <div className="flex items-center justify-between gap-2.5 pt-0.5">
              {/* Sliding View Switch */}
              <div
                className="relative inline-flex items-center p-1 rounded-full border"
                style={{
                  backgroundColor: 'var(--bg-glass)',
                  borderColor: 'var(--border-glass)',
                }}
              >
                {(
                  [
                    { id: 'list', label: 'List', shortLabel: 'List', icon: List },
                    { id: 'board', label: 'Board', shortLabel: 'Board', icon: Columns3 },
                    { id: 'calendar', label: 'Calendar', shortLabel: 'Plan', icon: CalendarDays },
                    { id: 'focus', label: 'Focus', shortLabel: 'Focus', icon: Timer },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = store.preferences.viewMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        store.updatePreferences({ viewMode: item.id });
                        playSound('click');
                        triggerHaptic('select');
                      }}
                      className="relative inline-flex items-center gap-1.5 h-7 px-2.5 sm:px-3 rounded-full text-xs font-medium whitespace-nowrap transition-colors"
                      style={{
                        color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                      }}
                    >
                      {active && (
                        <motion.span
                          layoutId="workspace-view-pill"
                          transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                          className="absolute inset-0 rounded-full"
                          style={{ backgroundColor: 'var(--accent)' }}
                        />
                      )}
                      <Icon className="relative z-10 w-3.5 h-3.5" />
                      <span className="relative z-10 sm:hidden">{item.shortLabel}</span>
                      <span className="relative z-10 hidden sm:inline">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Right: Compact Search + Collapsible Filters Popover (hidden in Focus view) */}
              {!isFocusView && (
              <div className="flex items-center gap-2 shrink-0">
                <div className="relative hidden sm:block">
                  <Search
                    className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter…"
                    className="w-36 lg:w-44 h-9 pl-8 pr-7 rounded-full text-xs border focus-visible:outline-1 transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-glass)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear filter"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div ref={filtersRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFiltersPopover((v) => !v);
                      playSound('click');
                      triggerHaptic('tap');
                    }}
                    aria-expanded={showFiltersPopover}
                    aria-label="Filter and view options"
                    className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-full text-xs font-medium border transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                    style={{
                      backgroundColor: showFiltersPopover || activeFilterCount > 0 ? 'var(--accent-soft)' : 'var(--bg-glass)',
                      borderColor: showFiltersPopover || activeFilterCount > 0 ? 'var(--accent-ring)' : 'var(--border-glass)',
                      color: showFiltersPopover || activeFilterCount > 0 ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">View</span>
                    {activeFilterCount > 0 && (
                      <span
                        className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[10px] font-mono-num font-semibold"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                      >
                        {activeFilterCount}
                      </span>
                    )}
                  </button>

                  <AnimatePresence>
                    {showFiltersPopover && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.97 }}
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute right-0 top-[calc(100%+8px)] z-30 w-[264px] liquid-glass-strong rounded-2xl p-3.5 space-y-3.5 shadow-2xl"
                      >
                        {/* Mobile search */}
                        <div className="relative sm:hidden">
                          <Search
                            className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                            style={{ color: 'var(--text-muted)' }}
                          />
                          <input
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Filter tasks…"
                            className="w-full h-9 pl-8 pr-7 rounded-xl text-xs border focus-visible:outline-1"
                            style={{
                              backgroundColor: 'var(--bg-input)',
                              borderColor: 'var(--border-glass)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          {searchQuery && (
                            <button
                              type="button"
                              onClick={() => setSearchQuery('')}
                              aria-label="Clear filter"
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        {/* Priority */}
                        <div className="space-y-1.5">
                          <span className="block text-[11px] font-medium px-1" style={{ color: 'var(--text-muted)' }}>
                            Priority
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {(['all', 'urgent', 'high', 'medium', 'low'] as const).map((p) => {
                              const active = priorityFilter === p;
                              return (
                                <button
                                  key={p}
                                  type="button"
                                  onClick={() => {
                                    setPriorityFilter(p);
                                    playSound('click');
                                  }}
                                  className="px-2.5 py-1 rounded-full text-xs font-medium border capitalize transition-colors"
                                  style={{
                                    backgroundColor: active ? 'var(--accent)' : 'transparent',
                                    borderColor: active ? 'var(--accent)' : 'var(--border-glass)',
                                    color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                                  }}
                                >
                                  {p}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Sort */}
                        <div className="space-y-1.5 pt-2.5 border-t" style={{ borderColor: 'var(--border-glass)' }}>
                          <span className="block text-[11px] font-medium px-1" style={{ color: 'var(--text-muted)' }}>
                            Sort by
                          </span>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(
                              [
                                { id: 'manual', label: 'Manual' },
                                { id: 'priority', label: 'Priority' },
                                { id: 'due', label: 'Due date' },
                                { id: 'created', label: 'Newest' },
                              ] as Array<{ id: SortMode; label: string }>
                            ).map((opt) => {
                              const active = store.preferences.sortMode === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    store.updatePreferences({ sortMode: opt.id });
                                    playSound('click');
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl text-xs font-medium border text-left transition-colors"
                                  style={{
                                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                                    borderColor: active ? 'var(--accent-ring)' : 'var(--border-glass)',
                                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                  }}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Density */}
                        <div className="flex items-center justify-between pt-2.5 border-t px-1" style={{ borderColor: 'var(--border-glass)' }}>
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                            <Rows3 className="w-3.5 h-3.5" />
                            Compact rows
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={store.preferences.density === 'compact'}
                            onClick={() => {
                              store.updatePreferences({
                                density: store.preferences.density === 'compact' ? 'comfortable' : 'compact',
                              });
                              playSound('click');
                              triggerHaptic('select');
                            }}
                            className="relative w-10 h-6 rounded-full transition-colors border"
                            style={{
                              backgroundColor: store.preferences.density === 'compact' ? 'var(--accent)' : 'var(--bg-glass)',
                              borderColor: 'var(--border-glass-strong)',
                            }}
                          >
                            <span
                              className="block w-4 h-4 rounded-full transition-transform"
                              style={{
                                backgroundColor: store.preferences.density === 'compact' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                                transform: store.preferences.density === 'compact' ? 'translateX(18px)' : 'translateX(3px)',
                              }}
                            />
                          </button>
                        </div>

                        {activeFilterCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPriorityFilter('all');
                              store.updatePreferences({ sortMode: 'manual' });
                              playSound('click');
                            }}
                            className="w-full py-1.5 rounded-xl text-xs font-medium text-center border hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                            style={{ borderColor: 'var(--border-glass)', color: 'var(--text-muted)' }}
                          >
                            Reset view filters
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
              )}
            </div>

            {/* Quiet Active Filter Summary (only when filtering outside Focus view) */}
            {!isFocusView && (searchQuery || priorityFilter !== 'all') && (
              <div className="flex flex-wrap items-center gap-2 text-xs px-1" style={{ color: 'var(--text-muted)' }}>
                <span className="font-mono-num">
                  {filteredTasks.length} {filteredTasks.length === 1 ? 'result' : 'results'}
                </span>
                {priorityFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setPriorityFilter('all')}
                    className="inline-flex items-center gap-1 hover:underline underline-offset-4"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    · {priorityFilter} <X className="w-3 h-3" />
                  </button>
                )}
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="inline-flex items-center gap-1 hover:underline underline-offset-4"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    · “{searchQuery}” <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {/* Main Task Surface: List, Board, Calendar, or Focus */}
            {isFocusView ? (
              <PomodoroView
                pomodoro={pomodoro}
                tasks={store.tasks}
                onToggleComplete={store.toggleTaskComplete}
                onToggleSubtask={handleToggleSubtask}
                onSelectTask={setSelectedTaskId}
              />
            ) : store.preferences.viewMode === 'calendar' ? (
              <CalendarView
                tasks={filteredTasks}
                categories={store.categories}
                selectedId={selectedTaskId}
                onSelect={setSelectedTaskId}
                onToggleComplete={store.toggleTaskComplete}
                onReschedule={(taskId, dueDate) => store.updateTask(taskId, { dueDate })}
                onQuickAddOnDate={(title, dueDate) => {
                  const parsed = parseQuickTask(title, store.categories);
                  const defaultCategory = scope.startsWith('category:')
                    ? scope.slice('category:'.length)
                    : store.categories[0]?.id;
                  store.addTask({
                    title: parsed.title || title,
                    priority: parsed.priority ?? 'medium',
                    categoryId: parsed.categoryId ?? defaultCategory,
                    dueDate,
                    recurrence: parsed.recurrence ?? undefined,
                    tags: parsed.tags,
                  });
                }}
              />
            ) : store.preferences.viewMode === 'board' ? (
              <BoardView
                tasks={filteredTasks}
                categories={store.categories}
                selectedId={selectedTaskId}
                density={store.preferences.density}
                onSelect={setSelectedTaskId}
                onToggleComplete={store.toggleTaskComplete}
                onQuickAdd={handleBoardQuickAdd}
                onCommitOrders={store.commitTaskOrders}
              />
            ) : filteredTasks.length === 0 ? (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="liquid-glass rounded-[26px] py-16 px-6 text-center flex flex-col items-center gap-3"
              >
                <div
                  className="w-11 h-11 rounded-full flex items-center justify-center mb-1"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {scope === 'completed' ? (
                    <CheckCircle2 className="w-5 h-5" strokeWidth={1.8} />
                  ) : (
                    <Inbox className="w-5 h-5" strokeWidth={1.8} />
                  )}
                </div>
                <p
                  className="text-lg font-display font-semibold tracking-tight"
                  style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
                >
                  {searchQuery || priorityFilter !== 'all'
                    ? 'No matching tasks'
                    : scope === 'completed'
                    ? 'Nothing completed yet'
                    : 'Everything is clear'}
                </p>
                <p className="text-sm max-w-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {searchQuery || priorityFilter !== 'all'
                    ? 'Try clearing your search or priority filter to see everything.'
                    : 'Add a task above to plan your day, or press Ctrl+K for quick actions.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (searchQuery || priorityFilter !== 'all') {
                      setSearchQuery('');
                      setPriorityFilter('all');
                    } else {
                      quickInputRef.current?.focus();
                    }
                  }}
                  className="mt-2 inline-flex items-center gap-1.5 h-9 px-5 rounded-full text-xs font-semibold transition-transform active:scale-95"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {searchQuery || priorityFilter !== 'all' ? 'Reset filters' : 'Add a task'}
                </button>
              </motion.div>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleListDragStart}
                onDragEnd={handleListDragEnd}
              >
                <SortableContext
                  items={filteredTasks.map((t) => t.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className={store.preferences.density === 'compact' ? 'space-y-1.5' : 'space-y-2.5'}>
                    {filteredTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        category={categoryMap.get(task.categoryId)}
                        isSelected={selectedTaskId === task.id}
                        isFocused={focusedTaskId === task.id}
                        density={store.preferences.density}
                        onSelect={setSelectedTaskId}
                        onToggleComplete={store.toggleTaskComplete}
                        onToggleSubtask={handleToggleSubtask}
                        onFilterTag={(tag) => setScope(`tag:${tag}`)}
                        onFocus={handleOpenTaskFocus}
                        onDelete={store.deleteTask}
                      />
                    ))}
                  </div>
                </SortableContext>

                <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
                  {activeDragTask ? (
                    <TaskRow
                      task={activeDragTask}
                      category={categoryMap.get(activeDragTask.categoryId)}
                      isSelected={false}
                      density={store.preferences.density}
                      onSelect={() => {}}
                      onToggleComplete={() => {}}
                      onToggleSubtask={() => {}}
                      onFocus={() => {}}
                      onDelete={() => {}}
                      isOverlay
                    />
                  ) : null}
                </DragOverlay>
              </DndContext>
            )}
          </section>

          {/* Desktop Right Inspector / Mobile Bottom Sheet */}
          <TaskInspector
            task={selectedTask}
            categories={store.categories}
            suggestedTags={suggestedTags}
            remindersEnabled={store.preferences.remindersEnabled}
            onEnableReminders={() => store.updatePreferences({ remindersEnabled: true })}
            onClose={() => setSelectedTaskId(null)}
            onUpdate={store.updateTask}
            onDelete={store.deleteTask}
            onFocus={handleOpenTaskFocus}
          />
        </main>

        {/* Mobile Floating Liquid Glass Pill Dock + Inline Task Add Button */}
        <div className="lg:hidden fixed bottom-3 inset-x-3 z-30 pb-safe pointer-events-none flex items-center justify-center gap-2.5 max-w-[460px] mx-auto">
          <nav
            aria-label="Primary navigation"
            className="pointer-events-auto relative flex-1 h-[58px] rounded-full p-1.5 grid grid-cols-5 items-center border"
            style={{
              backgroundColor: isDarkMode
                ? 'rgba(14, 14, 16, 0.76)'
                : 'rgba(255, 255, 255, 0.78)',
              backdropFilter: 'blur(30px) saturate(190%)',
              WebkitBackdropFilter: 'blur(30px) saturate(190%)',
              borderColor: isDarkMode
                ? 'rgba(255, 255, 255, 0.14)'
                : 'rgba(17, 17, 19, 0.09)',
              boxShadow: isDarkMode
                ? 'inset 0 1px 0 rgba(255, 255, 255, 0.22), inset 0 -1px 0 rgba(255, 255, 255, 0.04), 0 18px 42px rgba(0, 0, 0, 0.62)'
                : 'inset 0 1px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(17, 17, 19, 0.04), 0 16px 38px rgba(17, 17, 19, 0.14)',
            }}
          >
            {(
              [
                {
                  id: 'list',
                  label: 'Home',
                  icon: Home,
                  active: !showSync && !showSettings && store.preferences.viewMode === 'list',
                  animate: { y: -1, scale: 1.08, rotate: 0 },
                  onClick: () => {
                    store.updatePreferences({ viewMode: 'list' });
                    setScope('all');
                    playSound('click');
                    triggerHaptic('select');
                  },
                },
                {
                  id: 'board',
                  label: 'Board',
                  icon: LayoutGrid,
                  active: !showSync && !showSettings && store.preferences.viewMode === 'board',
                  animate: { y: -1, scale: 1.08, rotate: 0 },
                  onClick: () => {
                    store.updatePreferences({ viewMode: 'board' });
                    playSound('click');
                    triggerHaptic('select');
                  },
                },
                {
                  id: 'calendar',
                  label: 'Plan',
                  icon: CalendarRange,
                  active: !showSync && !showSettings && store.preferences.viewMode === 'calendar',
                  animate: { y: -1, scale: 1.08, rotate: 0 },
                  onClick: () => {
                    store.updatePreferences({ viewMode: 'calendar' });
                    playSound('click');
                    triggerHaptic('select');
                  },
                },
                {
                  id: 'sync',
                  label: 'Sync',
                  icon: RefreshCw,
                  active: showSync,
                  badge: store.sync.status === 'synced',
                  animate: { y: -1, scale: 1.06, rotate: 180 },
                  onClick: () => {
                    setShowSync(true);
                    playSound('click');
                    triggerHaptic('tap');
                  },
                },
                {
                  id: 'settings',
                  label: 'Settings',
                  icon: Settings,
                  active: showSettings,
                  animate: { y: -1, scale: 1.06, rotate: 60 },
                  onClick: () => {
                    setShowSettings(true);
                    playSound('click');
                    triggerHaptic('tap');
                  },
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  transition={{ type: 'spring', stiffness: 560, damping: 26 }}
                  onClick={item.onClick}
                  aria-label={item.label}
                  className="relative h-full rounded-full flex flex-col items-center justify-center gap-0.5 select-none"
                  style={{
                    color: item.active
                      ? isDarkMode
                        ? '#FFFFFF'
                        : '#111113'
                      : isDarkMode
                      ? 'rgba(255, 255, 255, 0.54)'
                      : 'rgba(17, 17, 19, 0.5)',
                  }}
                >
                  {item.active && (
                    <motion.span
                      layoutId="mobile-nav-liquid-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.68 }}
                      className="absolute inset-0 rounded-full border"
                      style={{
                        background: isDarkMode
                          ? 'linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.08) 100%)'
                          : 'linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(17,17,19,0.05) 100%)',
                        borderColor: isDarkMode
                          ? 'rgba(255, 255, 255, 0.24)'
                          : 'rgba(17, 17, 19, 0.08)',
                        boxShadow: isDarkMode
                          ? 'inset 0 1px 0 rgba(255, 255, 255, 0.36), 0 4px 14px rgba(0, 0, 0, 0.35)'
                          : 'inset 0 1px 0 rgba(255, 255, 255, 1), 0 3px 10px rgba(17, 17, 19, 0.09)',
                      }}
                    />
                  )}
                  <motion.span
                    animate={item.active ? item.animate : { y: 0, scale: 1, rotate: 0 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                    className="relative z-10 flex items-center justify-center"
                  >
                    <Icon
                      className="w-[18px] h-[18px]"
                      strokeWidth={item.active ? 2.25 : 1.8}
                    />
                    {'badge' in item && item.badge && (
                      <span
                        className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: '#10b981' }}
                      />
                    )}
                  </motion.span>
                  <motion.span
                    animate={{
                      opacity: item.active ? 1 : 0.78,
                      y: item.active ? -0.5 : 0,
                    }}
                    transition={{ duration: 0.16 }}
                    className={`relative z-10 text-[9.5px] leading-none tracking-tight ${
                      item.active ? 'font-semibold' : 'font-medium'
                    }`}
                  >
                    {item.label}
                  </motion.span>
                </motion.button>
              );
            })}
          </nav>

          {/* Inline Right-Side Liquid Add Task Button */}
          <motion.button
            type="button"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.86, rotate: 90 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            onClick={() => {
              setShowCommand(true);
              playSound('click');
              triggerHaptic('tap');
            }}
            aria-label="Add new task"
            className="pointer-events-auto w-[58px] h-[58px] rounded-full shrink-0 flex items-center justify-center border select-none"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-contrast)',
              borderColor: isDarkMode
                ? 'rgba(255, 255, 255, 0.36)'
                : 'rgba(255, 255, 255, 0.16)',
              boxShadow: isDarkMode
                ? 'inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 16px 38px rgba(0, 0, 0, 0.65)'
                : 'inset 0 1px 0 rgba(255, 255, 255, 0.25), 0 16px 34px rgba(17, 17, 19, 0.3)',
            }}
          >
            <Plus className="w-6 h-6" strokeWidth={2.4} />
          </motion.button>
        </div>

        {/* Notice Toast (Recurring task rollover & due reminders) */}
        <AnimatePresence>
          {store.notice && (
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              className="fixed top-[64px] sm:top-[68px] left-1/2 -translate-x-1/2 z-40 liquid-glass-strong rounded-2xl px-4 py-2.5 flex items-center gap-2.5 shadow-2xl max-w-[92vw]"
            >
              <Bell className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <span className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                {store.notice.message}
              </span>
              <button
                type="button"
                onClick={store.dismissNotice}
                aria-label="Dismiss notice"
                className="p-0.5 rounded hover:bg-black/[0.06] dark:hover:bg-white/10 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Real Offline Indicator (only visible when genuinely offline) */}
        <AnimatePresence>
          {!isOnline && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              className="fixed bottom-[84px] lg:bottom-5 left-4 z-40 inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs font-medium bg-amber-500/90 text-slate-950 shadow-lg backdrop-blur-md"
            >
              <CloudOff className="w-3.5 h-3.5" />
              Offline mode — changes saved locally
            </motion.div>
          )}
        </AnimatePresence>

        {/* Undo Delete Toast */}
        <AnimatePresence>
          {store.undoItem && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              className="fixed bottom-[84px] lg:bottom-6 left-1/2 -translate-x-1/2 z-50 liquid-glass-strong rounded-2xl px-4 py-2.5 flex items-center gap-3 shadow-2xl"
            >
              <span className="text-xs font-medium truncate max-w-[180px]" style={{ color: 'var(--text-primary)' }}>
                Deleted “{store.undoItem.task.title}”
              </span>
              <button
                type="button"
                onClick={store.undoDelete}
                className="inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap"
                style={{ color: 'var(--accent)' }}
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={store.dismissUndo}
                aria-label="Dismiss"
                className="p-0.5 rounded hover:bg-black/[0.06] dark:hover:bg-white/10"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Modals & Overlays */}
        <SyncModal
          open={showSync}
          onClose={() => setShowSync(false)}
          sync={store.sync}
          onEnable={store.enableCloudSync}
          onJoin={store.joinCloudSpace}
          onDisconnect={store.disconnectCloudSync}
          onRename={store.renameSyncSpace}
        />

        <SettingsModal
          open={showSettings}
          onClose={() => setShowSettings(false)}
          preferences={store.preferences}
          sync={store.sync}
          onUpdate={store.updatePreferences}
          onOpenSync={() => setShowSync(true)}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onExportJSON={store.exportJSON}
          onExportCSV={store.exportCSV}
          onImportJSON={store.importJSON}
        />

        <ShortcutsModal
          open={showShortcuts}
          onClose={() => setShowShortcuts(false)}
        />

        <SmartFilterModal
          open={showNewFilter}
          onClose={() => setShowNewFilter(false)}
          categories={store.categories}
          tags={suggestedTags}
          onSave={handleSaveFilter}
        />

        {/* Floating Mini Pomodoro Pill when away from Focus view */}
        <AnimatePresence>
          {pomodoro.isDirty && !isFocusView && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              className="fixed bottom-[86px] lg:bottom-6 right-4 lg:right-6 z-40 liquid-glass-strong rounded-full pl-3.5 pr-1.5 py-1.5 flex items-center gap-2.5 shadow-2xl border"
              style={{
                borderColor: pomodoro.phase === 'focus' ? 'var(--border-glass-strong)' : 'rgba(16, 185, 129, 0.38)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  store.updatePreferences({ viewMode: 'focus' });
                  playSound('click');
                }}
                className="flex items-center gap-2"
                aria-label="Open Pomodoro Focus Timer"
              >
                <Timer
                  className="w-3.5 h-3.5"
                  style={{ color: pomodoro.phase === 'focus' ? 'var(--text-primary)' : '#10b981' }}
                />
                <span className="text-xs font-mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {formatClock(pomodoro.remaining)}
                </span>
                <span className="hidden sm:inline text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {PHASE_LABELS[pomodoro.phase]}
                </span>
              </button>
              <button
                type="button"
                onClick={pomodoro.toggle}
                aria-label={pomodoro.running ? 'Pause timer' : 'Resume timer'}
                className="w-7 h-7 rounded-full flex items-center justify-center transition-transform active:scale-90"
                style={{
                  backgroundColor: pomodoro.phase === 'focus' ? 'var(--accent)' : '#10b981',
                  color: pomodoro.phase === 'focus' ? 'var(--accent-contrast)' : '#04120b',
                }}
              >
                {pomodoro.running ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <CommandBar
          open={showCommand}
          onClose={() => setShowCommand(false)}
          tasks={store.tasks}
          categories={store.categories}
          viewMode={store.preferences.viewMode}
          soundEnabled={store.preferences.soundEnabled}
          onCreateTask={store.addTask}
          onSelectTask={setSelectedTaskId}
          onToggleView={() =>
            store.updatePreferences({
              viewMode: store.preferences.viewMode === 'list' ? 'board' : 'list',
            })
          }
          onSetView={(mode) => store.updatePreferences({ viewMode: mode })}
          onOpenSync={() => setShowSync(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onToggleSound={() =>
            store.updatePreferences({ soundEnabled: !store.preferences.soundEnabled })
          }
        />
      </div>
    </MotionConfig>
  );
}
