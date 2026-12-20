import type {
  Category,
  DailyPlanEntry,
  Priority,
  RecurrenceRule,
  SavedFilter,
  Subtask,
  Task,
  TaskStatus,
  TimeBlock,
} from '../types';
import { generateId, sanitizeTags } from './quickParse';

export const CURRENT_SCHEMA_VERSION = 2;

export const STORAGE_KEYS = {
  tasks: 'ace_tasks_v2',
  categories: 'ace_categories_v2',
  prefs: 'ace_prefs_v2',
  spaceId: 'ace_space_id_v2',
  spaceTitle: 'ace_space_title_v2',
  completionLog: 'ace_completion_log_v1',
  dailyPlan: 'ace_daily_plan_v1',
  savedFilters: 'ace_saved_filters_v1',
  pomodoroSettings: 'ace_pomodoro_v1',
  pomodoroPresets: 'ace_pomodoro_presets_v1',
  pomodoroLog: 'ace_pomodoro_log_v1',
} as const;

export const LEGACY_STORAGE_KEYS = {
  tasks: ['vela_tasks_v1'] as const,
  categories: ['vela_categories_v1'] as const,
  spaceId: ['vela_space_id_v1'] as const,
} as const;

export const CORRUPT_BACKUP_KEYS = {
  tasks: 'ace_tasks_corrupt_backup',
  categories: 'ace_categories_corrupt_backup',
  prefs: 'ace_prefs_corrupt_backup',
  spaceId: 'ace_space_id_corrupt_backup',
  spaceTitle: 'ace_space_title_corrupt_backup',
  completionLog: 'ace_completion_log_corrupt_backup',
  dailyPlan: 'ace_daily_plan_corrupt_backup',
  savedFilters: 'ace_saved_filters_corrupt_backup',
  pomodoroSettings: 'ace_pomodoro_corrupt_backup',
  pomodoroPresets: 'ace_pomodoro_presets_corrupt_backup',
  pomodoroLog: 'ace_pomodoro_log_corrupt_backup',
} as const;

export type StorageAvailabilityStatus = 'available' | 'blocked' | 'quota_exceeded';

export type PersistentStorageStatus = 'persisted' | 'not_persisted' | 'unsupported';

export interface StorageEnvelope<T> {
  schemaVersion: number;
  updatedAt: number;
  data: T;
}

export interface CorruptBackupRecord {
  backedUpAt: string;
  originalKey: string;
  reason: string;
  raw: string;
}

export interface StorageWriteResult {
  ok: boolean;
  error?: 'blocked' | 'quota_exceeded' | 'unknown';
}

export interface StorageReadResult<T> {
  ok: boolean;
  value: T;
  source: 'canonical' | 'legacy' | 'fallback' | 'corrupt_recovery';
  hasStoredKey: boolean;
  migratedFromLegacy: boolean;
  migratedFromVersion: number | null;
  recoveredFromCorruption: boolean;
  corruptBackupKey?: string;
  storageStatus: StorageAvailabilityStatus;
}

/**
 * Adapter interface allowing alternative persistence backends (e.g., Firebase/Supabase)
 * to be plugged in behind storageService without rewriting UI components.
 */
export interface StorageAdapter {
  readonly name: string;
  getRaw(key: string): string | null;
  setRaw(key: string, value: string): void;
  removeRaw(key: string): void;
}

function classifyStorageError(err: unknown): 'quota_exceeded' | 'blocked' | 'unknown' {
  if (!err || typeof err !== 'object') return 'unknown';
  const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
  const code = 'code' in err && typeof err.code === 'number' ? err.code : 0;
  if (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014
  ) {
    return 'quota_exceeded';
  }
  if (name === 'SecurityError' || name === 'InvalidAccessError') {
    return 'blocked';
  }
  return 'unknown';
}

function createLocalStorageAdapter(): StorageAdapter {
  return {
    name: 'localStorage',
    getRaw(key: string): string | null {
      if (typeof window === 'undefined') return null;
      return window.localStorage.getItem(key);
    },
    setRaw(key: string, value: string): void {
      if (typeof window === 'undefined') {
        throw new Error('localStorage unavailable');
      }
      window.localStorage.setItem(key, value);
    },
    removeRaw(key: string): void {
      if (typeof window === 'undefined') return;
      window.localStorage.removeItem(key);
    },
  };
}

let activeAdapter: StorageAdapter = createLocalStorageAdapter();
let currentStatus: StorageAvailabilityStatus = 'available';
let isResettingStorage = false;
const statusListeners = new Set<(status: StorageAvailabilityStatus) => void>();

export function setStorageAdapter(adapter: StorageAdapter): void {
  activeAdapter = adapter;
}

export function getStorageStatus(): StorageAvailabilityStatus {
  return currentStatus;
}

export function subscribeStorageStatus(
  listener: (status: StorageAvailabilityStatus) => void
): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

function updateStatus(next: StorageAvailabilityStatus): void {
  if (currentStatus === next) return;
  currentStatus = next;
  statusListeners.forEach((fn) => {
    try {
      fn(next);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function probeStorageAvailability(): StorageAvailabilityStatus {
  if (typeof window === 'undefined') {
    updateStatus('blocked');
    return 'blocked';
  }
  const probeKey = '__ace_storage_probe__';
  try {
    activeAdapter.setRaw(probeKey, '1');
    const echoed = activeAdapter.getRaw(probeKey);
    activeAdapter.removeRaw(probeKey);
    const status: StorageAvailabilityStatus = echoed === '1' ? 'available' : 'blocked';
    updateStatus(status);
    return status;
  } catch (err) {
    const kind = classifyStorageError(err);
    const status: StorageAvailabilityStatus =
      kind === 'quota_exceeded' ? 'quota_exceeded' : 'blocked';
    updateStatus(status);
    return status;
  }
}

export function isEnvelope(value: unknown): value is StorageEnvelope<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'schemaVersion' in value &&
    typeof (value as { schemaVersion?: unknown }).schemaVersion === 'number' &&
    'data' in value
  );
}

/**
 * Safely preserves corrupted raw JSON under a dedicated backup key before recovery.
 * Never wipes existing backups silently.
 */
export function backupCorruptRaw(
  backupKey: string,
  originalKey: string,
  raw: string,
  reason: string
): boolean {
  try {
    const existingRaw = activeAdapter.getRaw(backupKey);
    if (existingRaw) {
      try {
        const existing = JSON.parse(existingRaw) as Partial<CorruptBackupRecord>;
        if (existing && existing.raw === raw) {
          return true;
        }
      } catch {
        // existing backup wasn't JSON, preserve under timestamped key below
      }
      const archiveKey = `${backupKey}_${Date.now()}`;
      try {
        const archiveRecord: CorruptBackupRecord = {
          backedUpAt: new Date().toISOString(),
          originalKey,
          reason,
          raw,
        };
        activeAdapter.setRaw(archiveKey, JSON.stringify(archiveRecord));
        return true;
      } catch {
        // fall through to overwriting backup key if quota is tight
      }
    }
    const record: CorruptBackupRecord = {
      backedUpAt: new Date().toISOString(),
      originalKey,
      reason,
      raw,
    };
    activeAdapter.setRaw(backupKey, JSON.stringify(record));
    return true;
  } catch (err) {
    const kind = classifyStorageError(err);
    updateStatus(kind === 'quota_exceeded' ? 'quota_exceeded' : 'blocked');
    return false;
  }
}

export interface ReadVersionedOptions<T> {
  key: string;
  legacyKeys?: readonly string[];
  corruptBackupKey?: string;
  targetVersion?: number;
  fallback: () => T;
  migrate?: (rawData: unknown, fromVersion: number) => unknown;
  validate: (data: unknown) => T | null;
}

export function readVersioned<T>(options: ReadVersionedOptions<T>): StorageReadResult<T> {
  const {
    key,
    legacyKeys = [],
    corruptBackupKey = `${key}_corrupt_backup`,
    targetVersion = CURRENT_SCHEMA_VERSION,
    fallback,
    migrate,
    validate,
  } = options;

  let raw: string | null = null;
  let foundKey = key;
  let isLegacy = false;

  try {
    raw = activeAdapter.getRaw(key);
    if (raw === null) {
      for (const legacyKey of legacyKeys) {
        const legacyRaw = activeAdapter.getRaw(legacyKey);
        if (legacyRaw !== null) {
          raw = legacyRaw;
          foundKey = legacyKey;
          isLegacy = true;
          break;
        }
      }
    }
  } catch (err) {
    const kind = classifyStorageError(err);
    const storageStatus: StorageAvailabilityStatus =
      kind === 'quota_exceeded' ? 'quota_exceeded' : 'blocked';
    updateStatus(storageStatus);
    return {
      ok: false,
      value: fallback(),
      source: 'fallback',
      hasStoredKey: false,
      migratedFromLegacy: false,
      migratedFromVersion: null,
      recoveredFromCorruption: false,
      storageStatus,
    };
  }

  if (raw === null) {
    return {
      ok: true,
      value: fallback(),
      source: 'fallback',
      hasStoredKey: false,
      migratedFromLegacy: false,
      migratedFromVersion: null,
      recoveredFromCorruption: false,
      storageStatus: currentStatus,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'JSON parse error';
    backupCorruptRaw(corruptBackupKey, foundKey, raw, reason);
    return {
      ok: false,
      value: fallback(),
      source: 'corrupt_recovery',
      hasStoredKey: true,
      migratedFromLegacy: false,
      migratedFromVersion: null,
      recoveredFromCorruption: true,
      corruptBackupKey,
      storageStatus: currentStatus,
    };
  }

  let fromVersion = 1;
  let payload: unknown = parsed;
  if (isEnvelope(parsed)) {
    fromVersion = parsed.schemaVersion;
    payload = parsed.data;
  }

  try {
    const migrated =
      migrate && fromVersion < targetVersion ? migrate(payload, fromVersion) : payload;
    const validated = validate(migrated);
    if (validated === null) {
      backupCorruptRaw(corruptBackupKey, foundKey, raw, 'Schema validation failed');
      return {
        ok: false,
        value: fallback(),
        source: 'corrupt_recovery',
        hasStoredKey: true,
        migratedFromLegacy: false,
        migratedFromVersion: fromVersion,
        recoveredFromCorruption: true,
        corruptBackupKey,
        storageStatus: currentStatus,
      };
    }

    return {
      ok: true,
      value: validated,
      source: isLegacy ? 'legacy' : 'canonical',
      hasStoredKey: true,
      migratedFromLegacy: isLegacy,
      migratedFromVersion: fromVersion < targetVersion ? fromVersion : null,
      recoveredFromCorruption: false,
      storageStatus: currentStatus,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Migration error';
    backupCorruptRaw(corruptBackupKey, foundKey, raw, reason);
    return {
      ok: false,
      value: fallback(),
      source: 'corrupt_recovery',
      hasStoredKey: true,
      migratedFromLegacy: false,
      migratedFromVersion: fromVersion,
      recoveredFromCorruption: true,
      corruptBackupKey,
      storageStatus: currentStatus,
    };
  }
}

export function writeVersioned<T>(
  key: string,
  data: T,
  schemaVersion = CURRENT_SCHEMA_VERSION
): StorageWriteResult {
  if (isResettingStorage) {
    return { ok: true };
  }
  try {
    const envelope: StorageEnvelope<T> = {
      schemaVersion,
      updatedAt: Date.now(),
      data,
    };
    activeAdapter.setRaw(key, JSON.stringify(envelope));
    if (currentStatus !== 'available') {
      updateStatus('available');
    }
    return { ok: true };
  } catch (err) {
    const kind = classifyStorageError(err);
    const status: StorageAvailabilityStatus =
      kind === 'quota_exceeded' ? 'quota_exceeded' : 'blocked';
    updateStatus(status);
    return { ok: false, error: kind };
  }
}

export async function getPersistentStorageStatus(): Promise<PersistentStorageStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
    return 'unsupported';
  }
  try {
    const isPersisted = await navigator.storage.persisted();
    return isPersisted ? 'persisted' : 'not_persisted';
  } catch {
    return 'unsupported';
  }
}

export async function requestPersistentStorage(): Promise<PersistentStorageStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return 'unsupported';
  }
  try {
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return 'persisted';
    }
    if (typeof navigator.storage.persist === 'function') {
      const granted = await navigator.storage.persist();
      return granted ? 'persisted' : 'not_persisted';
    }
    return 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export interface StorageChangePayload {
  key: string;
  raw: string;
  schemaVersion: number;
  updatedAt: number | null;
  data: unknown;
}

/**
 * Subscribes to cross-tab localStorage updates safely.
 * Ignores null/removed keys and malformed JSON so one bad tab never corrupts another.
 */
export function subscribeStorageEvent(
  keys: readonly string[],
  onChange: (event: StorageChangePayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const keySet = new Set(keys);

  const handler = (e: StorageEvent) => {
    if (!e.key || !keySet.has(e.key) || e.newValue === null) return;
    try {
      const parsed: unknown = JSON.parse(e.newValue);
      if (isEnvelope(parsed)) {
        onChange({
          key: e.key,
          raw: e.newValue,
          schemaVersion: parsed.schemaVersion,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : null,
          data: parsed.data,
        });
      } else {
        onChange({
          key: e.key,
          raw: e.newValue,
          schemaVersion: 1,
          updatedAt: null,
          data: parsed,
        });
      }
    } catch {
      // ignore malformed cross-tab events
    }
  };

  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener('storage', handler);
  };
}

export function getActiveCorruptBackupKeys(): string[] {
  const found: string[] = [];
  for (const backupKey of Object.values(CORRUPT_BACKUP_KEYS)) {
    try {
      if (activeAdapter.getRaw(backupKey)) {
        found.push(backupKey);
      }
    } catch {
      // ignore
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Normalization, Validation & Backup Merge Helpers
// ---------------------------------------------------------------------------

export function sanitizeSubtasks(subtasks: unknown): Subtask[] {
  if (!Array.isArray(subtasks)) return [];
  return subtasks
    .slice(0, 50)
    .filter((s): s is Partial<Subtask> => typeof s === 'object' && s !== null)
    .map((s) => ({
      id:
        (typeof s.id === 'string' && s.id
          ? s.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
          : '') || generateId('sub'),
      title: typeof s.title === 'string' ? s.title.trim().slice(0, 200) : '',
      completed: Boolean(s.completed),
    }))
    .filter((s) => s.title.length > 0);
}

export function normalizeTaskRecord(raw: unknown, fallbackCategoryId = 'cat_inbox'): Task | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Partial<Task>;
  const validStatus: TaskStatus =
    r.status === 'todo' || r.status === 'in_progress' || r.status === 'done'
      ? r.status
      : 'todo';
  const validPriority: Priority =
    r.priority === 'urgent' ||
    r.priority === 'high' ||
    r.priority === 'medium' ||
    r.priority === 'low'
      ? r.priority
      : 'medium';
  const validRecurrence: RecurrenceRule =
    r.recurrence && ['none', 'daily', 'weekdays', 'weekly', 'monthly'].includes(r.recurrence)
      ? r.recurrence
      : 'none';
  const now = Date.now();
  return {
    id:
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim().slice(0, 80)
        : generateId('task'),
    title: typeof r.title === 'string' ? r.title.slice(0, 200) : 'Untitled',
    notes: typeof r.notes === 'string' ? r.notes.slice(0, 4000) : '',
    status: validStatus,
    priority: validPriority,
    categoryId:
      typeof r.categoryId === 'string' && r.categoryId.trim()
        ? r.categoryId.trim().slice(0, 64)
        : fallbackCategoryId,
    dueDate: typeof r.dueDate === 'string' ? r.dueDate.slice(0, 32) : '',
    order: typeof r.order === 'number' && Number.isFinite(r.order) ? r.order : 0,
    subtasks: sanitizeSubtasks(r.subtasks),
    recurrence: validRecurrence,
    reminderAt: typeof r.reminderAt === 'string' ? r.reminderAt.slice(0, 32) : '',
    tags: sanitizeTags(r.tags),
    completedAt: typeof r.completedAt === 'number' && Number.isFinite(r.completedAt) ? r.completedAt : null,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : now,
  };
}

export function validateTaskArray(data: unknown): Task[] | null {
  if (!Array.isArray(data)) return null;
  const out: Task[] = [];
  const seenIds = new Set<string>();
  for (const item of data) {
    const normalized = normalizeTaskRecord(item);
    if (!normalized) continue;
    if (seenIds.has(normalized.id)) {
      normalized.id = generateId('task');
    }
    seenIds.add(normalized.id);
    out.push(normalized);
  }
  return out;
}

export function normalizeCategoryRecord(raw: unknown, index = 0): Category | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const c = raw as Partial<Category>;
  const name = typeof c.name === 'string' ? c.name.trim().slice(0, 40) : '';
  if (!name) return null;
  const now = Date.now();
  return {
    id:
      (typeof c.id === 'string' && c.id
        ? c.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
        : '') || generateId('cat'),
    name,
    color:
      typeof c.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.color)
        ? c.color
        : '#38bdf8',
    order: typeof c.order === 'number' && Number.isFinite(c.order) ? c.order : index,
    createdAt: typeof c.createdAt === 'number' && Number.isFinite(c.createdAt) ? c.createdAt : now,
    updatedAt: typeof c.updatedAt === 'number' && Number.isFinite(c.updatedAt) ? c.updatedAt : now,
  };
}

export function validateCategoryArray(data: unknown): Category[] | null {
  if (!Array.isArray(data)) return null;
  const out: Category[] = [];
  const seenIds = new Set<string>();
  data.forEach((item, idx) => {
    const norm = normalizeCategoryRecord(item, idx);
    if (!norm) return;
    if (seenIds.has(norm.id)) {
      norm.id = generateId('cat');
    }
    seenIds.add(norm.id);
    out.push(norm);
  });
  return out.length > 0 ? out : null;
}

export function validateCompletionLog(data: unknown): Record<string, number> | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      out[k.slice(0, 16)] = Math.round(v);
    }
  }
  return out;
}

export interface AceBackupPayload {
  app: 'ACE';
  schemaVersion: number;
  exportedAt: string;
  categories: Category[];
  tasks: Task[];
  completionLog?: Record<string, number>;
  dailyPlan?: {
    plansByDate: Record<string, DailyPlanEntry>;
    timeBlocks: TimeBlock[];
  };
  savedFilters?: SavedFilter[];
}

export interface ParsedBackupResult {
  ok: boolean;
  error?: string;
  schemaVersion?: number;
  categories?: Category[];
  tasks?: Task[];
  completionLog?: Record<string, number>;
}

export function parseAndValidateBackup(text: string): ParsedBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Could not parse JSON file.' };
  }

  // Support raw array of tasks or ACE v1/v2 backup objects
  let rawTasks: unknown;
  let rawCategories: unknown;
  let rawCompletionLog: unknown;
  let schemaVersion = 1;

  if (Array.isArray(parsed)) {
    rawTasks = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.tasks)) {
      return { ok: false, error: 'Invalid ACE backup file — missing tasks list.' };
    }
    rawTasks = obj.tasks;
    rawCategories = obj.categories;
    rawCompletionLog = obj.completionLog;
    if (typeof obj.schemaVersion === 'number') {
      schemaVersion = obj.schemaVersion;
    } else if (typeof obj.version === 'number') {
      schemaVersion = obj.version;
    }
  } else {
    return { ok: false, error: 'Invalid ACE backup file.' };
  }

  const categories = validateCategoryArray(rawCategories) ?? undefined;
  const fallbackCatId = categories?.[0]?.id || 'cat_inbox';
  const rawTaskArr = rawTasks as unknown[];
  const tasks: Task[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < Math.min(rawTaskArr.length, 500); i++) {
    const normalized = normalizeTaskRecord(rawTaskArr[i], fallbackCatId);
    if (!normalized) continue;
    if (seenIds.has(normalized.id)) {
      normalized.id = generateId('task');
    }
    seenIds.add(normalized.id);
    if (!Number.isFinite(normalized.order)) {
      normalized.order = i;
    }
    tasks.push(normalized);
  }

  if (rawTaskArr.length > 0 && tasks.length === 0) {
    return { ok: false, error: 'No valid tasks found in backup file.' };
  }

  const completionLog = validateCompletionLog(rawCompletionLog) ?? undefined;

  return {
    ok: true,
    schemaVersion,
    categories,
    tasks,
    completionLog,
  };
}

export interface MergeResult<T> {
  items: T[];
  added: number;
  updated: number;
  unchanged: number;
}

export function mergeCategories(existing: Category[], incoming: Category[]): MergeResult<Category> {
  const byId = new Map<string, Category>();
  const byName = new Map<string, Category>();
  const items = existing.map((c) => {
    byId.set(c.id, c);
    byName.set(c.name.trim().toLowerCase(), c);
    return c;
  });

  let added = 0;
  let updated = 0;
  let unchanged = 0;

  for (const inc of incoming.slice(0, 40)) {
    const existingById = byId.get(inc.id);
    if (existingById) {
      if (inc.updatedAt > existingById.updatedAt) {
        const idx = items.findIndex((c) => c.id === inc.id);
        if (idx !== -1) items[idx] = { ...inc, order: existingById.order };
        updated += 1;
      } else {
        unchanged += 1;
      }
      continue;
    }
    const existingByName = byName.get(inc.name.trim().toLowerCase());
    if (existingByName) {
      unchanged += 1;
      continue;
    }
    const nextCat: Category = { ...inc, order: items.length };
    items.push(nextCat);
    byId.set(nextCat.id, nextCat);
    byName.set(nextCat.name.trim().toLowerCase(), nextCat);
    added += 1;
  }

  return { items, added, updated, unchanged };
}

export function mergeTasks(
  existing: Task[],
  incoming: Task[],
  validCategoryIds: Set<string>,
  fallbackCategoryId: string
): MergeResult<Task> {
  const byId = new Map<string, number>();
  const bySignature = new Map<string, number>();
  const items = existing.map((t, idx) => {
    byId.set(t.id, idx);
    bySignature.set(`${t.title.trim().toLowerCase()}::${t.createdAt}`, idx);
    return t;
  });

  let added = 0;
  let updated = 0;
  let unchanged = 0;

  for (const inc of incoming.slice(0, 500)) {
    const safeCat = validCategoryIds.has(inc.categoryId) ? inc.categoryId : fallbackCategoryId;
    const normalized: Task = { ...inc, categoryId: safeCat };
    const sig = `${normalized.title.trim().toLowerCase()}::${normalized.createdAt}`;
    const existingIdx = byId.get(normalized.id) ?? bySignature.get(sig);

    if (existingIdx !== undefined) {
      const current = items[existingIdx];
      if (normalized.updatedAt > current.updatedAt) {
        items[existingIdx] = {
          ...normalized,
          id: current.id, // keep existing ID so pinned Top 3 & time blocks stay linked
        };
        updated += 1;
      } else {
        unchanged += 1;
      }
    } else {
      const idx = items.length;
      items.push(normalized);
      byId.set(normalized.id, idx);
      bySignature.set(sig, idx);
      added += 1;
    }
  }

  items.sort((a, b) => a.order - b.order || b.createdAt - a.createdAt);
  return { items, added, updated, unchanged };
}

/**
 * Completely wipes all ACE localStorage records (canonical, legacy, corrupt backups,
 * archived backups, and search history) and blocks further writes until page reload.
 */
export function clearAllAppStorage(options?: { lockWrites?: boolean }): void {
  const keysToRemove = new Set<string>([
    ...Object.values(STORAGE_KEYS),
    ...Object.values(LEGACY_STORAGE_KEYS).flat(),
    ...Object.values(CORRUPT_BACKUP_KEYS),
    'ace_settings_search_history_v1',
    'ace_custom_templates_v1',
  ]);

  if (typeof window !== 'undefined' && activeAdapter.name === 'localStorage') {
    try {
      const backupPrefixes = Object.values(CORRUPT_BACKUP_KEYS);
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k) continue;
        if (backupPrefixes.some((prefix) => k === prefix || k.startsWith(`${prefix}_`))) {
          keysToRemove.add(k);
        }
      }
    } catch {
      // ignore enumeration errors in restricted contexts
    }
  }

  keysToRemove.forEach((key) => {
    try {
      activeAdapter.removeRaw(key);
    } catch {
      // ignore individual removal errors
    }
  });

  // Explicitly persist clean empty state so reload never falls back to sample/default items
  const now = Date.now();
  const emptyRecords: Array<[string, unknown]> = [
    [STORAGE_KEYS.tasks, []],
    [
      STORAGE_KEYS.categories,
      [{ id: 'cat_inbox', name: 'Inbox', color: '#f4f4f5', order: 0, createdAt: now, updatedAt: now }],
    ],
    [STORAGE_KEYS.completionLog, {}],
    [STORAGE_KEYS.savedFilters, []],
    [STORAGE_KEYS.dailyPlan, { plansByDate: {}, timeBlocks: [] }],
    [STORAGE_KEYS.pomodoroLog, {}],
    [STORAGE_KEYS.pomodoroPresets, []],
    [STORAGE_KEYS.spaceId, null],
    [STORAGE_KEYS.spaceTitle, 'My ACE Space'],
  ];

  for (const [key, data] of emptyRecords) {
    try {
      const envelope: StorageEnvelope<unknown> = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        updatedAt: now,
        data,
      };
      activeAdapter.setRaw(key, JSON.stringify(envelope));
    } catch {
      // ignore write errors in restricted/private contexts
    }
  }

  if (options?.lockWrites !== false) {
    isResettingStorage = true;
  }
}
