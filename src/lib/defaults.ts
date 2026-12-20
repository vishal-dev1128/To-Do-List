import type { AppPreferences, Category, Task } from '../types';
import { dateToISO, todayISO, tomorrowISO } from './quickParse';

export const DEFAULT_PREFERENCES: AppPreferences = {
  themeId: 'obsidian',
  appearanceMode: 'system',
  soundEnabled: true,
  hapticsEnabled: true,
  reducedMotion: false,
  glassIntensity: 'balanced',
  density: 'comfortable',
  remindersEnabled: false,
  viewMode: 'list',
  sortMode: 'manual',
};

export function createDefaultCategories(): Category[] {
  const now = Date.now();
  return [
    { id: 'cat_inbox', name: 'Inbox', color: '#f4f4f5', order: 0, createdAt: now, updatedAt: now },
    { id: 'cat_work', name: 'Deep Work', color: '#a1a1aa', order: 1, createdAt: now, updatedAt: now },
    { id: 'cat_eng', name: 'Engineering', color: '#46a758', order: 2, createdAt: now, updatedAt: now },
    { id: 'cat_personal', name: 'Personal', color: '#e5953c', order: 3, createdAt: now, updatedAt: now },
    { id: 'cat_growth', name: 'Growth', color: '#6e7c91', order: 4, createdAt: now, updatedAt: now },
  ];
}

export function createStarterTasks(): Task[] {
  const now = Date.now();
  const today = todayISO();
  const tomorrow = tomorrowISO();
  return [
    {
      id: 'task_welcome_1',
      title: 'Finalize Q4 product launch roadmap',
      notes: 'Align design QA milestones, release notes, and launch checklist before Friday standup.',
      status: 'in_progress',
      priority: 'urgent',
      categoryId: 'cat_work',
      dueDate: today,
      order: 0,
      subtasks: [
        { id: 'sub_1', title: 'Audit mobile performance on Android Chrome', completed: true },
        { id: 'sub_2', title: 'Confirm rollout timeline with engineering', completed: false },
        { id: 'sub_3', title: 'Publish changelog draft for review', completed: false },
      ],
      recurrence: 'none',
      reminderAt: '',
      tags: ['launch', 'q4'],
      completedAt: null,
      createdAt: now - 3600_000 * 4,
      updatedAt: now - 1800_000,
    },
    {
      id: 'task_welcome_2',
      title: 'Daily priority review & inbox zero',
      notes: 'Clear urgent tasks, confirm due dates, and pick your top focus block for the day.',
      status: 'todo',
      priority: 'high',
      categoryId: 'cat_inbox',
      dueDate: today,
      order: 1,
      subtasks: [
        { id: 'sub_4', title: 'Check urgent items first', completed: false },
        { id: 'sub_5', title: 'Schedule one 25m focus session', completed: false },
      ],
      recurrence: 'weekdays',
      reminderAt: '',
      tags: ['routine', 'focus'],
      completedAt: null,
      createdAt: now - 3600_000 * 3,
      updatedAt: now - 3600_000 * 2,
    },
    {
      id: 'task_welcome_3',
      title: 'Refactor drag-and-drop touch target spacing',
      notes: 'Ensure every list row and handle keeps at least 44px touch area on compact phones.',
      status: 'todo',
      priority: 'medium',
      categoryId: 'cat_eng',
      dueDate: tomorrow,
      order: 2,
      subtasks: [
        { id: 'sub_6', title: 'Test vertical reorder with thumb gestures', completed: false },
        { id: 'sub_7', title: 'Verify Board column drop indicators', completed: false },
      ],
      recurrence: 'none',
      reminderAt: '',
      tags: ['mobile', 'ui'],
      completedAt: null,
      createdAt: now - 3600_000 * 2,
      updatedAt: now - 3600_000 * 1,
    },
    {
      id: 'task_welcome_4',
      title: 'Evening run & mobility recovery session',
      notes: '5km steady pace followed by 10 minutes of hip and shoulder stretching.',
      status: 'todo',
      priority: 'low',
      categoryId: 'cat_personal',
      dueDate: tomorrow,
      order: 3,
      subtasks: [],
      recurrence: 'daily',
      reminderAt: '',
      tags: ['health'],
      completedAt: null,
      createdAt: now - 3600_000,
      updatedAt: now - 1200_000,
    },
    {
      id: 'task_welcome_5',
      title: 'Try pressing Ctrl+K for smart quick-add',
      notes: 'Use tags like !urgent, #engineering, +mobile, @today, and ~weekly to capture workflows fast.',
      status: 'done',
      priority: 'medium',
      categoryId: 'cat_growth',
      dueDate: today,
      order: 4,
      subtasks: [
        { id: 'sub_8', title: 'Toggle Obsidian Black and Off-White modes', completed: true },
      ],
      recurrence: 'none',
      reminderAt: '',
      tags: ['tips'],
      completedAt: now - 600_000,
      createdAt: now - 7200_000,
      updatedAt: now - 600_000,
    },
  ];
}

export function createInitialCompletionLog(): Record<string, number> {
  const log: Record<string, number> = {};
  const today = new Date();
  log[dateToISO(today)] = 1;
  return log;
}
