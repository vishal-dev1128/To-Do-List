import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  AlertTriangle,
  Bell,
  CalendarDays,
  CheckCircle2,
  CloudOff,
  Columns3,
  Inbox,
  LayoutTemplate,
  List,
  Plus,
  Rows3,
  Search,
  Settings,
  SlidersHorizontal,
  Timer,
  Trash2,
  Pause,
  Play,
  Undo2,
  X,
} from 'lucide-react';
import { useTaskStore } from './hooks/useTaskStore';
import { useDailyPlan } from './hooks/useDailyPlan';
import { useOnlineStatus } from './hooks/usePWA';
import { useReminders } from './hooks/useReminders';
import { useLuminousEngine } from './hooks/useSpecular';
import { formatClock, PHASE_LABELS, usePomodoro } from './hooks/usePomodoro';
import { LiquidBackdrop } from './components/LiquidBackdrop';
import { Sidebar } from './components/Sidebar';
import { HomeHero } from './components/HomeHero';
import { TopThreePinboard } from './components/TopThreePinboard';
import { ProductivityAnalytics } from './components/ProductivityAnalytics';
import { ScopePillBar } from './components/ScopePillBar';
import { LIQUID_PILL_SPRING, SlidingPillGroup } from './components/SlidingPillGroup';
import { PomodoroView } from './components/PomodoroView';
import { TaskRow } from './components/TaskRow';
import { BoardView, type BoardAddPayload } from './components/BoardView';
import { PremiumSelect } from './components/PremiumSelect';
import { CalendarView, type CalendarAddPayload } from './components/CalendarView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { TaskInspector } from './components/TaskInspector';
import { SyncModal } from './components/SyncModal';
import { SettingsModal, type SettingsSubPage } from './components/SettingsModal';
import { CommandBar } from './components/CommandBar';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SmartFilterModal } from './components/SmartFilterModal';
import { DailyRitualModal } from './components/DailyRitualModal';
import { TemplateLibraryModal } from './components/TemplateLibraryModal';
import type { TaskTemplate } from './lib/taskTemplates';
import { PRIORITY_META, THEME_MAP } from './lib/themes';
import { generateId, parseQuickTask, RECURRENCE_LABELS, todayISO, tomorrowISO } from './lib/quickParse';
import {
  loadSavedFiltersWithMeta,
  matchesSavedFilter,
  persistSavedFilters,
  validateSavedFiltersArray,
} from './lib/savedFilters';
import { STORAGE_KEYS, clearAllAppStorage, subscribeStorageEvent } from './lib/storageService';
import { clearAllAttachments } from './lib/mediaStore';
import { FLOW_PAGE_TRANSITION } from './lib/motion';
import { playSound } from './lib/audio';
import { triggerHaptic } from './lib/haptics';
import type {
  CalendarSubMode,
  FilterScope,
  Priority,
  RecurrenceRule,
  SavedFilter,
  SortMode,
  TaskStatus,
  ViewMode,
} from './types';

const VIEW_ORDER: Record<ViewMode, number> = {
  list: 0,
  board: 1,
  calendar: 2,
  focus: 3,
};

export default function App() {
  const isOnline = useOnlineStatus();
  const store = useTaskStore(isOnline);
  const dailyPlan = useDailyPlan();
  useLuminousEngine(store.preferences.reducedMotion);

  const [scope, setScope] = useState<FilterScope>('all');
  const [scopeDirection, setScopeDirection] = useState<1 | -1>(1);
  const [pageDirection, setPageDirection] = useState<1 | -1>(1);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const pomodoro = usePomodoro({
    onNotify: (msg) => store.showNotice(msg),
  });

  const isFocusView = store.preferences.viewMode === 'focus';

  const coreScopeOrder: FilterScope[] = ['all', 'today', 'upcoming', 'urgent', 'completed'];

  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [quickDraft, setQuickDraft] = useState('');
  const [quickPriority, setQuickPriority] = useState<Priority>('medium');
  const [quickStatus, setQuickStatus] = useState<TaskStatus>('todo');
  const [quickCategoryId, setQuickCategoryId] = useState<string>('');
  const [quickCreatingCat, setQuickCreatingCat] = useState(false);
  const [quickNewCatName, setQuickNewCatName] = useState('');
  const [quickDue, setQuickDue] = useState<string>('');
  const [quickRecurrence, setQuickRecurrence] = useState<RecurrenceRule>('none');
  const [quickOpen, setQuickOpen] = useState(false);

  const [showSync, setShowSync] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>('root');
  const [settingsSearchActive, setSettingsSearchActive] = useState(false);
  const [showCommand, setShowCommand] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showNewFilter, setShowNewFilter] = useState(false);
  const [showDailyRitual, setShowDailyRitual] = useState(false);
  const [ritualInitialStep, setRitualInitialStep] = useState<'priorities' | 'schedule'>('priorities');
  const [calendarSubMode, setCalendarSubMode] = useState<CalendarSubMode>('month');
  const [showFiltersPopover, setShowFiltersPopover] = useState(false);
  const [zenOpen, setZenOpen] = useState(false);
  const [attachmentOverlayOpen, setAttachmentOverlayOpen] = useState(false);
  const savedFiltersInitRef = useRef<ReturnType<typeof loadSavedFiltersWithMeta> | null>(null);
  if (!savedFiltersInitRef.current) {
    savedFiltersInitRef.current = loadSavedFiltersWithMeta();
  }
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(
    () => savedFiltersInitRef.current!.value
  );
  const filtersHydratedRef = useRef(false);
  const skipFiltersWriteRef = useRef(savedFiltersInitRef.current.recoveredFromCorruption);
  const crossTabFiltersRef = useRef(false);
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const quickInputRef = useRef<HTMLInputElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const attachmentCloseRef = useRef<(() => void) | null>(null);

  const handleAttachmentOverlayChange = useCallback((closeFn: (() => void) | null) => {
    attachmentCloseRef.current = closeFn;
    setAttachmentOverlayOpen(Boolean(closeFn));
  }, []);

  const navigateViewMode = useCallback(
    (nextMode: ViewMode) => {
      const prevOrder = VIEW_ORDER[store.preferences.viewMode];
      const nextOrder = VIEW_ORDER[nextMode];
      if (nextOrder !== prevOrder) {
        setPageDirection(nextOrder > prevOrder ? 1 : -1);
      }
      setShowFiltersPopover(false);
      if (nextMode !== 'focus') {
        setZenOpen(false);
      }
      store.updatePreferences({ viewMode: nextMode });
      if (typeof window !== 'undefined' && window.scrollY > 36) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [store]
  );

  const handleSelectScope = (nextScope: FilterScope) => {
    const prevIdx = coreScopeOrder.indexOf(scope);
    const nextIdx = coreScopeOrder.indexOf(nextScope);
    if (prevIdx !== -1 && nextIdx !== -1 && prevIdx !== nextIdx) {
      setScopeDirection(nextIdx > prevIdx ? 1 : -1);
    } else if (nextScope !== scope) {
      setScopeDirection(1);
    }
    setScope(nextScope);
    if (store.preferences.viewMode === 'focus') {
      navigateViewMode('list');
    }
  };

  const handleOpenTaskFocus = (taskId: string) => {
    pomodoro.startTaskFocus(taskId);
    setSelectedTaskId(null);
    navigateViewMode('focus');
    playSound('click');
    triggerHaptic('select');
  };

  const handleOpenRitual = useCallback((initialStep: 'priorities' | 'schedule' = 'priorities') => {
    setRitualInitialStep(initialStep);
    setShowDailyRitual(true);
    playSound('click');
    triggerHaptic('tap');
  }, []);

  const handleOpenTimeBlocks = useCallback(() => {
    setCalendarSubMode('day');
    navigateViewMode('calendar');
    playSound('click');
    triggerHaptic('select');
  }, [navigateViewMode]);

  const handleToggleTopThree = useCallback(
    (taskId: string) => {
      const res = dailyPlan.toggleTopThree(taskId, todayISO());
      if (res.limitReached) {
        store.showNotice('Top 3 is full — unpin one priority in Plan Day.');
        playSound('click');
        triggerHaptic('tap');
        return;
      }
      playSound(res.pinned ? 'add' : 'click');
      triggerHaptic('select');
    },
    [dailyPlan, store]
  );

  const handleCloseSettings = useCallback(() => {
    setShowSettings(false);
    setSettingsSubPage('root');
    setSettingsSearchActive(false);
  }, []);

  // Multi-level Back Stack (mobile hardware Back, browser Back, & nested overlays)
  const navDepth =
    (store.preferences.viewMode !== 'list' ? 1 : 0) +
    (selectedTaskId ? 1 : 0) +
    (showFiltersPopover ? 1 : 0) +
    (showSettings ? 1 : 0) +
    (showSettings && settingsSearchActive ? 1 : 0) +
    (showSettings && settingsSubPage !== 'root' ? 1 : 0) +
    (showSync ? 1 : 0) +
    (showShortcuts ? 1 : 0) +
    (showCommand ? 1 : 0) +
    (showNewFilter ? 1 : 0) +
    (showDailyRitual ? 1 : 0) +
    (zenOpen ? 1 : 0) +
    (attachmentOverlayOpen ? 1 : 0);

  const pushedDepthRef = useRef(0);
  const ignorePopCountRef = useRef(0);
  const handlingPopRef = useRef(false);

  const handleStepBackRef = useRef<() => void>(() => {});
  handleStepBackRef.current = () => {
    if (attachmentOverlayOpen && attachmentCloseRef.current) {
      attachmentCloseRef.current();
      return;
    }
    if (zenOpen) {
      setZenOpen(false);
      return;
    }
    if (showDailyRitual) {
      setShowDailyRitual(false);
      return;
    }
    if (showNewFilter) {
      setShowNewFilter(false);
      return;
    }
    if (showCommand) {
      setShowCommand(false);
      return;
    }
    if (showShortcuts) {
      setShowShortcuts(false);
      return;
    }
    if (showSync) {
      setShowSync(false);
      return;
    }
    if (showSettings) {
      if (settingsSearchActive) {
        setSettingsSearchActive(false);
        return;
      }
      if (settingsSubPage !== 'root') {
        setSettingsSubPage('root');
        return;
      }
      handleCloseSettings();
      return;
    }
    if (showFiltersPopover) {
      setShowFiltersPopover(false);
      return;
    }
    if (selectedTaskId) {
      setSelectedTaskId(null);
      return;
    }
    if (store.preferences.viewMode !== 'list') {
      navigateViewMode('list');
    }
  };

  useEffect(() => {
    const onPopState = () => {
      if (ignorePopCountRef.current > 0) {
        ignorePopCountRef.current -= 1;
        return;
      }
      if (pushedDepthRef.current > 0) {
        pushedDepthRef.current -= 1;
        handlingPopRef.current = true;
        handleStepBackRef.current();
        playSound('click');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (handlingPopRef.current) {
      handlingPopRef.current = false;
      return;
    }
    const prev = pushedDepthRef.current;
    if (navDepth > prev) {
      for (let i = prev + 1; i <= navDepth; i++) {
        window.history.pushState({ aceDepth: i }, '');
      }
      pushedDepthRef.current = navDepth;
    } else if (navDepth < prev) {
      const delta = prev - navDepth;
      const stateDepth =
        typeof window.history.state?.aceDepth === 'number' ? window.history.state.aceDepth : 0;
      if (stateDepth >= delta) {
        ignorePopCountRef.current += 1;
        window.history.go(-delta);
      }
      pushedDepthRef.current = navDepth;
    }
  }, [navDepth]);

  useEffect(() => {
    filtersHydratedRef.current = true;
    return subscribeStorageEvent([STORAGE_KEYS.savedFilters], (evt) => {
      const valid = validateSavedFiltersArray(evt.data);
      if (!valid) return;
      crossTabFiltersRef.current = true;
      skipFiltersWriteRef.current = false;
      setSavedFilters(valid);
    });
  }, []);

  useEffect(() => {
    if (!filtersHydratedRef.current) return;
    if (crossTabFiltersRef.current) {
      crossTabFiltersRef.current = false;
      return;
    }
    if (skipFiltersWriteRef.current) {
      if (savedFilters === savedFiltersInitRef.current?.value) return;
      skipFiltersWriteRef.current = false;
    }
    persistSavedFilters(savedFilters);
  }, [savedFilters]);

  const prevResolvedThemeRef = useRef<string>(store.resolvedThemeId);
  useEffect(() => {
    if (prevResolvedThemeRef.current === store.resolvedThemeId) return;
    prevResolvedThemeRef.current = store.resolvedThemeId;
    const root = document.documentElement;
    root.classList.add('theme-morphing');
    const timer = window.setTimeout(() => {
      root.classList.remove('theme-morphing');
    }, 660);
    return () => clearTimeout(timer);
  }, [store.resolvedThemeId]);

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
      if (store.preferences.viewMode === 'list') {
        if (scope === 'all' && t.status === 'done') return false;
        if (scope === 'today' && (t.status === 'done' || t.dueDate !== today)) return false;
        if (scope === 'upcoming' && (t.status === 'done' || !t.dueDate || t.dueDate <= today)) return false;
        if (scope === 'urgent' && (t.status === 'done' || t.priority !== 'urgent')) return false;
        if (scope === 'completed' && t.status !== 'done') return false;
      }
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

  // Ensure refresh starts reliably at page top and browser does not auto-scroll down
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if ('scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'manual';
      }
      window.scrollTo(0, 0);
    }
  }, []);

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
        if (attachmentOverlayOpen && attachmentCloseRef.current) attachmentCloseRef.current();
        else if (zenOpen) setZenOpen(false);
        else if (showDailyRitual) setShowDailyRitual(false);
        else if (showTemplates) setShowTemplates(false);
        else if (showCommand) setShowCommand(false);
        else if (showShortcuts) setShowShortcuts(false);
        else if (showNewFilter) setShowNewFilter(false);
        else if (showSync) setShowSync(false);
        else if (showSettings) {
          if (settingsSearchActive) setSettingsSearchActive(false);
          else if (settingsSubPage !== 'root') setSettingsSubPage('root');
          else handleCloseSettings();
        }
        else if (showFiltersPopover) setShowFiltersPopover(false);
        else if (selectedTaskId) setSelectedTaskId(null);
        else if (focusedTaskId) setFocusedTaskId(null);
        return;
      }

      if (isTyping || showCommand || showTemplates || showSync || showSettings || showShortcuts || showNewFilter || showDailyRitual) {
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
        navigateViewMode('list');
        playSound('click');
        return;
      }
      if (e.key === '2') {
        navigateViewMode('board');
        playSound('click');
        return;
      }
      if (e.key === '3') {
        navigateViewMode('calendar');
        playSound('click');
        return;
      }
      if (e.key === '4') {
        navigateViewMode('focus');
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
    attachmentOverlayOpen,
    zenOpen,
    showDailyRitual,
    showCommand,
    showTemplates,
    showShortcuts,
    showNewFilter,
    showSync,
    showSettings,
    settingsSearchActive,
    settingsSubPage,
    handleCloseSettings,
    showFiltersPopover,
    selectedTaskId,
    focusedTaskId,
    filteredTasks,
    navigateViewMode,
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
      : store.categories.some((c) => c.id === quickCategoryId)
      ? quickCategoryId
      : store.categories[0]?.id;

    const defaultDue =
      scope === 'today' ? today : scope === 'upcoming' ? tomorrowISO() : quickDue;

    store.addTask({
      title: parsed.title,
      priority: parsed.priority ?? (scope === 'urgent' ? 'urgent' : quickPriority),
      categoryId: parsed.categoryId ?? defaultCategory,
      dueDate: parsed.dueDate ?? defaultDue,
      recurrence: parsed.recurrence ?? (quickRecurrence !== 'none' ? quickRecurrence : undefined),
      tags: scope.startsWith('tag:')
        ? Array.from(new Set([scope.slice('tag:'.length), ...parsed.tags])).slice(0, 8)
        : parsed.tags,
      status: scope === 'completed' ? 'done' : quickStatus,
    });

    setQuickDraft('');
    setQuickDue('');
    setQuickRecurrence('none');
    setQuickPriority('medium');
    setQuickStatus('todo');
    setQuickCreatingCat(false);
    setQuickNewCatName('');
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

  const handleBoardQuickAdd = (payload: BoardAddPayload) => {
    const parsed = parseQuickTask(payload.title, store.categories);
    if (!parsed.title) return;
    const defaultCategory = scope.startsWith('category:')
      ? scope.slice('category:'.length)
      : store.categories[0]?.id;
    store.addTask({
      title: parsed.title,
      priority: parsed.priority ?? payload.priority,
      categoryId: parsed.categoryId ?? payload.categoryId ?? defaultCategory,
      dueDate: parsed.dueDate ?? payload.dueDate ?? '',
      recurrence:
        parsed.recurrence ??
        (payload.recurrence && payload.recurrence !== 'none' ? payload.recurrence : undefined),
      tags: scope.startsWith('tag:')
        ? Array.from(new Set([scope.slice('tag:'.length), ...parsed.tags])).slice(0, 8)
        : parsed.tags,
      status: payload.status,
    });
  };

  const handleApplyTemplate = useCallback(
    (template: TaskTemplate, options: { dueDate: string }) => {
      const existingCat = store.categories.find(
        (c) => c.name.trim().toLowerCase() === template.suggestedListName.trim().toLowerCase()
      );
      const targetCat =
        existingCat ??
        store.addCategory(template.suggestedListName, template.suggestedListColor) ??
        store.categories[0];

      store.addTask({
        title: template.name,
        notes: template.description,
        priority: template.priority,
        categoryId: targetCat?.id,
        dueDate: options.dueDate,
        recurrence: template.recurrence,
        tags: template.tags,
        subtasks: template.subtasks.map((title) => ({
          id: generateId('sub'),
          title,
          completed: false,
        })),
      });
      store.showNotice(
        `Added “${template.name}” (${template.subtasks.length} steps)`
      );
    },
    [store]
  );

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

  const isDarkMode = (THEME_MAP[store.resolvedThemeId]?.mode ?? 'dark') === 'dark';

  return (
    <MotionConfig reducedMotion={store.preferences.reducedMotion ? 'always' : 'user'}>
      <div className="min-h-[100dvh] flex flex-col relative">
        <LiquidBackdrop isDarkMode={isDarkMode} />

        {/* Minimal Architectural Top Bar */}
        <header
          className="sticky top-0 z-30 min-h-[56px] pt-[env(safe-area-inset-top)] px-3.5 sm:px-6 flex items-center justify-between gap-3 sm:gap-4 border-b overflow-x-clip"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 82%, transparent)',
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
              navigateViewMode('list');
              playSound('click');
            }}
            className="text-[17px] h-[56px] flex items-center font-display font-extrabold tracking-[0.18em] whitespace-nowrap shrink-0 hover:opacity-80 transition-opacity"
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
            className="hidden md:flex items-center justify-between gap-6 w-full max-w-[340px] h-9 px-3.5 rounded-full glass-btn text-xs"
            style={{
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

          {/* Right: Actions (Sync & Theme live inside Settings) */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowSettings(true);
                playSound('click');
                triggerHaptic('tap');
              }}
              aria-label="Open Settings"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full glass-btn"
              style={{ color: 'var(--text-primary)' }}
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
              className="inline-flex items-center gap-1.5 h-9 px-3.5 sm:px-4 rounded-full glass-btn-accent text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              New Task
            </button>
          </div>
        </header>

        {/* Main Workspace Container */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3.5 sm:px-6 pt-3.5 sm:pt-4 pb-[calc(6.75rem+env(safe-area-inset-bottom))] lg:pb-8 flex gap-5 items-start">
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
              setSettingsSubPage('root');
              setShowSettings(true);
              playSound('click');
            }}
            onOpenSync={() => {
              setShowSync(true);
              playSound('click');
            }}
            onOpenFocus={() => {
              navigateViewMode('focus');
            }}
            isFocusView={isFocusView}
            focusLabel={pomodoro.isDirty ? formatClock(pomodoro.remaining) : null}
            focusRunning={pomodoro.running}
            syncStatus={store.sync.status}
          />

          {/* Center Canvas — 4 Distinct Pages with Smooth Page Transitions */}
          <section className="flex-1 min-w-0">
            {(() => {
              const desktopViewSwitcher = (
                <SlidingPillGroup
                  activeId={store.preferences.viewMode}
                  role="tablist"
                  aria-label="Workspace views"
                  className="hidden lg:inline-flex items-center p-1 rounded-full border"
                  style={{
                    backgroundColor: 'var(--bg-glass)',
                    borderColor: 'var(--border-glass)',
                  }}
                  pillClassName="rounded-full"
                  pillStyle={{
                    backgroundColor: 'var(--accent)',
                    boxShadow: isDarkMode
                      ? '0 4px 14px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.65)'
                      : '0 4px 12px rgba(17, 17, 19, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.25)',
                  }}
                >
                  {(
                    [
                      { id: 'list', label: 'List', icon: List },
                      { id: 'board', label: 'Board', icon: Columns3 },
                      { id: 'calendar', label: 'Calendar', icon: CalendarDays },
                      { id: 'focus', label: 'Focus', icon: Timer },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = store.preferences.viewMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-pill-id={item.id}
                        onClick={() => {
                          navigateViewMode(item.id);
                          playSound('click');
                          triggerHaptic('select');
                        }}
                        className="relative z-10 inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold whitespace-nowrap transition-colors duration-200 active:scale-95"
                        style={{
                          color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                        }}
                      >
                        <motion.span
                          animate={active ? { y: -0.5, scale: 1.08 } : { y: 0, scale: 1 }}
                          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                          className="flex items-center justify-center"
                        >
                          <Icon className="w-3.5 h-3.5" strokeWidth={active ? 2.2 : 1.9} />
                        </motion.span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </SlidingPillGroup>
              );

              const filterToolbar = (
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
                      className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-full glass-btn text-xs font-medium"
                      style={{
                        color: showFiltersPopover || activeFilterCount > 0 ? 'var(--text-primary)' : 'var(--text-secondary)',
                        borderColor: showFiltersPopover || activeFilterCount > 0 ? 'var(--accent-ring)' : undefined,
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
                          className="absolute right-0 top-[calc(100%+8px)] z-30 w-[264px] max-w-[calc(100vw-1.75rem)] liquid-glass-strong rounded-2xl p-3.5 space-y-3.5 shadow-2xl"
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
                            <SlidingPillGroup
                              activeId={priorityFilter}
                              className="flex flex-wrap gap-1 p-1 rounded-2xl border"
                              style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
                              pillClassName="rounded-xl"
                              pillStyle={{
                                backgroundColor: 'var(--accent)',
                                boxShadow: '0 3px 10px rgba(0,0,0,0.2)',
                              }}
                            >
                              {(['all', 'urgent', 'high', 'medium', 'low'] as const).map((p) => {
                                const active = priorityFilter === p;
                                return (
                                  <button
                                    key={p}
                                    type="button"
                                    data-pill-id={p}
                                    onClick={() => {
                                      setPriorityFilter(p);
                                      playSound('click');
                                      triggerHaptic('select');
                                    }}
                                    className="relative z-10 px-2.5 py-1 rounded-xl text-xs font-semibold capitalize transition-colors duration-200 active:scale-95"
                                    style={{
                                      color: active ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                                    }}
                                  >
                                    {p}
                                  </button>
                                );
                              })}
                            </SlidingPillGroup>
                          </div>

                          {/* Sort */}
                          <div className="space-y-1.5 pt-2.5 border-t" style={{ borderColor: 'var(--border-glass)' }}>
                            <span className="block text-[11px] font-medium px-1" style={{ color: 'var(--text-muted)' }}>
                              Sort by
                            </span>
                            <SlidingPillGroup
                              activeId={store.preferences.sortMode}
                              className="grid grid-cols-2 gap-1 p-1 rounded-2xl border"
                              style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}
                              pillClassName="rounded-xl"
                              pillStyle={{
                                backgroundColor: 'var(--accent-soft)',
                                boxShadow: 'inset 0 0 0 1px var(--accent-ring)',
                              }}
                            >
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
                                    data-pill-id={opt.id}
                                    onClick={() => {
                                      store.updatePreferences({ sortMode: opt.id });
                                      playSound('click');
                                      triggerHaptic('select');
                                    }}
                                    className="relative z-10 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-left transition-colors duration-200 active:scale-95"
                                    style={{
                                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                                    }}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </SlidingPillGroup>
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
                              <motion.span
                                initial={false}
                                animate={{ x: store.preferences.density === 'compact' ? 18 : 3 }}
                                transition={LIQUID_PILL_SPRING}
                                className="block w-4 h-4 rounded-full will-change-transform"
                                style={{
                                  backgroundColor: store.preferences.density === 'compact' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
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
                              className="w-full py-2 rounded-full glass-btn text-xs font-medium text-center"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              Reset view filters
                            </button>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              );

              const activeFilterSummary = (searchQuery || priorityFilter !== 'all') && (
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
              );

              const hasCustomScopeFilter =
                scope.startsWith('category:') || scope.startsWith('filter:') || scope.startsWith('tag:');

              return (
                <div className="relative overflow-x-clip">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={store.preferences.viewMode}
                      initial={{ opacity: 0, x: pageDirection * 24, scale: 0.992 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: pageDirection * -18, scale: 0.992 }}
                      transition={FLOW_PAGE_TRANSITION}
                      className="space-y-4 sm:space-y-5"
                    >
                      {store.preferences.viewMode === 'focus' && (
                        <>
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
                            <div className="flex items-center gap-2">
                              {desktopViewSwitcher}
                              <button
                                type="button"
                                onClick={() => {
                                  navigateViewMode('list');
                                  playSound('click');
                                }}
                                className="lg:hidden h-9 px-3.5 rounded-full glass-btn text-xs font-medium"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                Back to Home
                              </button>
                            </div>
                          </div>

                          <PomodoroView
                            pomodoro={pomodoro}
                            tasks={store.tasks}
                            zenOpen={zenOpen}
                            onZenOpenChange={setZenOpen}
                            onToggleComplete={store.toggleTaskComplete}
                            onToggleSubtask={handleToggleSubtask}
                            onSelectTask={setSelectedTaskId}
                          />
                        </>
                      )}

                      {store.preferences.viewMode === 'board' && (
                        <>
                          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                            <div className="min-w-0">
                              <p
                                className="text-[11px] font-medium uppercase tracking-[0.12em] mb-1"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                Kanban Workspace
                              </p>
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <h1
                                  className="text-[28px] sm:text-[34px] leading-tight font-display font-bold tracking-tight"
                                  style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
                                >
                                  Board
                                </h1>
                                {hasCustomScopeFilter && (
                                  <button
                                    type="button"
                                    onClick={() => setScope('all')}
                                    className="inline-flex items-center gap-1 h-7 px-3 rounded-full glass-btn text-xs font-medium"
                                    style={{ color: 'var(--text-primary)' }}
                                  >
                                    {scopeTitle}
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5">
                              {desktopViewSwitcher}
                              {filterToolbar}
                            </div>
                          </div>

                          {activeFilterSummary}

                          <BoardView
                            tasks={filteredTasks}
                            categories={store.categories}
                            selectedId={selectedTaskId}
                            density={store.preferences.density}
                            defaultCategoryId={
                              scope.startsWith('category:')
                                ? scope.slice('category:'.length)
                                : store.categories[0]?.id
                            }
                            onSelect={setSelectedTaskId}
                            onToggleComplete={store.toggleTaskComplete}
                            onQuickAdd={handleBoardQuickAdd}
                            onAddCategory={store.addCategory}
                            onCommitOrders={store.commitTaskOrders}
                          />
                        </>
                      )}

                      {store.preferences.viewMode === 'calendar' && (
                        <>
                          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                            <div className="min-w-0">
                              <p
                                className="text-[11px] font-medium uppercase tracking-[0.12em] mb-1"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                Schedule & Timeline
                              </p>
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <h1
                                  className="text-[28px] sm:text-[34px] leading-tight font-display font-bold tracking-tight"
                                  style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
                                >
                                  Plan
                                </h1>
                                {hasCustomScopeFilter && (
                                  <button
                                    type="button"
                                    onClick={() => setScope('all')}
                                    className="inline-flex items-center gap-1 h-7 px-3 rounded-full glass-btn text-xs font-medium"
                                    style={{ color: 'var(--text-primary)' }}
                                  >
                                    {scopeTitle}
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5">
                              {desktopViewSwitcher}
                              {filterToolbar}
                            </div>
                          </div>

                          {activeFilterSummary}

                          <CalendarView
                            tasks={filteredTasks}
                            allTasks={store.tasks}
                            categories={store.categories}
                            selectedId={selectedTaskId}
                            defaultCategoryId={
                              scope.startsWith('category:')
                                ? scope.slice('category:'.length)
                                : store.categories[0]?.id
                            }
                            subMode={calendarSubMode}
                            onSubModeChange={setCalendarSubMode}
                            topThreeIds={dailyPlan.getPlanForDate(today).topThreeIds}
                            timeBlocks={dailyPlan.timeBlocks}
                            onSelect={setSelectedTaskId}
                            onToggleComplete={store.toggleTaskComplete}
                            onReschedule={(taskId, dueDate) => store.updateTask(taskId, { dueDate })}
                            onAddCategory={store.addCategory}
                            onQuickAddOnDate={(payload: CalendarAddPayload) => {
                              const parsed = parseQuickTask(payload.title, store.categories);
                              const fallbackCategory = scope.startsWith('category:')
                                ? scope.slice('category:'.length)
                                : store.categories[0]?.id;
                              store.addTask({
                                title: parsed.title || payload.title,
                                priority: parsed.priority ?? payload.priority,
                                categoryId: parsed.categoryId ?? payload.categoryId ?? fallbackCategory,
                                dueDate: payload.dueDate,
                                recurrence:
                                  parsed.recurrence ??
                                  (payload.recurrence && payload.recurrence !== 'none'
                                    ? payload.recurrence
                                    : undefined),
                                tags: parsed.tags,
                              });
                            }}
                            onUpsertTimeBlock={dailyPlan.upsertTimeBlock}
                            onMoveTimeBlock={dailyPlan.moveTimeBlock}
                            onResizeTimeBlock={dailyPlan.resizeTimeBlock}
                            onRemoveTimeBlock={dailyPlan.removeTimeBlock}
                            onQuickAddAndBlock={(payload: CalendarAddPayload, startMinute, durationMinutes) => {
                              const parsed = parseQuickTask(payload.title, store.categories);
                              const fallbackCategory = scope.startsWith('category:')
                                ? scope.slice('category:'.length)
                                : store.categories[0]?.id;
                              const created = store.addTask({
                                title: parsed.title || payload.title,
                                priority: parsed.priority ?? payload.priority,
                                categoryId: parsed.categoryId ?? payload.categoryId ?? fallbackCategory,
                                dueDate: payload.dueDate,
                                recurrence:
                                  parsed.recurrence ??
                                  (payload.recurrence && payload.recurrence !== 'none'
                                    ? payload.recurrence
                                    : undefined),
                                tags: parsed.tags,
                              });
                              if (created) {
                                dailyPlan.upsertTimeBlock({
                                  taskId: created.id,
                                  date: payload.dueDate,
                                  startMinute,
                                  durationMinutes,
                                });
                              }
                            }}
                            onOpenRitual={handleOpenRitual}
                            onFocusTask={handleOpenTaskFocus}
                            findNextOpenMinute={dailyPlan.findNextOpenMinute}
                          />
                        </>
                      )}

                      {store.preferences.viewMode === 'list' && (
                        <>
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

                          <TopThreePinboard
                            plan={dailyPlan.getPlanForDate(today)}
                            tasks={store.tasks}
                            categories={store.categories}
                            todayBlocks={dailyPlan.getBlocksForDate(today)}
                            onOpenRitual={handleOpenRitual}
                            onOpenTimeBlocks={handleOpenTimeBlocks}
                            onSelectTask={setSelectedTaskId}
                            onToggleComplete={store.toggleTaskComplete}
                            onUnpin={(taskId) => dailyPlan.unpinFromTopThree(taskId, today)}
                            onFocusTask={handleOpenTaskFocus}
                          />

                          {/* Mobile / Tablet Silky Sliding Liquid Scope Pills + Clean Scrollable Categories */}
                          <div className="lg:hidden space-y-2.5">
                            <ScopePillBar
                              items={topNavItems}
                              activeId={scope}
                              isDarkMode={isDarkMode}
                              onSelect={handleSelectScope}
                            />

                            {(store.categories.length > 0 || savedFilters.length > 0 || allTags.length > 0) && (
                              <div className="overflow-x-auto no-scrollbar -mx-3.5 px-3.5 sm:-mx-6 sm:px-6 pb-0.5">
                                <SlidingPillGroup
                                  activeId={
                                    scope.startsWith('category:') || scope.startsWith('filter:') || scope.startsWith('tag:')
                                      ? scope
                                      : null
                                  }
                                  scrollActiveIntoView
                                  className="inline-flex items-center gap-1.5 text-xs"
                                  pillClassName="rounded-full"
                                  pillStyle={{
                                    backgroundColor: 'var(--accent-soft)',
                                    boxShadow: isDarkMode
                                      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.14)'
                                      : 'inset 0 1px 0 rgba(255, 255, 255, 0.9)',
                                  }}
                                >
                                  {store.categories.map((cat) => {
                                    const s: FilterScope = `category:${cat.id}`;
                                    const active = scope === s;
                                    return (
                                      <button
                                        key={cat.id}
                                        type="button"
                                        data-pill-id={s}
                                        onClick={() => {
                                          setScope(active ? 'all' : s);
                                          playSound('click');
                                          triggerHaptic('select');
                                        }}
                                        className="relative z-10 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-2.5 py-1 rounded-full font-semibold transition-colors duration-200 active:scale-95"
                                        style={{
                                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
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
                                        data-pill-id={s}
                                        onClick={() => {
                                          setScope(active ? 'all' : s);
                                          playSound('click');
                                          triggerHaptic('select');
                                        }}
                                        className="relative z-10 inline-flex items-center gap-1 whitespace-nowrap shrink-0 px-2.5 py-1 rounded-full font-semibold transition-colors duration-200 active:scale-95"
                                        style={{
                                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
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
                                        data-pill-id={s}
                                        onClick={() => {
                                          setScope(active ? 'all' : s);
                                          playSound('click');
                                          triggerHaptic('select');
                                        }}
                                        className="relative z-10 whitespace-nowrap shrink-0 px-2.5 py-1 rounded-full font-semibold transition-colors duration-200 active:scale-95"
                                        style={{
                                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                                        }}
                                      >
                                        #{tag}
                                      </button>
                                    );
                                  })}
                                </SlidingPillGroup>
                              </div>
                            )}
                          </div>

                          {/* Elevated Smart Quick-Add Composer */}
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
                                  className="px-4 h-8 rounded-full glass-btn-accent text-xs font-semibold whitespace-nowrap shrink-0"
                                >
                                  Add
                                </button>
                              ) : (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setShowTemplates(true);
                                      playSound('click');
                                      triggerHaptic('tap');
                                    }}
                                    title="Browse task templates"
                                    aria-label="Open task templates"
                                    className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-full glass-btn text-xs font-medium whitespace-nowrap"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    <LayoutTemplate className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                                    <span className="hidden sm:inline">Templates</span>
                                  </button>
                                  <kbd
                                    className="hidden sm:inline-flex items-center justify-center px-2 h-6 rounded-md text-[10px] font-mono-num border shrink-0"
                                    style={{ borderColor: 'var(--border-glass)', color: 'var(--text-muted)' }}
                                  >
                                    /
                                  </kbd>
                                </div>
                              )}
                            </div>

                            <AnimatePresence initial={false}>
                              {quickOpen && (
                                <motion.div
                                  initial={{ opacity: 0, y: -4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -4 }}
                                  transition={{ duration: 0.14 }}
                                  className="space-y-2.5 pt-2.5 mt-2.5 border-t"
                                  style={{ borderColor: 'var(--border-glass)' }}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <SlidingPillGroup
                                        activeId={quickPriority}
                                        className="inline-flex items-center p-0.5 rounded-full border"
                                        style={{
                                          backgroundColor: 'var(--bg-input)',
                                          borderColor: 'var(--border-glass)',
                                        }}
                                        pillClassName="rounded-full transition-colors duration-200"
                                        pillStyle={{
                                          backgroundColor: PRIORITY_META[quickPriority].bg,
                                          boxShadow: `inset 0 0 0 1px ${PRIORITY_META[quickPriority].color}`,
                                        }}
                                      >
                                        {(['urgent', 'high', 'medium', 'low'] as Priority[]).map((p) => {
                                          const active = quickPriority === p;
                                          const meta = PRIORITY_META[p];
                                          return (
                                            <button
                                              key={p}
                                              type="button"
                                              data-pill-id={p}
                                              onClick={() => {
                                                setQuickPriority(p);
                                                playSound('click');
                                                triggerHaptic('select');
                                              }}
                                              className="relative z-10 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors duration-200 active:scale-95"
                                              style={{
                                                color: active ? meta.color : 'var(--text-muted)',
                                              }}
                                            >
                                              {meta.label}
                                            </button>
                                          );
                                        })}
                                      </SlidingPillGroup>

                                      <div className="inline-flex items-center p-0.5 rounded-full border" style={{ backgroundColor: 'var(--bg-input)', borderColor: 'var(--border-glass)' }}>
                                        {(['todo', 'in_progress'] as TaskStatus[]).map((st) => {
                                          const active = quickStatus === st;
                                          return (
                                            <button
                                              key={st}
                                              type="button"
                                              onClick={() => {
                                                setQuickStatus(st);
                                                playSound('click');
                                                triggerHaptic('select');
                                              }}
                                              className="px-2.5 py-1 rounded-full text-xs font-semibold transition-colors"
                                              style={{
                                                backgroundColor: active
                                                  ? 'color-mix(in srgb, var(--text-primary) 12%, transparent)'
                                                  : 'transparent',
                                                color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                                              }}
                                            >
                                              {st === 'todo' ? 'To Do' : 'Doing'}
                                            </button>
                                          );
                                        })}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => setQuickDue(quickDue === today ? '' : today)}
                                        className={`px-3 py-1 rounded-full text-xs font-medium ${
                                          quickDue === today ? 'glass-btn-accent' : 'glass-btn'
                                        }`}
                                        style={quickDue === today ? undefined : { color: 'var(--text-primary)' }}
                                      >
                                        Today
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setQuickDue(quickDue === tomorrowISO() ? '' : tomorrowISO())}
                                        className={`px-3 py-1 rounded-full text-xs font-medium ${
                                          quickDue === tomorrowISO() ? 'glass-btn-accent' : 'glass-btn'
                                        }`}
                                        style={quickDue === tomorrowISO() ? undefined : { color: 'var(--text-primary)' }}
                                      >
                                        Tomorrow
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                      <span className="hidden sm:inline">Enter to add · Esc to close</span>
                                      <button
                                        type="button"
                                        onClick={() => setQuickOpen(false)}
                                        className="w-7 h-7 rounded-full glass-btn flex items-center justify-center"
                                        style={{ color: 'var(--text-primary)' }}
                                        aria-label="Hide options"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  {/* List / Category picker + quick-create (Grocery, Bills, etc.) */}
                                  <div className="flex flex-wrap items-center gap-2">
                                    {!quickCreatingCat ? (
                                      <>
                                        <div className="min-w-[148px] max-w-[200px]">
                                          <PremiumSelect
                                            value={
                                              store.categories.some((c) => c.id === quickCategoryId)
                                                ? quickCategoryId
                                                : scope.startsWith('category:')
                                                ? scope.slice('category:'.length)
                                                : store.categories[0]?.id || 'cat_inbox'
                                            }
                                            onChange={(val) => setQuickCategoryId(val)}
                                            options={store.categories.map((c) => ({
                                              value: c.id,
                                              label: c.name,
                                              dotColor: c.color,
                                            }))}
                                            ariaLabel="New task category"
                                            size="sm"
                                          />
                                        </div>
                                        <div className="min-w-[132px] max-w-[164px]">
                                          <PremiumSelect
                                            value={quickRecurrence}
                                            onChange={(val) => setQuickRecurrence(val as RecurrenceRule)}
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
                                        <button
                                          type="button"
                                          onClick={() => setQuickCreatingCat(true)}
                                          className="px-3 py-1.5 rounded-full text-xs font-medium glass-btn"
                                          style={{ color: 'var(--text-secondary)' }}
                                        >
                                          + New list (Grocery, Bills…)
                                        </button>
                                      </>
                                    ) : (
                                      <div className="flex flex-wrap items-center gap-1.5 flex-1">
                                        <input
                                          value={quickNewCatName}
                                          onChange={(e) => setQuickNewCatName(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              const clean = quickNewCatName.trim();
                                              if (!clean) return;
                                              const created = store.addCategory(clean, '#22c55e');
                                              if (created) setQuickCategoryId(created.id);
                                              setQuickNewCatName('');
                                              setQuickCreatingCat(false);
                                            }
                                          }}
                                          placeholder="List name (e.g. Grocery)"
                                          maxLength={40}
                                          className="rounded-xl px-3 py-1.5 text-xs border focus:outline-none min-w-[150px]"
                                          style={{
                                            backgroundColor: 'var(--bg-canvas)',
                                            borderColor: 'var(--border-glass)',
                                            color: 'var(--text-primary)',
                                          }}
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const clean = quickNewCatName.trim();
                                            if (!clean) return;
                                            const created = store.addCategory(clean, '#22c55e');
                                            if (created) setQuickCategoryId(created.id);
                                            setQuickNewCatName('');
                                            setQuickCreatingCat(false);
                                          }}
                                          disabled={!quickNewCatName.trim()}
                                          className="px-3 py-1.5 rounded-full text-xs font-semibold glass-btn-accent disabled:opacity-45"
                                        >
                                          Create
                                        </button>
                                        {[
                                          { name: 'Grocery', color: '#22c55e' },
                                          { name: 'Errands', color: '#f59e0b' },
                                          { name: 'Bills', color: '#ef4444' },
                                        ]
                                          .filter(
                                            (p) =>
                                              !store.categories.some(
                                                (c) => c.name.trim().toLowerCase() === p.name.toLowerCase()
                                              )
                                          )
                                          .map((p) => (
                                            <button
                                              key={p.name}
                                              type="button"
                                              onClick={() => {
                                                const created = store.addCategory(p.name, p.color);
                                                if (created) setQuickCategoryId(created.id);
                                                setQuickCreatingCat(false);
                                              }}
                                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium glass-btn"
                                              style={{ color: 'var(--text-secondary)' }}
                                            >
                                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: p.color }} />
                                              {p.name}
                                            </button>
                                          ))}
                                        <button
                                          type="button"
                                          onClick={() => setQuickCreatingCat(false)}
                                          className="w-7 h-7 rounded-full glass-btn flex items-center justify-center"
                                          style={{ color: 'var(--text-secondary)' }}
                                          aria-label="Cancel new list"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </form>

                          {/* Workspace Toolbar */}
                          <div className="flex items-center justify-between gap-2.5 pt-0.5">
                            <div className="flex items-center gap-2.5">
                              {desktopViewSwitcher}
                              <span
                                className="lg:hidden text-xs font-semibold tracking-wide px-1"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {scopeTitle} · {filteredTasks.length}
                              </span>
                            </div>
                            {filterToolbar}
                          </div>

                          {activeFilterSummary}

                          <div className="relative overflow-x-clip">
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.div
                                key={`${scope}:list`}
                                initial={{ opacity: 0, x: scopeDirection * 18 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: scopeDirection * -14 }}
                                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                              >
                                {scope === 'completed' && completedInScope > 0 && (
                                  <div className="flex items-center justify-end pb-2.5">
                                    <button
                                      type="button"
                                      onClick={store.clearCompleted}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full glass-btn text-xs font-medium text-red-400"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      Clear all ({completedInScope})
                                    </button>
                                  </div>
                                )}

                                {filteredTasks.length === 0 ? (
                                  <div className="liquid-glass rounded-[26px] py-16 px-6 text-center flex flex-col items-center gap-3">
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
                                      className="mt-2 inline-flex items-center gap-1.5 h-9 px-5 rounded-full glass-btn-accent text-xs font-semibold"
                                    >
                                      {searchQuery || priorityFilter !== 'all' ? 'Reset filters' : 'Add a task'}
                                    </button>
                                  </div>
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
                                              isTopThree={dailyPlan.isTaskInTopThree(task.id, today)}
                                              timeBlock={dailyPlan.getTaskBlock(task.id, today)}
                                              density={store.preferences.density}
                                              onSelect={setSelectedTaskId}
                                              onToggleComplete={store.toggleTaskComplete}
                                              onToggleSubtask={handleToggleSubtask}
                                              onFilterTag={(tag) => handleSelectScope(`tag:${tag}`)}
                                              onToggleTopThree={handleToggleTopThree}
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
                                </motion.div>
                              </AnimatePresence>
                            </div>

                            <div className="pt-2">
                              <ProductivityAnalytics
                                tasks={store.tasks}
                                categories={store.categories}
                                completionLog={store.completionLog}
                                focusLog={pomodoro.focusLog}
                                collapsible
                                defaultExpanded
                              />
                            </div>
                          </>
                        )}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                );
              })()}
            </section>

            {/* Desktop Right Inspector / Mobile Bottom Sheet */}
            <TaskInspector
              task={selectedTask}
              categories={store.categories}
              suggestedTags={suggestedTags}
              remindersEnabled={store.preferences.remindersEnabled}
              isTopThree={selectedTask ? dailyPlan.isTaskInTopThree(selectedTask.id, today) : false}
              todayBlock={selectedTask ? dailyPlan.getTaskBlock(selectedTask.id, today) : null}
              onEnableReminders={() => store.updatePreferences({ remindersEnabled: true })}
              onClose={() => setSelectedTaskId(null)}
              onUpdate={store.updateTask}
              onDelete={store.deleteTask}
              onFocus={handleOpenTaskFocus}
              onToggleTopThree={handleToggleTopThree}
              onUpsertTimeBlock={dailyPlan.upsertTimeBlock}
              onRemoveTimeBlock={dailyPlan.removeTimeBlock}
              findNextOpenMinute={dailyPlan.findNextOpenMinute}
              onAttachmentOverlayChange={handleAttachmentOverlayChange}
            />
        </main>

        {/* Redesigned Symmetric 5-Slot Mobile Bottom Navigation Bar */}
        <MobileBottomNav
          activeView={store.preferences.viewMode}
          isOverlayOpen={showSync || showSettings}
          isDarkMode={isDarkMode}
          focusRunning={pomodoro.running}
          focusLabel={pomodoro.isDirty ? formatClock(pomodoro.remaining) : null}
          onSelectView={navigateViewMode}
          onQuickAdd={() => setShowCommand(true)}
        />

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
                className="w-6 h-6 rounded-full glass-btn flex items-center justify-center shrink-0"
                style={{ color: 'var(--text-primary)' }}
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

        {/* Subtle Storage Warning Banner (only shown if local storage is blocked or full) */}
        <AnimatePresence>
          {store.storageStatus !== 'available' && !store.storageWarningDismissed && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="fixed bottom-[132px] lg:bottom-16 left-4 right-4 sm:right-auto sm:max-w-[420px] z-40 liquid-glass-strong rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 shadow-xl border border-amber-500/30"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <p className="text-xs leading-snug flex-1 min-w-0" style={{ color: 'var(--text-primary)' }}>
                {store.storageStatus === 'quota_exceeded'
                  ? 'Browser storage is full — new changes may not save.'
                  : 'Storage is restricted (e.g. private mode) — tasks may not persist.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSettingsSubPage('backups');
                  setShowSettings(true);
                }}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-full glass-btn shrink-0 whitespace-nowrap"
                style={{ color: 'var(--text-primary)' }}
              >
                Backup
              </button>
              <button
                type="button"
                onClick={store.dismissStorageWarning}
                aria-label="Dismiss storage warning"
                className="w-6 h-6 rounded-full glass-btn flex items-center justify-center shrink-0"
                style={{ color: 'var(--text-primary)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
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
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full glass-btn text-xs font-semibold whitespace-nowrap"
                style={{ color: 'var(--text-primary)' }}
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={store.dismissUndo}
                aria-label="Dismiss"
                className="w-6 h-6 rounded-full glass-btn flex items-center justify-center shrink-0"
                style={{ color: 'var(--text-primary)' }}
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
          onClose={handleCloseSettings}
          subPage={settingsSubPage}
          onSubPageChange={setSettingsSubPage}
          searchActive={settingsSearchActive}
          onSearchActiveChange={setSettingsSearchActive}
          preferences={store.preferences}
          resolvedThemeId={store.resolvedThemeId}
          systemIsDark={store.systemIsDark}
          sync={store.sync}
          storageStatus={store.storageStatus}
          persistentStatus={store.persistentStatus}
          corruptBackupKeys={store.corruptBackupKeys}
          onUpdate={store.updatePreferences}
          onOpenSync={() => setShowSync(true)}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onExportJSON={() =>
            store.exportJSON({
              dailyPlan: {
                plansByDate: dailyPlan.plansByDate,
                timeBlocks: dailyPlan.timeBlocks,
              },
              savedFilters,
            })
          }
          onExportCSV={store.exportCSV}
          onImportJSON={store.importJSON}
          tasks={store.tasks}
          categories={store.categories}
          completionLog={store.completionLog}
          focusLog={pomodoro.focusLog}
          onClearAllData={async () => {
            clearAllAppStorage({ lockWrites: true });
            await clearAllAttachments();
            try {
              if (window.location.hash.includes('space=')) {
                window.history.replaceState(
                  null,
                  '',
                  window.location.pathname + window.location.search
                );
              }
            } catch {
              // ignore history errors
            }
            window.location.reload();
          }}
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

        <DailyRitualModal
          open={showDailyRitual}
          initialStep={ritualInitialStep}
          date={today}
          plan={dailyPlan.getPlanForDate(today)}
          tasks={store.tasks}
          categories={store.categories}
          timeBlocks={dailyPlan.timeBlocks}
          onClose={() => setShowDailyRitual(false)}
          onSetTopThree={dailyPlan.setTopThree}
          onSetIntention={dailyPlan.setDailyIntention}
          onUpsertBlock={dailyPlan.upsertTimeBlock}
          onRemoveBlock={dailyPlan.removeTimeBlock}
          onCompleteRitual={dailyPlan.completeRitual}
          onQuickCreateTask={(title, dueDate) =>
            store.addTask({
              title,
              priority: 'high',
              categoryId: store.categories[0]?.id,
              dueDate,
            })
          }
          onOpenDayView={handleOpenTimeBlocks}
          findNextOpenMinute={dailyPlan.findNextOpenMinute}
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
                  navigateViewMode('focus');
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
                className="w-7 h-7 rounded-full glass-btn-accent flex items-center justify-center"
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

        <TemplateLibraryModal
          open={showTemplates}
          onClose={() => setShowTemplates(false)}
          categories={store.categories}
          onApplyTemplate={handleApplyTemplate}
        />

        <CommandBar
          open={showCommand}
          onClose={() => setShowCommand(false)}
          tasks={store.tasks}
          categories={store.categories}
          viewMode={store.preferences.viewMode}
          soundEnabled={store.preferences.soundEnabled}
          onCreateTask={store.addTask}
          onAddCategory={store.addCategory}
          onSelectTask={setSelectedTaskId}
          onToggleView={() =>
            navigateViewMode(store.preferences.viewMode === 'list' ? 'board' : 'list')
          }
          onSetView={navigateViewMode}
          onOpenSync={() => setShowSync(true)}
          onOpenSettings={() => {
            setSettingsSubPage('root');
            setShowSettings(true);
          }}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onToggleSound={() =>
            store.updatePreferences({ soundEnabled: !store.preferences.soundEnabled })
          }
          onOpenRitual={() => handleOpenRitual('priorities')}
          onOpenTimeBlocks={handleOpenTimeBlocks}
          onOpenTemplates={() => setShowTemplates(true)}
        />
      </div>
    </MotionConfig>
  );
}