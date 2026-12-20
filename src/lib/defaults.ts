import type { AppPreferences, Category, Task } from '../types';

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
  return [];
}

export function createInitialCompletionLog(): Record<string, number> {
  return {};
}
