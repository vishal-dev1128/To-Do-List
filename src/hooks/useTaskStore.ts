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
import {
  CORRUPT_BACKUP_KEYS,
  CURRENT_SCHEMA_VERSION,
  LEGACY_STORAGE_KEYS,
  STORAGE_KEYS,
  getActiveCorruptBackupKeys,
  mergeCategories,
  mergeTasks,
  normalizeTaskRecord,
  parseAndValidateBackup,
  probeStorageAvailability,
  readVersioned,
  requestPersistentStorage,
  subscribeStorageEvent,
  subscribeStorageStatus,
  validateCategoryArray,
  validateCompletionLog,
  validateTaskArray,
  writeVersioned,
  type PersistentStorageStatus,
  type StorageAvailabilityStatus,
} from '../lib/storageService';
import type {
  AppearanceMode,
  AppPreferences,
  Category,
  DailyPlanEntry,
  Priority,
  RecurrenceRule,
  SavedFilter,
  Subtask,
  SyncState,
  Task,
  TaskStatus,
  ThemeId,
  TimeBlock,
} from '../types';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const s = (val as { seconds: number }).seconds;
    return typeof s === 'number' ? s * 1000 : Date.now();
  }
  return Date.now();
}

function isRateOrQuotaError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('rate exceeded') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('429')
  );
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
  return (
    normalizeTaskRecord(raw) ?? {
      id: generateId('task'),
      title: 'Untitled',
      notes: '',
      status: 'todo',
      priority: 'medium',
      categoryId: 'cat_inbox',
      dueDate: '',
      order: 0,
      subtasks: [],
      recurrence: 'none',
      reminderAt: '',
      tags: [],
      completedAt: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
  );
}

function validatePreferences(data: unknown): Partial<AppPreferences> | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return data as Partial<AppPreferences>;
}

function validateSpaceId(data: unknown): string | null {
  if (data === null) return null;
  if (typeof data === 'string' && isValidSpaceId(data)) return data;
  return null;
}

function validateSpaceTitle(data: unknown): string | null {
  if (typeof data === 'string' && data.trim()) return data.trim().slice(0, 60);
  return null;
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

export interface ExportBackupExtra {
  dailyPlan?: {
    plansByDate: Record<string, DailyPlanEntry>;
    timeBlocks: TimeBlock[];
  };
  savedFilters?: SavedFilter[];
}

export interface ImportBackupResult {
  ok: boolean;
  count: number;
  added?: number;
  updated?: number;
  mode?: 'merge' | 'replace';
  error?: string;
}

export function useTaskStore(isOnline: boolean) {
  // Synchronous lazy hydration snapshot so initial empty state can never overwrite saved data
  const hydrationRef = useRef<{
    tasks: ReturnType<typeof readVersioned<Task[]>>;
    categories: ReturnType<typeof readVersioned<Category[]>>;
    completionLog: ReturnType<typeof readVersioned<Record<string, number>>>;
    prefs: ReturnType<typeof readVersioned<Partial<AppPreferences>>>;
    prefsMerged: AppPreferences;
    spaceId: ReturnType<typeof readVersioned<string | null>>;
    spaceTitle: ReturnType<typeof readVersioned<string>>;
    initialStatus: StorageAvailabilityStatus;
  } | null>(null);

  if (!hydrationRef.current) {
    const initialStatus = probeStorageAvailability();
    const tasksRead = readVersioned<Task[]>({
      key: STORAGE_KEYS.tasks,
      legacyKeys: LEGACY_STORAGE_KEYS.tasks,
      corruptBackupKey: CORRUPT_BACKUP_KEYS.tasks,
      fallback: () => createStarterTasks().map(normalizeTask),
      validate: validateTaskArray,
    });
    const categoriesRead = readVersioned<Category[]>({
      key: STORAGE_KEYS.categories,
      legacyKeys: LEGACY_STORAGE_KEYS.categories,
      corruptBackupKey: CORRUPT_BACKUP_KEYS.categories,
      fallback: () => createDefaultCategories(),
      validate: validateCategoryArray,
    });
    const completionLogRead = readVersioned<Record<string, number>>({
      key: STORAGE_KEYS.completionLog,
      corruptBackupKey: CORRUPT_BACKUP_KEYS.completionLog,
      fallback: () => createInitialCompletionLog(),
      validate: validateCompletionLog,
    });
    const prefsRead = readVersioned<Partial<AppPreferences>>({
      key: STORAGE_KEYS.prefs,
      corruptBackupKey: CORRUPT_BACKUP_KEYS.prefs,
      fallback: () => ({}),
      validate: validatePreferences,
    });
    const prefsMerged: AppPreferences = {
      ...DEFAULT_PREFERENCES,
      ...prefsRead.value,
    };
    if (!prefsRead.value.appearanceMode && prefsRead.value.themeId) {
      prefsMerged.appearanceMode = THEME_MAP[prefsRead.value.themeId]?.mode ?? 'system';
    }
    const spaceIdRead = readVersioned<string | null>({
      key: STORAGE_KEYS.spaceId,
      legacyKeys: LEGACY_STORAGE_KEYS.spaceId,
      corruptBackupKey: CORRUPT_BACKUP_KEYS.spaceId,
      fallback: () => null,
      validate: (val) => (val === null ? null : validateSpaceId(val)),
    });
    const spaceTitleRead = readVersioned<string>({
      key: STORAGE_KEYS.spaceTitle,
      corruptBackupKey: CORRUPT_BACKUP_KEYS.spaceTitle,
      fallback: () => 'My ACE Space',
      validate: validateSpaceTitle,
    });
    hydrationRef.current = {
      tasks: tasksRead,
      categories: categoriesRead,
      completionLog: completionLogRead,
      prefs: prefsRead,
      prefsMerged,
      spaceId: spaceIdRead,
      spaceTitle: spaceTitleRead,
      initialStatus,
    };
  }

  const initial = hydrationRef.current;

  const [tasks, setTasks] = useState<Task[]>(() => initial.tasks.value);
  const [categories, setCategories] = useState<Category[]>(() => initial.categories.value);
  const [completionLog, setCompletionLog] = useState<Record<string, number>>(
    () => initial.completionLog.value
  );
  const systemIsDark = useSystemDarkMode();
  const [preferences, setPreferences] = useState<AppPreferences>(() => initial.prefsMerged);
  const resolvedThemeId = resolveEffectiveThemeId(
    preferences.themeId,
    preferences.appearanceMode,
    systemIsDark
  );
  const [undoItem, setUndoItem] = useState<DeletedUndoItem | null>(null);
  const [notice, setNotice] = useState<NoticeItem | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageAvailabilityStatus>(
    () => initial.initialStatus
  );
  const [persistentStatus, setPersistentStatus] =
    useState<PersistentStorageStatus>('not_persisted');
  const [corruptBackupKeys, setCorruptBackupKeys] = useState<string[]>(() =>
    getActiveCorruptBackupKeys()
  );
  const [storageWarningDismissed, setStorageWarningDismissed] = useState(false);

  const [sync, setSync] = useState<SyncState>(() => {
    const fromHash = extractSpaceIdFromHash();
    const stored = initial.spaceId.value;
    const activeSpace = fromHash || (stored && isValidSpaceId(stored) ? stored : null);
    const storedTitle = initial.spaceTitle.value || 'My ACE Space';
    return {
      spaceId: activeSpace,
      spaceTitle: storedTitle,
      status: activeSpace ? 'connecting' : 'local',
      lastSyncedAt: null,
      errorMessage: null,
    };
  });

  const isHydratedRef = useRef(false);
  const cloudBackoffUntilRef = useRef<number>(0);
  const rateNoticeShownRef = useRef<boolean>(false);
  const skipTasksWriteRef = useRef(initial.tasks.recoveredFromCorruption);
  const skipCategoriesWriteRef = useRef(initial.categories.recoveredFromCorruption);
  const skipLogWriteRef = useRef(initial.completionLog.recoveredFromCorruption);
  const skipPrefsWriteRef = useRef(initial.prefs.recoveredFromCorruption);
  const skipSpaceWriteRef = useRef(
    initial.spaceId.recoveredFromCorruption || initial.spaceTitle.recoveredFromCorruption
  );
  const crossTabTasksRef = useRef(false);
  const crossTabCatsRef = useRef(false);
  const crossTabLogRef = useRef(false);
  const crossTabPrefsRef = useRef(false);
  const corruptNoticeShownRef = useRef(false);

  const undoTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const completionLogRef = useRef(completionLog);
  completionLogRef.current = completionLog;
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

  const dismissStorageWarning = useCallback(() => {
    setStorageWarningDismissed(true);
  }, []);

  // Mark hydration complete, request persistent storage, and subscribe to storage health
  useEffect(() => {
    isHydratedRef.current = true;
    const unsubStatus = subscribeStorageStatus((next) => {
      setStorageStatus(next);
      if (next !== 'available') {
        setStorageWarningDismissed(false);
      }
    });
    void requestPersistentStorage().then((res) => {
      setPersistentStatus(res);
    });

    if (initial.tasks.recoveredFromCorruption && !corruptNoticeShownRef.current) {
      corruptNoticeShownRef.current = true;
      setCorruptBackupKeys(getActiveCorruptBackupKeys());
      showNotice('Recovered safely from unreadable data — backup preserved in Settings.');
    }

    return () => {
      unsubStatus();
    };
  }, [initial.tasks.recoveredFromCorruption, showNotice]);

  // Cross-tab synchronization via window storage event
  useEffect(() => {
    return subscribeStorageEvent(
      [
        STORAGE_KEYS.tasks,
        STORAGE_KEYS.categories,
        STORAGE_KEYS.completionLog,
        STORAGE_KEYS.prefs,
      ],
      (evt) => {
        if (evt.key === STORAGE_KEYS.tasks) {
          const valid = validateTaskArray(evt.data);
          if (!valid) return;
          crossTabTasksRef.current = true;
          skipTasksWriteRef.current = false;
          setTasks(valid);
          return;
        }
        if (evt.key === STORAGE_KEYS.categories) {
          const valid = validateCategoryArray(evt.data);
          if (!valid) return;
          crossTabCatsRef.current = true;
          skipCategoriesWriteRef.current = false;
          setCategories(valid);
          return;
        }
        if (evt.key === STORAGE_KEYS.completionLog) {
          const valid = validateCompletionLog(evt.data);
          if (!valid) return;
          crossTabLogRef.current = true;
          skipLogWriteRef.current = false;
          setCompletionLog(valid);
          return;
        }
        if (evt.key === STORAGE_KEYS.prefs) {
          const valid = validatePreferences(evt.data);
          if (!valid) return;
          crossTabPrefsRef.current = true;
          skipPrefsWriteRef.current = false;
          setPreferences((prev) => ({ ...prev, ...valid }));
        }
      }
    );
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
    if (!isHydratedRef.current) return;
    if (crossTabPrefsRef.current) {
      crossTabPrefsRef.current = false;
      return;
    }
    if (skipPrefsWriteRef.current) {
      if (preferences === initial.prefsMerged) return;
      skipPrefsWriteRef.current = false;
    }
    writeVersioned(STORAGE_KEYS.prefs, preferences, CURRENT_SCHEMA_VERSION);
  }, [preferences, resolvedThemeId, initial.prefsMerged]);

  // Persist locally on every change (StrictMode-safe hydration guard + corrupt recovery guard)
  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (crossTabTasksRef.current) {
      crossTabTasksRef.current = false;
      return;
    }
    if (skipTasksWriteRef.current) {
      if (tasks === initial.tasks.value) return;
      skipTasksWriteRef.current = false;
    }
    writeVersioned(STORAGE_KEYS.tasks, tasks, CURRENT_SCHEMA_VERSION);
  }, [tasks, initial.tasks.value]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (crossTabCatsRef.current) {
      crossTabCatsRef.current = false;
      return;
    }
    if (skipCategoriesWriteRef.current) {
      if (categories === initial.categories.value) return;
      skipCategoriesWriteRef.current = false;
    }
    writeVersioned(STORAGE_KEYS.categories, categories, CURRENT_SCHEMA_VERSION);
  }, [categories, initial.categories.value]);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (crossTabLogRef.current) {
      crossTabLogRef.current = false;
      return;
    }
    if (skipLogWriteRef.current) {
      if (completionLog === initial.completionLog.value) return;
      skipLogWriteRef.current = false;
    }
    writeVersioned(STORAGE_KEYS.completionLog, completionLog, CURRENT_SCHEMA_VERSION);
  }, [completionLog, initial.completionLog.value]);

  // Persist space ID & update hash
  useEffect(() => {
    const unchangedRecoveredSpace =
      skipSpaceWriteRef.current &&
      sync.spaceId === initial.spaceId.value &&
      sync.spaceTitle === initial.spaceTitle.value;
    if (isHydratedRef.current && !unchangedRecoveredSpace) {
      skipSpaceWriteRef.current = false;
      writeVersioned(STORAGE_KEYS.spaceId, sync.spaceId, CURRENT_SCHEMA_VERSION);
      writeVersioned(STORAGE_KEYS.spaceTitle, sync.spaceTitle, CURRENT_SCHEMA_VERSION);
    }
    if (sync.spaceId) {
      if (!window.location.hash.includes(sync.spaceId)) {
        window.history.replaceState(null, '', `#space=${sync.spaceId}`);
      }
    } else if (window.location.hash.includes('space=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, [sync.spaceId, sync.spaceTitle, initial.spaceId.value, initial.spaceTitle.value]);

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
        const limited = isRateOrQuotaError(err);
        if (limited) {
          cloudBackoffUntilRef.current = Date.now() + 60_000;
        }
        setSync((prev) => ({
          ...prev,
          status: 'error',
          errorMessage: limited
            ? 'Cloud rate/quota limit reached. All changes are safely kept locally.'
            : 'Could not sync workspace metadata.',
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
        // Never overwrite non-empty local tasks with an empty cold-cache snapshot before server confirms
        if (snap.metadata.fromCache && remoteTasks.length === 0 && tasksRef.current.length > 0) {
          return;
        }
        setTasks(remoteTasks);
        setSync((prev) => ({
          ...prev,
          status: navigator.onLine ? 'synced' : 'offline',
          lastSyncedAt: Date.now(),
        }));
      },
      (err) => {
        if (!active) return;
        if (isRateOrQuotaError(err)) {
          cloudBackoffUntilRef.current = Date.now() + 60_000;
          setSync((prev) => ({
            ...prev,
            status: 'error',
            errorMessage: 'Cloud rate/quota limit reached. All changes are safely kept locally.',
          }));
        }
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
        if (isRateOrQuotaError(err)) {
          cloudBackoffUntilRef.current = Date.now() + 60_000;
        }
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

  // Helper to safely run cloud mutations with rate/quota cooldown backoff
  const runCloudWrite = useCallback(
    async (op: OperationType, path: string, fn: () => Promise<void>) => {
      if (!syncRef.current.spaceId) return;
      if (Date.now() < cloudBackoffUntilRef.current) {
        return;
      }
      try {
        await fn();
        rateNoticeShownRef.current = false;
      } catch (err) {
        const limited = isRateOrQuotaError(err);
        if (limited) {
          cloudBackoffUntilRef.current = Date.now() + 60_000;
          if (!rateNoticeShownRef.current) {
            rateNoticeShownRef.current = true;
            showNotice('Cloud rate limit hit — paused sync for 60s. Changes saved locally.');
          }
        }
        setSync((prev) => ({
          ...prev,
          status: navigator.onLine ? 'error' : 'offline',
          errorMessage: limited
            ? 'Cloud rate/quota limit reached — paused briefly. Changes kept locally.'
            : navigator.onLine
            ? 'Cloud write failed. Changes kept locally.'
            : null,
        }));
        try {
          handleFirestoreError(err, op, path);
        } catch {
          // logged
        }
      }
    },
    [showNotice]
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
      const themeChanged = Boolean(patch.themeId && patch.themeId !== preferences.themeId);
      setPreferences((prev) => ({ ...prev, ...patch }));
      if (patch.themeId) {
        playSound('theme');
        triggerHaptic('select');
        const sid = syncRef.current.spaceId;
        if (sid && themeChanged) {
          void runCloudWrite(OperationType.UPDATE, `syncSpaces/${sid}`, async () => {
            await updateDoc(doc(db, 'syncSpaces', sid), {
              themeId: patch.themeId,
              updatedAt: serverTimestamp(),
            });
          });
        }
      }
    },
    [runCloudWrite, preferences.themeId]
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

  const recordCompletion = useCallback((delta: number) => {
    const key = todayISO();
    setCompletionLog((prev) => {
      const nextCount = Math.max(0, (prev[key] || 0) + delta);
      return { ...prev, [key]: nextCount };
    });
  }, []);

  const updateTask = useCallback(
    (taskId: string, patch: Partial<Omit<Task, 'id' | 'createdAt'>>) => {
      let updated: Task | null = null;
      let rolledOverNextDue: string | null = null;
      let completionDelta = 0;
      const now = Date.now();

      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;

          const effectiveRecurrence = patch.recurrence ?? t.recurrence ?? 'none';
          const completingNow = patch.status === 'done' && t.status !== 'done';
          const reopeningNow =
            patch.status !== undefined && patch.status !== 'done' && t.status === 'done';

          // Recurring rollover when marked Done from any status picker (e.g., TaskInspector)
          if (completingNow && effectiveRecurrence !== 'none') {
            const baseDue = patch.dueDate !== undefined ? patch.dueDate : t.dueDate;
            const baseReminder = patch.reminderAt !== undefined ? patch.reminderAt : t.reminderAt;
            const baseSubtasks = patch.subtasks !== undefined ? patch.subtasks : t.subtasks;
            const nextDue = nextOccurrenceISO(baseDue, effectiveRecurrence);
            const nextReminder = baseReminder ? advanceReminder(baseReminder, nextDue) : '';
            rolledOverNextDue = nextDue;
            completionDelta = 1;
            updated = {
              ...t,
              ...patch,
              title: patch.title !== undefined ? patch.title.slice(0, 200) : t.title,
              notes: patch.notes !== undefined ? patch.notes.slice(0, 4000) : t.notes,
              status: 'todo',
              recurrence: effectiveRecurrence,
              dueDate: nextDue,
              reminderAt: nextReminder.slice(0, 32),
              subtasks: sanitizeSubtasks(baseSubtasks.map((s) => ({ ...s, completed: false }))),
              tags: patch.tags !== undefined ? sanitizeTags(patch.tags) : t.tags,
              completedAt: now,
              updatedAt: now,
            };
            return updated;
          }

          if (completingNow) completionDelta = 1;
          else if (reopeningNow) completionDelta = -1;

          updated = {
            ...t,
            ...patch,
            title: patch.title !== undefined ? patch.title.slice(0, 200) : t.title,
            notes: patch.notes !== undefined ? patch.notes.slice(0, 4000) : t.notes,
            subtasks: patch.subtasks !== undefined ? sanitizeSubtasks(patch.subtasks) : t.subtasks,
            tags: patch.tags !== undefined ? sanitizeTags(patch.tags) : t.tags,
            reminderAt: patch.reminderAt !== undefined ? patch.reminderAt.slice(0, 32) : t.reminderAt,
            completedAt:
              patch.completedAt !== undefined
                ? patch.completedAt
                : completingNow
                ? now
                : reopeningNow
                ? null
                : t.completedAt,
            updatedAt: now,
          };
          return updated;
        })
      );

      if (completionDelta !== 0) {
        recordCompletion(completionDelta);
      }
      if (rolledOverNextDue) {
        showNotice(`Completed — next due ${formatDueDate(rolledOverNextDue).label}`);
      }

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
    [runCloudWrite, recordCompletion, showNotice]
  );

  const toggleTaskComplete = useCallback(
    (taskId: string) => {
      const target = tasksRef.current.find((t) => t.id === taskId);
      if (!target) return;

      const isRecurringCompletion =
        target.status !== 'done' && Boolean(target.recurrence && target.recurrence !== 'none');
      const nextStatus: TaskStatus = target.status === 'done' ? 'todo' : 'done';
      updateTask(taskId, {
        status: nextStatus,
        completedAt: nextStatus === 'done' ? Date.now() : null,
      });

      if (isRecurringCompletion || nextStatus === 'done') {
        playSound('complete');
        triggerHaptic('complete');
      } else {
        playSound('uncomplete');
        triggerHaptic('tap');
      }
    },
    [updateTask]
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
      let completionDelta = 0;
      const rolledOverNotices: string[] = [];
      const now = Date.now();
      setTasks((prev) => {
        const next = prev.map((t) => {
          const u = map.get(t.id);
          if (!u) return t;
          const isCompleting = Boolean(u.status === 'done' && t.status !== 'done');
          const isReopening = Boolean(u.status && u.status !== 'done' && t.status === 'done');

          // Dragging a recurring task into Done logs completion & advances schedule
          if (isCompleting && t.recurrence && t.recurrence !== 'none') {
            const nextDue = nextOccurrenceISO(t.dueDate, t.recurrence);
            const nextReminder = t.reminderAt ? advanceReminder(t.reminderAt, nextDue) : '';
            completionDelta += 1;
            rolledOverNotices.push(formatDueDate(nextDue).label);
            const updated: Task = {
              ...t,
              order: u.order,
              status: 'todo',
              dueDate: nextDue,
              reminderAt: nextReminder,
              subtasks: t.subtasks.map((s) => ({ ...s, completed: false })),
              categoryId: u.categoryId ?? t.categoryId,
              completedAt: now,
              updatedAt: now,
            };
            changed.push(updated);
            return updated;
          }

          const nextStatus = u.status ?? t.status;
          const nextCategoryId = u.categoryId ?? t.categoryId;
          // Skip untouched tasks so reordering 1 card doesn't burn batch writes for the whole column
          if (t.order === u.order && t.status === nextStatus && t.categoryId === nextCategoryId) {
            return t;
          }
          let nextCompletedAt = t.completedAt;
          if (isCompleting) {
            nextCompletedAt = now;
            completionDelta += 1;
          } else if (isReopening) {
            nextCompletedAt = null;
            completionDelta -= 1;
          }
          const updated: Task = {
            ...t,
            order: u.order,
            status: nextStatus,
            categoryId: nextCategoryId,
            completedAt: nextCompletedAt,
            updatedAt: now,
          };
          changed.push(updated);
          return updated;
        });
        return changed.length > 0
          ? next.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt)
          : prev;
      });

      if (completionDelta !== 0) {
        recordCompletion(completionDelta);
      }
      if (rolledOverNotices.length > 0) {
        showNotice(
          rolledOverNotices.length === 1
            ? `Completed — next due ${rolledOverNotices[0]}`
            : `Completed ${rolledOverNotices.length} recurring tasks — next dates scheduled`
        );
      }

      const sid = syncRef.current.spaceId;
      if (sid && changed.length > 0) {
        void runCloudWrite(OperationType.UPDATE, `syncSpaces/${sid}/tasks`, async () => {
          const batch = writeBatch(db);
          changed.slice(0, 100).forEach((t) => {
            batch.update(doc(db, 'syncSpaces', sid, 'tasks', t.id), {
              order: Math.max(-1000000, Math.min(1000000, t.order)),
              status: t.status,
              categoryId: t.categoryId,
              dueDate: t.dueDate.slice(0, 32),
              reminderAt: (t.reminderAt || '').slice(0, 32),
              subtasks: sanitizeSubtasks(t.subtasks),
              completedAt: typeof t.completedAt === 'number' ? t.completedAt : null,
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
        });
      }
    },
    [runCloudWrite, recordCompletion, showNotice]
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
  const exportJSON = useCallback((extra?: ExportBackupExtra) => {
    const payload = {
      app: 'ACE',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      version: CURRENT_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      categories: categoriesRef.current,
      tasks: tasksRef.current,
      completionLog: completionLogRef.current,
      ...(extra?.dailyPlan ? { dailyPlan: extra.dailyPlan } : {}),
      ...(extra?.savedFilters ? { savedFilters: extra.savedFilters } : {}),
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
    async (file: File, mode: 'merge' | 'replace' = 'merge'): Promise<ImportBackupResult> => {
      try {
        const text = await file.text();
        const parsed = parseAndValidateBackup(text);
        if (!parsed.ok || !parsed.tasks) {
          triggerHaptic('error');
          return { ok: false, count: 0, mode, error: parsed.error || 'Invalid ACE backup file.' };
        }

        let nextCats: Category[];
        let nextTasks: Task[];
        let addedCount = 0;
        let updatedCount = 0;

        if (mode === 'merge') {
          const catMerge = parsed.categories
            ? mergeCategories(categoriesRef.current, parsed.categories)
            : { items: categoriesRef.current, added: 0, updated: 0, unchanged: 0 };
          nextCats = catMerge.items;
          const validCatIds = new Set(nextCats.map((c) => c.id));
          const fallbackCatId = nextCats[0]?.id || 'cat_inbox';
          const taskMerge = mergeTasks(tasksRef.current, parsed.tasks, validCatIds, fallbackCatId);
          nextTasks = taskMerge.items;
          addedCount = taskMerge.added;
          updatedCount = taskMerge.updated;
        } else {
          nextCats =
            parsed.categories && parsed.categories.length > 0
              ? parsed.categories
              : categoriesRef.current;
          const validCatIds = new Set(nextCats.map((c) => c.id));
          const fallbackCatId = nextCats[0]?.id || 'cat_inbox';
          nextTasks = parsed.tasks.map((t, i) => ({
            ...t,
            categoryId: validCatIds.has(t.categoryId) ? t.categoryId : fallbackCatId,
            order: Number.isFinite(t.order) ? t.order : i,
          }));
          addedCount = nextTasks.length;
        }

        skipTasksWriteRef.current = false;
        skipCategoriesWriteRef.current = false;
        setCategories(nextCats);
        setTasks(nextTasks);

        if (parsed.completionLog) {
          skipLogWriteRef.current = false;
          setCompletionLog((prev) => {
            if (mode === 'replace') return parsed.completionLog!;
            const merged = { ...prev };
            for (const [k, v] of Object.entries(parsed.completionLog!)) {
              merged[k] = Math.max(merged[k] || 0, v);
            }
            return merged;
          });
        }

        const sid = syncRef.current.spaceId;
        if (sid) {
          await runCloudWrite(OperationType.WRITE, `syncSpaces/${sid}`, async () => {
            const batch = writeBatch(db);
            nextCats.slice(0, 40).forEach((c) => {
              batch.set(
                doc(db, 'syncSpaces', sid, 'categories', c.id),
                sanitizeCategoryPayload(c, true)
              );
            });
            nextTasks.slice(0, 100).forEach((t) => {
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
        return {
          ok: true,
          count: mode === 'merge' ? addedCount + updatedCount : nextTasks.length,
          added: addedCount,
          updated: updatedCount,
          mode,
        };
      } catch {
        triggerHaptic('error');
        return { ok: false, count: 0, mode, error: 'Could not read JSON file.' };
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
    storageStatus,
    persistentStatus,
    corruptBackupKeys,
    storageWarningDismissed,
    dismissStorageWarning,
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
