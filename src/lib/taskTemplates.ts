import type { Priority, RecurrenceRule } from '../types';
import { generateId } from './quickParse';

export type TemplateGroup = 'all' | 'work' | 'life' | 'errands' | 'custom';

export interface TaskTemplate {
  id: string;
  name: string;
  description: string;
  group: Exclude<TemplateGroup, 'all'>;
  priority: Priority;
  recurrence: RecurrenceRule;
  suggestedListName: string;
  suggestedListColor: string;
  duePreset: '' | 'today' | 'tomorrow';
  tags: string[];
  subtasks: string[];
  isCustom?: boolean;
}

export const CUSTOM_TEMPLATES_STORAGE_KEY = 'ace_custom_templates_v1';

export const BUILT_IN_TEMPLATES: TaskTemplate[] = [
  {
    id: 'tpl_weekly_review',
    name: 'Weekly Review',
    description: 'Clear open loops, reflect on wins, and set next week’s priorities.',
    group: 'work',
    priority: 'high',
    recurrence: 'weekly',
    suggestedListName: 'Work',
    suggestedListColor: '#a855f7',
    duePreset: 'today',
    tags: ['review', 'planning'],
    subtasks: [
      'Clear inbox and unscheduled notes',
      'Review completed tasks and key wins',
      'Reschedule or drop stale overdue tasks',
      'Check upcoming calendar deadlines',
      'Pick top 3 priorities for next week',
    ],
  },
  {
    id: 'tpl_grocery_run',
    name: 'Grocery Run',
    description: 'Fast aisle-by-aisle checklist for weekly essentials.',
    group: 'errands',
    priority: 'medium',
    recurrence: 'weekly',
    suggestedListName: 'Grocery',
    suggestedListColor: '#22c55e',
    duePreset: 'today',
    tags: ['shopping', 'grocery'],
    subtasks: [
      'Check fridge, pantry, and low staples',
      'Fresh produce (fruits & vegetables)',
      'Dairy, eggs, and protein',
      'Grains, bread, and cooking basics',
      'Household supplies (soap, bags, paper)',
      'Snacks and beverages',
    ],
  },
  {
    id: 'tpl_monthly_bills',
    name: 'Monthly Bills & Budget',
    description: 'Stay ahead of recurring payments, subscriptions, and savings.',
    group: 'life',
    priority: 'high',
    recurrence: 'monthly',
    suggestedListName: 'Bills',
    suggestedListColor: '#ef4444',
    duePreset: 'today',
    tags: ['finance', 'bills'],
    subtasks: [
      'Pay rent, mortgage, or utilities',
      'Review credit card statement',
      'Check active subscriptions to cancel',
      'Transfer monthly savings allocation',
      'Log key expenses for the month',
    ],
  },
  {
    id: 'tpl_morning_launch',
    name: 'Morning Launch Routine',
    description: 'Start workdays calm, focused, and anchored on your top priority.',
    group: 'life',
    priority: 'medium',
    recurrence: 'weekdays',
    suggestedListName: 'Personal',
    suggestedListColor: '#3b82f6',
    duePreset: 'today',
    tags: ['routine', 'focus'],
    subtasks: [
      'Hydrate and take 5 quiet minutes away from screens',
      'Scan today’s schedule and overdue items',
      'Pin Top 3 priorities for the day',
      'Block first deep-work focus session',
    ],
  },
  {
    id: 'tpl_trip_packing',
    name: 'Trip Packing Checklist',
    description: 'Never leave chargers, documents, or essentials behind.',
    group: 'errands',
    priority: 'medium',
    recurrence: 'none',
    suggestedListName: 'Errands',
    suggestedListColor: '#f59e0b',
    duePreset: 'tomorrow',
    tags: ['travel', 'packing'],
    subtasks: [
      'ID, passport, tickets, and cards',
      'Phone, charger, power bank, and headphones',
      'Outfits, sleepwear, and extra socks',
      'Toiletries and daily medications',
      'Check weather and lock up before leaving',
    ],
  },
  {
    id: 'tpl_deep_work_sprint',
    name: 'Deep Work Sprint',
    description: 'Structured checklist to execute one high-impact deliverable.',
    group: 'work',
    priority: 'high',
    recurrence: 'none',
    suggestedListName: 'Work',
    suggestedListColor: '#a855f7',
    duePreset: 'today',
    tags: ['deepwork'],
    subtasks: [
      'Define single clear outcome for this block',
      'Mute notifications and close extra tabs',
      'Complete focused Pomodoro work block',
      'Capture next concrete step before stopping',
    ],
  },
  {
    id: 'tpl_home_reset',
    name: 'Weekend Home Reset',
    description: 'A quick 30-minute reset so your space feels effortless.',
    group: 'life',
    priority: 'low',
    recurrence: 'weekly',
    suggestedListName: 'Personal',
    suggestedListColor: '#3b82f6',
    duePreset: '',
    tags: ['home', 'reset'],
    subtasks: [
      'Clear kitchen counters and run dishes',
      'Start laundry load and fold clean clothes',
      'Quick desk and living area tidy',
      'Take out trash and recycling',
    ],
  },
  {
    id: 'tpl_project_kickoff',
    name: 'Project Kickoff',
    description: 'Turn a new idea into clear milestones and first actions.',
    group: 'work',
    priority: 'high',
    recurrence: 'none',
    suggestedListName: 'Work',
    suggestedListColor: '#a855f7',
    duePreset: 'today',
    tags: ['project'],
    subtasks: [
      'Write goal, scope, and success criteria',
      'List key stakeholders and target deadline',
      'Break deliverable into 3–5 concrete milestones',
      'Identify biggest risk or open question',
      'Schedule first execution block',
    ],
  },
];

const VALID_PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low'];
const VALID_RECURRENCE: RecurrenceRule[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];

function sanitizeTemplate(raw: unknown): TaskTemplate | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
  if (!name) return null;
  const priority = VALID_PRIORITIES.includes(obj.priority as Priority)
    ? (obj.priority as Priority)
    : 'medium';
  const recurrence = VALID_RECURRENCE.includes(obj.recurrence as RecurrenceRule)
    ? (obj.recurrence as RecurrenceRule)
    : 'none';
  const duePreset =
    obj.duePreset === 'today' || obj.duePreset === 'tomorrow' ? obj.duePreset : '';
  const subtasks = Array.isArray(obj.subtasks)
    ? obj.subtasks
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 140))
        .slice(0, 25)
    : [];
  const tags = Array.isArray(obj.tags)
    ? obj.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 24))
        .slice(0, 8)
    : [];
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : generateId('tpl'),
    name,
    description: typeof obj.description === 'string' ? obj.description.trim().slice(0, 160) : '',
    group: 'custom',
    priority,
    recurrence,
    suggestedListName:
      typeof obj.suggestedListName === 'string' && obj.suggestedListName.trim()
        ? obj.suggestedListName.trim().slice(0, 40)
        : 'Personal',
    suggestedListColor:
      typeof obj.suggestedListColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.suggestedListColor)
        ? obj.suggestedListColor
        : '#3b82f6',
    duePreset,
    tags,
    subtasks,
    isCustom: true,
  };
}

export function loadCustomTemplates(): TaskTemplate[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeTemplate).filter((t): t is TaskTemplate => t !== null);
  } catch {
    return [];
  }
}

export function saveCustomTemplates(templates: TaskTemplate[]): void {
  try {
    const clean = templates.filter((t) => t.isCustom).slice(0, 50);
    window.localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors in private/quota-limited contexts
  }
}

export function createCustomTemplate(input: {
  name: string;
  description?: string;
  priority: Priority;
  recurrence: RecurrenceRule;
  suggestedListName?: string;
  suggestedListColor?: string;
  duePreset?: '' | 'today' | 'tomorrow';
  subtasks: string[];
}): TaskTemplate {
  return {
    id: generateId('tpl'),
    name: input.name.trim().slice(0, 80),
    description: (input.description ?? '').trim().slice(0, 160),
    group: 'custom',
    priority: input.priority,
    recurrence: input.recurrence,
    suggestedListName: (input.suggestedListName || 'Personal').trim().slice(0, 40),
    suggestedListColor:
      input.suggestedListColor && /^#[0-9a-fA-F]{6}$/.test(input.suggestedListColor)
        ? input.suggestedListColor
        : '#3b82f6',
    duePreset: input.duePreset ?? '',
    tags: [],
    subtasks: input.subtasks
      .map((s) => s.trim().slice(0, 140))
      .filter(Boolean)
      .slice(0, 25),
    isCustom: true,
  };
}
