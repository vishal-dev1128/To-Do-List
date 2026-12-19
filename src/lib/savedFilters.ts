import type { SavedFilter, Task } from '../types';
import { dateToISO } from './quickParse';

const STORAGE_KEY = 'ace_saved_filters_v1';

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

export function loadSavedFilters(): SavedFilter[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSavedFilters();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return createDefaultSavedFilters();
    return parsed.filter(
      (f): f is SavedFilter =>
        typeof f === 'object' && f !== null && typeof f.id === 'string' && typeof f.name === 'string'
    );
  } catch {
    return createDefaultSavedFilters();
  }
}

export function persistSavedFilters(filters: SavedFilter[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // ignore storage errors
  }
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
