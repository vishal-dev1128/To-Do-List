import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  createDefaultCategories,
  createInitialCompletionLog,
  createStarterTasks,
  DEFAULT_PREFERENCES,
} from '../lib/defaults';
import {
  advanceReminder,
  formatDueDate,
  generateId,
  generateSpaceId,
  isValidSpaceId,
  nextOccurrenceISO,
  sanitizeTags,
  todayISO,
} from '../lib/quickParse';
import { playSound, setSoundEnabled } from '../lib/audio';
import { setHapticsEnabled, triggerHaptic } from '../lib/haptics';
import { applyThemeToDocument, resolveEffectiveThemeId, THEME_MAP } from '../lib/themes';
import { useSystemDarkMode } from './useSystemDarkMode';
import type {
  AppearanceMode,
  AppPreferences,
  Category,
  Priority,
  RecurrenceRule,
  Subtask,
  SyncState,
  Task,
  TaskStatus,
  ThemeId,
} from '../types';

const STORAGE_KEYS = {
  tasks: 'vela_tasks_v1',
  categories: 'vela_categories_v1',
  prefs: 'ace_prefs_v2',
  spaceId: 'vela_space_id_v1',
  spaceTitle: 'ace_space_title_v2',
  completionLog: 'ace_completion_log_v1',
};

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

function writeJSON<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const s = (val as { seconds: number }).seconds;
    return typeof s === 'number' ? s * 1000 : Date.now();
  }
  return Date.now();
}

function sanitizeSubtasks(subtasks: Subtask[]): Subtask[] {
  return subtasks
    .slice(0, 50)
    .map((s) => ({
      id: (s.id || generateId('sub')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || generateId('sub'),
      title: (s.title || '').trim().slice(0, 200),
      completed: Boolean(s.completed),
    }))
    .filter((s) => s.title.length > 0);
}

function normalizeTask(raw: Partial<Task>): Task {
  const validRecurrence: RecurrenceRule =
    raw.recurrence && ['none', 'daily', 'weekdays', 'weekly', 'monthly'].includes(raw.recurrence)
      ? raw.recurrence
      : 'none';
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : generateId('task'),
    title: typeof raw.title === 'string' ? raw.title : 'Untitled',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    status: (raw.status as TaskStatus) || 'todo',
    priority: (raw.priority as Priority) || 'medium',
    categoryId: typeof raw.categoryId === 'string' && raw.categoryId ? raw.categoryId : 'cat_inbox',
    dueDate: typeof raw.dueDate === 'string' ? raw.dueDate : '',
    order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 0,
    subtasks: Array.isArray(raw.subtasks) ? raw.subtasks : [],
    recurrence: validRecurrence,
    reminderAt: typeof raw.reminderAt === 'string' ? raw.reminderAt.slice(0, 32) : '',
    tags: sanitizeTags(raw.tags),
    completedAt: typeof raw.completedAt === 'number' ? raw.completedAt : null,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

function sanitizeTaskPayload(task: Task, isCreate: boolean) {
  const base = {
    id: task.id,
    title: task.title.trim().slice(0, 200) || 'Untitled task',
    notes: (task.notes || '').slice(0, 4000),
    status: task.status,
    priority: task.priority,
    categoryId: task.categoryId || 'cat_inbox',
    dueDate: (task.dueDate || '').slice(0, 32),
    order: Math.max(-1000000, Math.min(1000000, Number.isFinite(task.order) ? task.order : 0)),
    subtasks: sanitizeSubtasks(task.subtasks || []),
    recurrence: task.recurrence || 'none',
    reminderAt: (task.reminderAt || '').slice(0, 32),
    tags: sanitizeTags(task.tags),
    completedAt: typeof task.completedAt === 'number' ? task.completedAt : null,
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return { ...base, createdAt: serverTimestamp() };
  }
  return base;
}

function sanitizeCategoryPayload(cat: Category, isCreate: boolean) {
  const validColor = /^#[0-9a-fA-F]{6}$/.test(cat.color) ? cat.color : '#38bdf8';
  const base = {
    id: cat.id,
    name: cat.name.trim().slice(0, 40) || 'Category',
    color: validColor,
    order: Math.max(0, Math.min(1000, Math.round(Number.isFinite(cat.order) ? cat.order : 0))),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return { ...base, createdAt: serverTimestamp() };
  }
  return base;
}

function extractSpaceIdFromHash(): string | null {
  try {
    const hash = window.location.hash || '';
    const match = hash.match(/space=([a-zA-Z0-9_-]+)/);
    if (match && isValidSpaceId(match[1])) {
      return match[1];
    }
  } catch {
    // ignore
  }
  return null;
}

export interface DeletedUndoItem {
  task: Task;
  expiresAt: number;
}

export interface NoticeItem {
  id: number;
  message: string;
}

export function useTaskStore(isOnline: boolean) {
  const [tasks, setTasks] = useState<Task[]>(() =>
    readJSON<Partial<Task>[]>(STORAGE_KEYS.tasks, createStarterTasks()).map(normalizeTask)
  );
  const [categories, setCategories] = useState<Category[]>(() =>
    readJSON<Category[]>(STORAGE_KEYS.categories, createDefaultCategories())
  );
  const [completionLog, setCompletionLog] = useState<Record<string, number>>(() =>
    readJSON<Record<string, number>>(STORAGE_KEYS.completionLog, createInitialCompletionLog())
  );
  const systemIsDark = useSystemDarkMode();
  const [preferences, setPreferences] = useState<AppPreferences>(() => {
    const saved = readJSON<Partial<AppPreferences>>(STORAGE_KEYS.prefs, {});
    const merged: AppPreferences = {
      ...DEFAULT_PREFERENCES,
      ...saved,
    };
    if (!saved.appearanceMode && saved.themeId) {
      merged.appearanceMode = THEME_MAP[saved.themeId]?.mode ?? 'system';
    }
    return merged;
  });
  const resolvedThemeId = resolveEffectiveThemeId(
    preferences.themeId,
    preferences.appearanceMode,
    systemIsDark
  );
  const [undoItem, setUndoItem] = useState<DeletedUndoItem | null>(null);
  const [notice, setNotice] = useState<NoticeItem | null>(null);

  const [sync, setSync] = useState<SyncState>(() => {
    const fromHash = extractSpaceIdFromHash();
    const stored = readJSON<string | null>(STORAGE_KEYS.spaceId, null);
    const activeSpace = fromHash || (stored && isValidSpaceId(stored) ? stored : null);
    const storedTitle = readJSON<string>(STORAGE_KEYS.spaceTitle, 'My ACE Space');
    return {
      spaceId: activeSpace,
      spaceTitle: storedTitle,
      status: activeSpace ? 'connecting' : 'local',
      lastSyncedAt: null,
      errorMessage: null,
    };
  });

  const undoTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const syncRef = useRef(sync);
  syncRef.current = sync;

  const showNotice = useCallback((message: string) => {
    if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current);
    setNotice({ id: Date.now(), message });
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
    }, 4200);
  }, []);

  const dismissNotice = useCallback(() => {
    if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current);
    setNotice(null);
  }, []);

  // Apply resolved theme, blur, motion, sound & haptics immediately
  useEffect(() => {
    applyThemeToDocument(
      resolvedThemeId,
      preferences.glassIntensity,
      preferences.reducedMotion
    );
    setSoundEnabled(preferences.soundEnabled);
    setHapticsEnabled(preferences.hapticsEnabled);
    writeJSON(STORAGE_KEYS.prefs, preferences);
  }, [preferences, resolvedThemeId]);

  // Persist locally on every change (offline-first instant backup)
  useEffect(() => {
    writeJSON(STORAGE_KEYS.tasks, tasks);
  }, [tasks]);

  useEffect(() => {
    writeJSON(STORAGE_KEYS.categories, categories);
  }, [categories]);

  useEffect(() => {
    writeJSON(STORAGE_KEYS.completionLog, completionLog);
  }, [completionLog]);

  // Persist space ID & update hash
  useEffect(() => {
    writeJSON(STORAGE_KEYS.spaceId, sync.spaceId);
    writeJSON(STORAGE_KEYS.spaceTitle, sync.spaceTitle);
    if (sync.spaceId) {
      if (!window.location.hash.includes(sync.spaceId)) {
        window.history.replaceState(null, '', `#space=${sync.spaceId}`);
      }
    } else if (window.location.hash.includes('space=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, [sync.spaceId, sync.spaceTitle]);

  // Handle online/offline reflection on sync state
  useEffect(() => {
    setSync((prev) => {
      if (!prev.spaceId) return prev;
      if (!isOnline && prev.status !== 'offline') {
        return { ...prev, status: 'offline' };
      }
      if (isOnline && prev.status === 'offline') {
        return { ...prev, status: 'connecting' };
      }
      return prev;
    });
  }, [isOnline]);

  // Real-time Firestore listener when a Cloud Sync Space is active
  useEffect(() => {
    const spaceId = sync.spaceId;
    if (!spaceId || !isValidSpaceId(spaceId)) return;

    const spacePath = `syncSpaces/${spaceId}`;
    const tasksPath = `${spacePath}/tasks`;
    const catsPath = `${spacePath}/categories`;

    let active = true;

    const unsubSpace = onSnapshot(
      doc(db, 'syncSpaces', spaceId),
      (snap) => {
        if (!active) return;
        if (!snap.exists()) {
          setSync((prev) => ({
            ...prev,
            status: 'error',
            errorMessage: 'Sync space not found. Check your key or create a new space.',
          }));
          return;
        }
        const data = snap.data();
        setSync((prev) => ({
          ...prev,
          spaceTitle: typeof data.title === 'string' ? data.title : prev.spaceTitle,
          status: navigator.onLine ? 'synced' : 'offline',
          lastSyncedAt: Date.now(),
          errorMessage: null,
        }));
        if (
          typeof data.themeId === 'string' &&
          ['aurora', 'glacier', 'obsidian', 'quartz', 'ocean', 'rose'].includes(data.themeId)
        ) {
          setPreferences((prev) =>
            prev.themeId === data.themeId ? prev : { ...prev, themeId: data.themeId as ThemeId }
          );
        }
      },
      (err) => {
        if (!active) return;
        setSync((prev) => ({
          ...prev,
          status: 'error',
          errorMessage: 'Could not sync workspace metadata.',
        }));
        try {
          handleFirestoreError(err, OperationType.GET, spacePath);
        } catch {
          // logged by handleFirestoreError
        }
      }
    );

    const tasksQuery = query(collection(db, tasksPath), limit(300));
    const unsubTasks = onSnapshot(
      tasksQuery,
      (snap) => {
        if (!active) return;
        const remoteTasks: Task[] = snap.docs.map((d) => {
          const data = d.data();
          return normalizeTask({
            id: typeof data.id === 'string' ? data.id : d.id,
            title: typeof data.title === 'string' ? data.title : 'Untitled',
            notes: typeof data.notes === 'string' ? data.notes : '',
            status: (data.status as TaskStatus) || 'todo',
            priority: (data.priority as Priority) || 'medium',
            categoryId: typeof data.categoryId === 'string' ? data.categoryId : 'cat_inbox',
            dueDate: typeof data.dueDate === 'string' ? data.dueDate : '',
            order: typeof data.order === 'number' ? data.order : 0,
            subtasks: Array.isArray(data.subtasks) ? (data.subtasks as Subtask[]) : [],
            recurrence: data.recurrence as RecurrenceRule | undefined,
            reminderAt: typeof data.reminderAt === 'string' ? data.reminderAt : '',
            tags: Array.isArray(data.tags) ? (data.tags as string[]) : [],
            completedAt: typeof data.completedAt === 'number' ? data.completedAt : null,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          });
        });
        remoteTasks.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt);
        setTasks(remoteTasks);
        setSync((prev) => ({
          ...prev,
          status: navigator.onLine ? 'synced' : 'offline',
          lastSyncedAt: Date.now(),
        }));
      },
      (err) => {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.LIST, tasksPath);
        } catch {
          // logged
        }
      }
    );

    const catsQuery = query(collection(db, catsPath), limit(50));
    const unsubCats = onSnapshot(
      catsQuery,
      (snap) => {
        if (!active) return;
        if (snap.empty) return;
        const remoteCats: Category[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: typeof data.id === 'string' ? data.id : d.id,
            name: typeof data.name === 'string' ? data.name : 'Category',
            color: typeof data.color === 'string' ? data.color : '#38bdf8',
            order: typeof data.order === 'number' ? data.order : 0,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        remoteCats.sort((a, b) => a.order - b.order);
        setCategories(remoteCats);
      },
      (err) => {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.LIST, catsPath);
        } catch {
          // logged
        }
      }
    );

    return () => {
      active = false;
      unsubSpace();
      unsubTasks();
      unsubCats();
    };
  }, [sync.spaceId]);

  // Helper to safely run cloud mutations without blocking offline UI
  const runCloudWrite = useCallback(
    async (op: OperationType, path: string, fn: () => Promise<void>) => {
      if (!syncRef.current.spaceId) return;
      try {
        await fn();
      } catch (err) {
        setSync((prev) => ({
          ...prev,
          status: navigator.onLine ? 'error' : 'offline',
          errorMessage: navigator.onLine ? 'Cloud write failed. Changes kept locally.' : null,
        }));
        try {
          handleFirestoreError(err, op, path);
        } catch {
          // logged
        }
      }
    },
    []
  );

  // Create a brand new zero-login Cloud Sync Space and upload current local data
  const enableCloudSync = useCallback(async (title = 'My ACE Space') => {
    const newSpaceId = generateSpaceId();
    const cleanTitle = title.trim().slice(0, 60) || 'My ACE Space';
    setSync({
      spaceId: null,
      spaceTitle: cleanTitle,
      status: 'connecting',
      lastSyncedAt: null,
      errorMessage: null,
    });

    try {
      await setDoc(doc(db, 'syncSpaces', newSpaceId), {
        spaceId: newSpaceId,
        title: cleanTitle,
        themeId: preferences.themeId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(db);
      for (const cat of categoriesRef.current.slice(0, 40)) {
        batch.set(
          doc(db, 'syncSpaces', newSpaceId, 'categories', cat.id),
          sanitizeCategoryPayload(cat, true)
        );
      }
      for (const t of tasksRef.current.slice(0, 100)) {
        batch.set(
          doc(db, 'syncSpaces', newSpaceId, 'tasks', t.id),
          sanitizeTaskPayload(t, true)
        );
      }
      await batch.commit();

      setSync({
        spaceId: newSpaceId,
        spaceTitle: cleanTitle,
        status: 'synced',
        lastSyncedAt: Date.now(),
        errorMessage: null,
      });
      playSound('sync');
      triggerHaptic('complete');
      return { ok: true, spaceId: newSpaceId };
    } catch (err) {
      setSync((prev) => ({
        ...prev,
        status: 'error',
        errorMessage: 'Could not create Cloud Sync space. Check your connection.',
      }));
      try {
        handleFirestoreError(err, OperationType.CREATE, `syncSpaces/${newSpaceId}`);
      } catch {
        // logged
      }
      return { ok: false, error: 'Failed to create sync space' };
    }
  }, [preferences.themeId]);

  // Connect to an existing Cloud Sync Space using pasted key or share URL
  const joinCloudSpace = useCallback(async (rawInput: string) => {
    const trimmed = rawInput.trim();
    const match = trimmed.match(/(vela_[a-zA-Z0-9_-]{24,48})/);
    const spaceId = match ? match[1] : trimmed;
    if (!isValidSpaceId(spaceId)) {
      triggerHaptic('error');
      return { ok: false, error: 'Invalid sync key format.' };
    }

    setSync((prev) => ({ ...prev, status: 'connecting', errorMessage: null }));
    try {
      const snap = await getDoc(doc(db, 'syncSpaces', spaceId));
      if (!snap.exists()) {
        triggerHaptic('error');
        setSync((prev) => ({
          ...prev,
          status: prev.spaceId ? 'synced' : 'local',
          errorMessage: 'No workspace found with that key.',
        }));
        return { ok: false, error: 'No workspace found with that key.' };
      }
      const data = snap.data();
      setSync({
        spaceId,
        spaceTitle: typeof data.title === 'string' ? data.title : 'Shared Space',
        status: 'synced',
        lastSyncedAt: Date.now(),
        errorMessage: null,
      });
      playSound('sync');
      triggerHaptic('complete');
      return { ok: true, spaceId };
    } catch (err) {
      triggerHaptic('error');
      setSync((prev) => ({
        ...prev,
        status: 'error',
        errorMessage: 'Could not join sync space.',
      }));
      try {
        handleFirestoreError(err, OperationType.GET, `syncSpaces/${spaceId}`);
      } catch {
        // logged
      }
      return { ok: false, error: 'Connection error.' };
    }
  }, []);

  const disconnectCloudSync = useCallback(() => {
    setSync({
      spaceId: null,
      spaceTitle: 'My ACE Space',
      status: 'local',
      lastSyncedAt: null,
      errorMessage: null,
    });
    playSound('click');
    triggerHaptic('tap');
  }, []);

  const renameSyncSpace = useCallback(
    async (title: string) => {
      const clean = title.trim().slice(0, 60);
      if (!clean) return;
      setSync((prev) => ({ ...prev, spaceTitle: clean }));
      const sid = syncRef.current.spaceId;
      if (sid) {
        await runCloudWrite(OperationType.UPDATE, `syncSpaces/${sid}`, async () => {
          await updateDoc(doc(db, 'syncSpaces', sid), {
            title: clean,
            updatedAt: serverTimestamp(),
          });
        });
      }
    },
    [runCloudWrite]
  );

  // Preferences updates
  const updatePreferences = useCallback(
    (patch: Partial<AppPreferences>) => {
      setPreferences((prev) => {
        const next = { ...prev, ...patch };
        return next;
      });
      if (patch.themeId) {
        playSound('theme');
        triggerHaptic('select');
        const sid = syncRef.current.spaceId;
        if (sid) {
          void runCloudWrite(OperationType.UPDATE, `syncSpaces/${sid}`, async () => {
            await updateDoc(doc(db, 'syncSpaces', sid), {
              themeId: patch.themeId,
              updatedAt: serverTimestamp(),
            });
          });
        }
      }
    },
    [runCloudWrite]
  );

  // Task CRUD
  const addTask = useCallback(
    (input: {
      title: string;
      notes?: string;
      priority?: Priority;
      categoryId?: string;
      dueDate?: string;
      status?: TaskStatus;
      subtasks?: Subtask[];
      recurrence?: RecurrenceRule;
      reminderAt?: string;
      tags?: string[];
    }): Task | null => {
      const title = input.title.trim().slice(0, 200);
      if (!title) return null;
      const now = Date.now();
      const minOrder = tasksRef.current.reduce((acc, t) => Math.min(acc, t.order), 0);
      const newTask: Task = {
        id: generateId('task'),
        title,
        notes: (input.notes || '').slice(0, 4000),
        status: input.status || 'todo',
        priority: input.priority || 'medium',
        categoryId:
          input.categoryId && categoriesRef.current.some((c) => c.id === input.categoryId)
            ? input.categoryId
            : categoriesRef.current[0]?.id || 'cat_inbox',
        dueDate: input.dueDate || '',
        order: minOrder - 1,
        subtasks: sanitizeSubtasks(input.subtasks || []),
        recurrence: input.recurrence || 'none',
        reminderAt: (input.reminderAt || '').slice(0, 32),
        tags: sanitizeTags(input.tags),
        completedAt: input.status === 'done' ? now : null,
        createdAt: now,
        updatedAt: now,
      };
      setTasks((prev) => [newTask, ...prev]);
      playSound('add');
      triggerHaptic('tap');

      const sid = syncRef.current.spaceId;
      if (sid) {
        void runCloudWrite(
          OperationType.CREATE,
          `syncSpaces/${sid}/tasks/${newTask.id}`,
          async () => {
            await setDoc(
              doc(db, 'syncSpaces', sid, 'tasks', newTask.id),
              sanitizeTaskPayload(newTask, true)
            );
          }
        );
      }
      return newTask;
    },
    [runCloudWrite]
  );

  const updateTask = useCallback(
    (taskId: string, patch: Partial<Omit<Task, 'id' | 'createdAt'>>) => {
      let updated: Task | null = null;
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          updated = {
            ...t,
            ...patch,
            title: patch.title !== undefined ? patch.title.slice(0, 200) : t.title,
            notes: patch.notes !== undefined ? patch.notes.slice(0, 4000) : t.notes,
            subtasks: patch.subtasks !== undefined ? sanitizeSubtasks(patch.subtasks) : t.subtasks,
            tags: patch.tags !== undefined ? sanitizeTags(patch.tags) : t.tags,
            reminderAt: patch.reminderAt !== undefined ? patch.reminderAt.slice(0, 32) : t.reminderAt,
            updatedAt: Date.now(),
          };
          return updated;
        })
      );

      if (updated) {
        const taskToSync = updated as Task;
        const sid = syncRef.current.spaceId;
        if (sid) {
          void runCloudWrite(
            OperationType.UPDATE,
            `syncSpaces/${sid}/tasks/${taskId}`,
            async () => {
              await updateDoc(doc(db, 'syncSpaces', sid, 'tasks', taskId), {
                title: taskToSync.title.trim().slice(0, 200) || 'Untitled task',
                notes: taskToSync.notes.slice(0, 4000),
                status: taskToSync.status,
                priority: taskToSync.priority,
                categoryId: taskToSync.categoryId,
                dueDate: taskToSync.dueDate.slice(0, 32),
                order: Math.max(-1000000, Math.min(1000000, taskToSync.order)),
                subtasks: sanitizeSubtasks(taskToSync.subtasks),
                recurrence: taskToSync.recurrence || 'none',
                reminderAt: (taskToSync.reminderAt || '').slice(0, 32),
                tags: sanitizeTags(taskToSync.tags),
                completedAt: typeof taskToSync.completedAt === 'number' ? taskToSync.completedAt : null,
                updatedAt: serverTimestamp(),
              });
            }
          );
        }
      }
    },
    [runCloudWrite]
  );

  const recordCompletion = useCallback((delta: number) => {
    const key = todayISO();
    setCompletionLog((prev) => {
      const nextCount = Math.max(0, (prev[key] || 0) + delta);
      return { ...prev, [key]: nextCount };
    });
  }, []);

  const toggleTaskComplete = useCallback(
    (taskId: string) => {
      const target = tasksRef.current.find((t) => t.id === taskId);
      if (!target) return;

      // Recurring task rollover: log completion today and advance schedule
      if (target.status !== 'done' && target.recurrence && target.recurrence !== 'none') {
        const nextDue = nextOccurrenceISO(target.dueDate, target.recurrence);
        const nextReminder = target.reminderAt
          ? advanceReminder(target.reminderAt, nextDue)
          : '';
        const resetSubtasks = target.subtasks.map((s) => ({ ...s, completed: false }));
        updateTask(taskId, {
          status: 'todo',
          dueDate: nextDue,
          reminderAt: nextReminder,
          subtasks: resetSubtasks,
          completedAt: Date.now(),
        });
        recordCompletion(1);
        playSound('complete');
        triggerHaptic('complete');
        showNotice(`Completed — next due ${formatDueDate(nextDue).label}`);
        return;
      }

      const nextStatus: TaskStatus = target.status === 'done' ? 'todo' : 'done';
      updateTask(taskId, {
        status: nextStatus,
        completedAt: nextStatus === 'done' ? Date.now() : null,
      });
      if (nextStatus === 'done') {
        recordCompletion(1);
        playSound('complete');
        triggerHaptic('complete');
      } else {
        recordCompletion(-1);
        playSound('uncomplete');
        triggerHaptic('tap');
      }
    },
    [updateTask, recordCompletion, showNotice]
  );

  const deleteTask = useCallback(
    (taskId: string) => {
      const target = tasksRef.current.find((t) => t.id === taskId);
      if (!target) return;
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      playSound('delete');
      triggerHaptic('delete');

      if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
      setUndoItem({ task: target, expiresAt: Date.now() + 5500 });
      undoTimerRef.current = window.setTimeout(() => {
        setUndoItem(null);
      }, 5500);

      const sid = syncRef.current.spaceId;
      if (sid) {
        void runCloudWrite(
          OperationType.DELETE,
          `syncSpaces/${sid}/tasks/${taskId}`,
          async () => {
            await deleteDoc(doc(db, 'syncSpaces', sid, 'tasks', taskId));
          }
        );
      }
    },
    [runCloudWrite]
  );

  const undoDelete = useCallback(() => {
    if (!undoItem) return;
    if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
    const restored = { ...undoItem.task, updatedAt: Date.now() };
    setUndoItem(null);
    setTasks((prev) =>
      [restored, ...prev].sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
    );
    playSound('add');
    triggerHaptic('tap');

    const sid = syncRef.current.spaceId;
    if (sid) {
      void runCloudWrite(
        OperationType.CREATE,
        `syncSpaces/${sid}/tasks/${restored.id}`,
        async () => {
          await setDoc(
            doc(db, 'syncSpaces', sid, 'tasks', restored.id),
            sanitizeTaskPayload(restored, true)
          );
        }
      );
    }
  }, [undoItem, runCloudWrite]);

  const dismissUndo = useCallback(() => {
    if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
    setUndoItem(null);
  }, []);

  const clearCompleted = useCallback(() => {
    const doneTasks = tasksRef.current.filter((t) => t.status === 'done');
    if (doneTasks.length === 0) return;
    setTasks((prev) => prev.filter((t) => t.status !== 'done'));
    playSound('delete');
    triggerHaptic('delete');

    const sid = syncRef.current.spaceId;
    if (sid) {
      void runCloudWrite(OperationType.DELETE, `syncSpaces/${sid}/tasks`, async () => {
        const batch = writeBatch(db);
        doneTasks.slice(0, 100).forEach((t) => {
          batch.delete(doc(db, 'syncSpaces', sid, 'tasks', t.id));
        });
        await batch.commit();
      });
    }
  }, [runCloudWrite]);

  // Batch reorder (called once on onDragEnd, never during drag move)
  const commitTaskOrders = useCallback(
    (updates: Array<{ id: string; order: number; status?: TaskStatus; categoryId?: string }>) => {
      if (updates.length === 0) return;
      const map = new Map(updates.map((u) => [u.id, u]));
      const changed: Task[] = [];
      setTasks((prev) => {
        const next = prev.map((t) => {
          const u = map.get(t.id);
          if (!u) return t;
          const updated: Task = {
            ...t,
            order: u.order,
            status: u.status ?? t.status,
            categoryId: u.categoryId ?? t.categoryId,
            updatedAt: Date.now(),
          };
          changed.push(updated);
          return updated;
        });
        return next.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt);
      });

      const sid = syncRef.current.spaceId;
      if (sid && changed.length > 0) {
        void runCloudWrite(OperationType.UPDATE, `syncSpaces/${sid}/tasks`, async () => {
          const batch = writeBatch(db);
          changed.slice(0, 100).forEach((t) => {
            batch.update(doc(db, 'syncSpaces', sid, 'tasks', t.id), {
              order: Math.max(-1000000, Math.min(1000000, t.order)),
              status: t.status,
              categoryId: t.categoryId,
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
        });
      }
    },
    [runCloudWrite]
  );

  // Category CRUD
  const addCategory = useCallback(
    (name: string, color: string) => {
      const clean = name.trim().slice(0, 40);
      if (!clean) return null;
      const now = Date.now();
      const maxOrder = categoriesRef.current.reduce((acc, c) => Math.max(acc, c.order), -1);
      const newCat: Category = {
        id: generateId('cat'),
        name: clean,
        color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#38bdf8',
        order: Math.min(1000, maxOrder + 1),
        createdAt: now,
        updatedAt: now,
      };
      setCategories((prev) => [...prev, newCat]);
      playSound('add');
      triggerHaptic('tap');

      const sid = syncRef.current.spaceId;
      if (sid) {
        void runCloudWrite(
          OperationType.CREATE,
          `syncSpaces/${sid}/categories/${newCat.id}`,
          async () => {
            await setDoc(
              doc(db, 'syncSpaces', sid, 'categories', newCat.id),
              sanitizeCategoryPayload(newCat, true)
            );
          }
        );
      }
      return newCat;
    },
    [runCloudWrite]
  );

  const deleteCategory = useCallback(
    (categoryId: string) => {
      if (categoriesRef.current.length <= 1) return;
      const fallbackId = categoriesRef.current.find((c) => c.id !== categoryId)?.id || 'cat_inbox';
      const affectedTasks = tasksRef.current.filter((t) => t.categoryId === categoryId);

      setCategories((prev) => prev.filter((c) => c.id !== categoryId));
      setTasks((prev) =>
        prev.map((t) =>
          t.categoryId === categoryId ? { ...t, categoryId: fallbackId, updatedAt: Date.now() } : t
        )
      );
      playSound('delete');
      triggerHaptic('delete');

      const sid = syncRef.current.spaceId;
      if (sid) {
        void runCloudWrite(
          OperationType.DELETE,
          `syncSpaces/${sid}/categories/${categoryId}`,
          async () => {
            const batch = writeBatch(db);
            batch.delete(doc(db, 'syncSpaces', sid, 'categories', categoryId));
            affectedTasks.slice(0, 100).forEach((t) => {
              batch.update(doc(db, 'syncSpaces', sid, 'tasks', t.id), {
                categoryId: fallbackId,
                updatedAt: serverTimestamp(),
              });
            });
            await batch.commit();
          }
        );
      }
    },
    [runCloudWrite]
  );

  // Import / Export helpers
  const exportJSON = useCallback(() => {
    const payload = {
      app: 'ACE',
      version: 1,
      exportedAt: new Date().toISOString(),
      categories: categoriesRef.current,
      tasks: tasksRef.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ace-tasks-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    playSound('click');
    triggerHaptic('tap');
  }, []);

  const exportCSV = useCallback(() => {
    const catMap = new Map(categoriesRef.current.map((c) => [c.id, c.name]));
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Title', 'Status', 'Priority', 'Category', 'Due Date', 'Subtasks', 'Notes'];
    const rows = tasksRef.current.map((t) => [
      esc(t.title),
      esc(t.status),
      esc(t.priority),
      esc(catMap.get(t.categoryId) || ''),
      esc(t.dueDate),
      esc(`${t.subtasks.filter((s) => s.completed).length}/${t.subtasks.length}`),
      esc(t.notes),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ace-tasks-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    playSound('click');
    triggerHaptic('tap');
  }, []);

  const importJSON = useCallback(
    async (file: File): Promise<{ ok: boolean; count: number; error?: string }> => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as { tasks?: Task[]; categories?: Category[] };
        if (!Array.isArray(parsed.tasks)) {
          return { ok: false, count: 0, error: 'Invalid ACE backup file.' };
        }
        const safeCats = Array.isArray(parsed.categories) && parsed.categories.length > 0
          ? parsed.categories.slice(0, 40).map((c, i) => ({
              id: (c.id || generateId('cat')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
              name: String(c.name || 'Category').slice(0, 40),
              color: /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : '#38bdf8',
              order: i,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            }))
          : categoriesRef.current;

        const safeTasks = parsed.tasks.slice(0, 200).map((t, i) =>
          normalizeTask({
            ...t,
            id: generateId('task'),
            title: String(t.title || 'Untitled').slice(0, 200),
            notes: String(t.notes || '').slice(0, 4000),
            status: (['todo', 'in_progress', 'done'].includes(t.status) ? t.status : 'todo') as TaskStatus,
            priority: (['urgent', 'high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium') as Priority,
            categoryId: safeCats.some((c) => c.id === t.categoryId) ? t.categoryId : safeCats[0].id,
            dueDate: typeof t.dueDate === 'string' ? t.dueDate.slice(0, 32) : '',
            order: i,
            subtasks: sanitizeSubtasks(Array.isArray(t.subtasks) ? t.subtasks : []),
            createdAt: Date.now(),
            updatedAt: Date.now(),
          })
        );

        setCategories(safeCats);
        setTasks(safeTasks);

        const sid = syncRef.current.spaceId;
        if (sid) {
          await runCloudWrite(OperationType.WRITE, `syncSpaces/${sid}`, async () => {
            const batch = writeBatch(db);
            safeCats.forEach((c) => {
              batch.set(
                doc(db, 'syncSpaces', sid, 'categories', c.id),
                sanitizeCategoryPayload(c, true)
              );
            });
            safeTasks.slice(0, 100).forEach((t) => {
              batch.set(
                doc(db, 'syncSpaces', sid, 'tasks', t.id),
                sanitizeTaskPayload(t, true)
              );
            });
            await batch.commit();
          });
        }
        playSound('sync');
        triggerHaptic('complete');
        return { ok: true, count: safeTasks.length };
      } catch {
        triggerHaptic('error');
        return { ok: false, count: 0, error: 'Could not parse JSON file.' };
      }
    },
    [runCloudWrite]
  );

  return {
    tasks,
    categories,
    completionLog,
    preferences,
    resolvedThemeId,
    systemIsDark,
    sync,
    undoItem,
    notice,
    showNotice,
    dismissNotice,
    addTask,
    updateTask,
    toggleTaskComplete,
    deleteTask,
    undoDelete,
    dismissUndo,
    clearCompleted,
    commitTaskOrders,
    addCategory,
    deleteCategory,
    updatePreferences,
    enableCloudSync,
    joinCloudSpace,
    disconnectCloudSync,
    renameSyncSpace,
    exportJSON,
    exportCSV,
    importJSON,
  };
}
