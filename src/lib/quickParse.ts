import type { Category, Priority, RecurrenceRule } from '../types';

export function todayISO(): string {
  const d = new Date();
  return dateToISO(d);
}

export function tomorrowISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return dateToISO(d);
}

export function dateToISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function toLocalDateTimeInput(d: Date): string {
  const datePart = dateToISO(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart}T${hh}:${mm}`;
}

export function nextOccurrenceISO(fromISO: string, rule: RecurrenceRule): string {
  if (rule === 'none') return fromISO;
  const base = (() => {
    const today = todayISO();
    const ref = fromISO && fromISO >= today ? fromISO : today;
    const [y, m, d] = ref.split('-').map(Number);
    if (!y || !m || !d) return new Date();
    return new Date(y, m - 1, d);
  })();

  if (rule === 'daily') {
    base.setDate(base.getDate() + 1);
  } else if (rule === 'weekdays') {
    base.setDate(base.getDate() + 1);
    const day = base.getDay();
    if (day === 6) base.setDate(base.getDate() + 2);
    else if (day === 0) base.setDate(base.getDate() + 1);
  } else if (rule === 'weekly') {
    base.setDate(base.getDate() + 7);
  } else if (rule === 'monthly') {
    const targetDay = base.getDate();
    base.setMonth(base.getMonth() + 1);
    if (base.getDate() < targetDay) {
      base.setDate(0);
    }
  }
  return dateToISO(base);
}

export function advanceReminder(reminderAt: string, nextDueISO: string): string {
  if (!reminderAt || !nextDueISO) return '';
  const timePart = reminderAt.includes('T') ? reminderAt.split('T')[1].slice(0, 5) : '09:00';
  return `${nextDueISO}T${timePart}`;
}

export function formatReminder(reminderAt: string): { label: string; isDue: boolean } {
  if (!reminderAt) return { label: '', isDue: false };
  const parsed = new Date(reminderAt);
  if (Number.isNaN(parsed.getTime())) return { label: reminderAt, isDue: false };
  const now = Date.now();
  const isToday = dateToISO(parsed) === todayISO();
  const isTomorrow = dateToISO(parsed) === tomorrowISO();
  const timeStr = parsed.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayStr = isToday
    ? 'Today'
    : isTomorrow
      ? 'Tomorrow'
      : parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return {
    label: `${dayStr}, ${timeStr}`,
    isDue: parsed.getTime() <= now,
  };
}

export function formatDueDate(iso: string): { label: string; isOverdue: boolean; isToday: boolean } {
  if (!iso) return { label: '', isOverdue: false, isToday: false };
  const today = todayISO();
  const tomorrow = tomorrowISO();
  if (iso === today) return { label: 'Today', isOverdue: false, isToday: true };
  if (iso === tomorrow) return { label: 'Tomorrow', isOverdue: false, isToday: false };

  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return { label: iso, isOverdue: false, isToday: false };
  const dateObj = new Date(y, m - 1, d);
  const label = dateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return { label, isOverdue: iso < today, isToday: false };
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
}

export function sanitizeTags(tags: string[] | undefined): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = normalizeTag(String(raw ?? ''));
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
    if (out.length >= 8) break;
  }
  return out;
}

export const RECURRENCE_LABELS: Record<RecurrenceRule, string> = {
  none: 'Never',
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

export function generateId(prefix = ''): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return prefix ? `${prefix}_${out}` : out;
}

export function generateSpaceId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let out = 'vela_';
  for (let i = 0; i < bytes.length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function isValidSpaceId(value: string): boolean {
  return /^vela_[a-zA-Z0-9_-]{24,48}$/.test(value.trim());
}

export interface ParsedTaskInput {
  title: string;
  priority: Priority | null;
  categoryId: string | null;
  dueDate: string | null;
  recurrence: RecurrenceRule | null;
  tags: string[];
}

/**
 * Supports quick power-user syntax:
 *   "Ship release !urgent #engineering @today ~weekly +mobile +launch"
 */
export function parseQuickTask(raw: string, categories: Category[]): ParsedTaskInput {
  let text = raw.trim();
  let priority: Priority | null = null;
  let categoryId: string | null = null;
  let dueDate: string | null = null;
  let recurrence: RecurrenceRule | null = null;
  const tags: string[] = [];

  const priorityMatch = text.match(/(?:^|\s)!(urgent|high|medium|med|low)\b/i);
  if (priorityMatch) {
    const token = priorityMatch[1].toLowerCase();
    priority = token === 'med' ? 'medium' : (token as Priority);
    text = text.replace(priorityMatch[0], ' ');
  }

  const dueMatch = text.match(/(?:^|\s)@(today|tomorrow|\d{4}-\d{2}-\d{2})\b/i);
  if (dueMatch) {
    const token = dueMatch[1].toLowerCase();
    if (token === 'today') dueDate = todayISO();
    else if (token === 'tomorrow') dueDate = tomorrowISO();
    else dueDate = token;
    text = text.replace(dueMatch[0], ' ');
  }

  const recurMatch = text.match(/(?:^|\s)~(daily|weekdays|weekly|monthly)\b/i);
  if (recurMatch) {
    recurrence = recurMatch[1].toLowerCase() as RecurrenceRule;
    text = text.replace(recurMatch[0], ' ');
  }

  const plusTags = Array.from(text.matchAll(/(?:^|\s)\+([a-zA-Z0-9_-]+)\b/g));
  for (const m of plusTags) {
    const clean = normalizeTag(m[1]);
    if (clean) tags.push(clean);
    text = text.replace(m[0], ' ');
  }

  const hashMatches = Array.from(text.matchAll(/(?:^|\s)#([a-zA-Z0-9_-]+)\b/g));
  for (const m of hashMatches) {
    const token = m[1].toLowerCase();
    const found: Category | undefined = !categoryId
      ? categories.find(
          (c) =>
            c.name.toLowerCase().replace(/\s+/g, '') === token ||
            c.name.toLowerCase().startsWith(token) ||
            c.id.toLowerCase() === token
        )
      : undefined;
    if (found) {
      categoryId = found.id;
      text = text.replace(m[0], ' ');
    } else {
      const clean = normalizeTag(token);
      if (clean) tags.push(clean);
      text = text.replace(m[0], ' ');
    }
  }

  return {
    title: text.replace(/\s+/g, ' ').trim().slice(0, 200),
    priority,
    categoryId,
    dueDate,
    recurrence,
    tags: sanitizeTags(tags),
  };
}
