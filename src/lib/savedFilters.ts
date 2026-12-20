import type { SavedFilter, Task } from '../types';
import { dateToISO } from './quickParse';
import {
  CORRUPT_BACKUP_KEYS,
  CURRENT_SCHEMA_VERSION,
  STORAGE_KEYS,
  readVersioned,
  writeVersioned,
} from './storageService';

export function createDefaultSavedFilters(): SavedFilter[] {
  return [
    {
      id: 'sf_high_focus',
      name: 'High Focus',
      priority: 'high',
      categoryId: 'all',
      tag: 'all',
      dueWindow: 'all',
      recurringOnly: false,
      includeCompleted: false,
      query: '',
    },
    {
      id: 'sf_recurring',
      name: 'Routines',
      priority: 'all',
      categoryId: 'all',
      tag: 'all',
      dueWindow: 'all',
      recurringOnly: true,
      includeCompleted: false,
      query: '',
    },
  ];
}

export function validateSavedFiltersArray(data: unknown): SavedFilter[] | null {
  if (!Array.isArray(data)) return null;
  return data.filter(
    (f): f is SavedFilter =>
      typeof f === 'object' && f !== null && typeof f.id === 'string' && typeof f.name === 'string'
  );
}

export function loadSavedFiltersWithMeta() {
  return readVersioned<SavedFilter[]>({
    key: STORAGE_KEYS.savedFilters,
    corruptBackupKey: CORRUPT_BACKUP_KEYS.savedFilters,
    fallback: createDefaultSavedFilters,
    validate: validateSavedFiltersArray,
  });
}

export function loadSavedFilters(): SavedFilter[] {
  return loadSavedFiltersWithMeta().value;
}

export function persistSavedFilters(filters: SavedFilter[]): void {
  writeVersioned(STORAGE_KEYS.savedFilters, filters, CURRENT_SCHEMA_VERSION);
}

function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return dateToISO(dt);
}

export function matchesSavedFilter(task: Task, filter: SavedFilter, today: string): boolean {
  if (!filter.includeCompleted && task.status === 'done') return false;
  if (filter.priority !== 'all' && task.priority !== filter.priority) return false;
  if (filter.categoryId !== 'all' && task.categoryId !== filter.categoryId) return false;
  if (filter.tag !== 'all' && !task.tags.includes(filter.tag)) return false;
  if (filter.recurringOnly && task.recurrence === 'none') return false;

  if (filter.dueWindow === 'overdue') {
    if (!task.dueDate || task.dueDate >= today) return false;
  } else if (filter.dueWindow === 'today') {
    if (task.dueDate !== today) return false;
  } else if (filter.dueWindow === 'week') {
    const end = addDaysISO(today, 7);
    if (!task.dueDate || task.dueDate < today || task.dueDate > end) return false;
  } else if (filter.dueWindow === 'unscheduled') {
    if (task.dueDate) return false;
  }

  const q = filter.query.trim().toLowerCase();
  if (q) {
    const hit =
      task.title.toLowerCase().includes(q) ||
      task.notes.toLowerCase().includes(q) ||
      task.tags.some((t) => t.toLowerCase().includes(q));
    if (!hit) return false;
  }

  return true;
}
