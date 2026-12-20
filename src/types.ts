export type ThemeId = 'aurora' | 'glacier' | 'obsidian' | 'quartz' | 'ocean' | 'rose';

export type AppearanceMode = 'system' | 'dark' | 'light';

export type TaskStatus = 'todo' | 'in_progress' | 'done';

export type Priority = 'urgent' | 'high' | 'medium' | 'low';

export type RecurrenceRule = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export type RowDensity = 'comfortable' | 'compact';

export type ViewMode = 'list' | 'board' | 'calendar' | 'focus';

export type CalendarSubMode = 'month' | 'day' | 'timeline';

export type SortMode = 'manual' | 'priority' | 'due' | 'created';

export type SmartDueWindow = 'all' | 'overdue' | 'today' | 'week' | 'unscheduled';

export type AmbientSound = 'off' | 'rain' | 'white' | 'brown' | 'drone' | 'cafe' | 'breeze';

export type PomodoroPhase = 'focus' | 'short_break' | 'long_break';

export interface PomodoroSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  sessionsPerCycle: number;
  autoStartBreaks: boolean;
  autoStartFocus: boolean;
  breakReminders: boolean;
  pauseAudioOnBreak: boolean;
}

export interface PomodoroPreset {
  id: string;
  label: string;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  isCustom?: boolean;
}

export interface SavedFilter {
  id: string;
  name: string;
  priority: Priority | 'all';
  categoryId: string | 'all';
  tag: string | 'all';
  dueWindow: SmartDueWindow;
  recurringOnly: boolean;
  includeCompleted: boolean;
  query: string;
}

export type FilterScope =
  | 'all'
  | 'today'
  | 'upcoming'
  | 'urgent'
  | 'completed'
  | `category:${string}`
  | `tag:${string}`
  | `filter:${string}`;

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface Task {
  id: string;
  title: string;
  notes: string;
  status: TaskStatus;
  priority: Priority;
  categoryId: string;
  dueDate: string; // YYYY-MM-DD or ''
  order: number;
  subtasks: Subtask[];
  recurrence: RecurrenceRule;
  reminderAt: string; // YYYY-MM-DDTHH:mm or ''
  tags: string[];
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Category {
  id: string;
  name: string;
  color: string; // #RRGGBB
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface AppPreferences {
  themeId: ThemeId;
  appearanceMode: AppearanceMode;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  reducedMotion: boolean;
  glassIntensity: 'subtle' | 'balanced' | 'ultra';
  density: RowDensity;
  remindersEnabled: boolean;
  viewMode: ViewMode;
  sortMode: SortMode;
}

export interface SyncState {
  spaceId: string | null;
  spaceTitle: string;
  status: 'local' | 'connecting' | 'synced' | 'offline' | 'error';
  lastSyncedAt: number | null;
  errorMessage: string | null;
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  description: string;
  mode: 'dark' | 'light';
  metaColor: string;
  swatches: [string, string, string];
}

export interface TimeBlock {
  id: string;
  taskId: string;
  date: string; // YYYY-MM-DD
  startMinute: number; // minutes from midnight (0..1410)
  durationMinutes: number; // 15..360
}

export interface DailyPlanEntry {
  date: string; // YYYY-MM-DD
  topThreeIds: string[];
  intention: string;
  completedRitualAt: number | null;
}

