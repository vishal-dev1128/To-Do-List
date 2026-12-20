import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Cloud,
  Hash,
  Inbox,
  Keyboard,
  Plus,
  Settings,
  SlidersHorizontal,
  Timer,
  Trash2,
} from 'lucide-react';
import type { Category, FilterScope, SavedFilter, Task } from '../types';
import { CATEGORY_COLORS } from '../lib/themes';
import { todayISO } from '../lib/quickParse';
import { matchesSavedFilter } from '../lib/savedFilters';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import { InsightsStrip } from './InsightsStrip';
import { SlidingPillGroup } from './SlidingPillGroup';

interface SidebarProps {
  scope: FilterScope;
  onSelectScope: (scope: FilterScope) => void;
  tasks: Task[];
  categories: Category[];
  allTags: Array<{ tag: string; count: number }>;
  savedFilters: SavedFilter[];
  completionLog: Record<string, number>;
  onAddCategory: (name: string, color: string) => void;
  onDeleteCategory: (id: string) => void;
  onOpenNewFilter: () => void;
  onDeleteSavedFilter: (id: string) => void;
  onOpenShortcuts: () => void;
  onOpenThemes: () => void;
  onOpenSync: () => void;
  onOpenFocus?: () => void;
  isFocusView?: boolean;
  focusLabel?: string | null;
  focusRunning?: boolean;
  syncStatus: 'local' | 'connecting' | 'synced' | 'offline' | 'error';
}

export const Sidebar: React.FC<SidebarProps> = ({
  scope,
  onSelectScope,
  tasks,
  categories,
  allTags,
  savedFilters,
  completionLog,
  onAddCategory,
  onDeleteCategory,
  onOpenNewFilter,
  onDeleteSavedFilter,
  onOpenShortcuts,
  onOpenThemes,
  onOpenSync,
  onOpenFocus,
  isFocusView = false,
  focusLabel = null,
  focusRunning = false,
  syncStatus,
}) => {
  const [addingCat, setAddingCat] = useState(false);
  const [catName, setCatName] = useState('');
  const [catColor, setCatColor] = useState(CATEGORY_COLORS[0]);

  const today = todayISO();
  const activeCount = tasks.filter((t) => t.status !== 'done').length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const todayCount = tasks.filter((t) => t.status !== 'done' && t.dueDate === today).length;
  const upcomingCount = tasks.filter((t) => t.status !== 'done' && t.dueDate > today).length;
  const urgentCount = tasks.filter((t) => t.status !== 'done' && t.priority === 'urgent').length;

  const progress = tasks.length > 0 ? doneCount / tasks.length : 0;
  const ringRadius = 18;
  const circumference = 2 * Math.PI * ringRadius;

  const navItems: Array<{ id: FilterScope; label: string; icon: React.ReactNode; count: number }> = [
    { id: 'all', label: 'All Tasks', icon: <Inbox className="w-4 h-4" />, count: activeCount },
    { id: 'today', label: 'Today', icon: <CalendarDays className="w-4 h-4" />, count: todayCount },
    { id: 'upcoming', label: 'Upcoming', icon: <Clock className="w-4 h-4" />, count: upcomingCount },
    { id: 'urgent', label: 'Urgent', icon: <AlertTriangle className="w-4 h-4" />, count: urgentCount },
    { id: 'completed', label: 'Completed', icon: <CheckCircle2 className="w-4 h-4" />, count: doneCount },
  ];

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    onAddCategory(catName, catColor);
    setCatName('');
    setAddingCat(false);
    setCatColor(CATEGORY_COLORS[(categories.length + 1) % CATEGORY_COLORS.length]);
  };

  return (
    <aside className="hidden lg:flex flex-col w-[260px] shrink-0 liquid-glass rounded-3xl p-4 h-[calc(100vh-88px)] sticky top-[72px]">
      {/* Daily Progress Summary */}
      <div className="flex items-center gap-3.5 px-2 pb-4 mb-3 border-b" style={{ borderColor: 'var(--border-glass)' }}>
        <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
          <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
            <circle
              cx="22"
              cy="22"
              r={ringRadius}
              fill="none"
              stroke="var(--border-glass)"
              strokeWidth="3.5"
            />
            <circle
              cx="22"
              cy="22"
              r={ringRadius}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
              style={{ transition: 'stroke-dashoffset 320ms cubic-bezier(0.16, 1, 0.3, 1)' }}
            />
          </svg>
          <span className="absolute text-[11px] font-mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
            {Math.round(progress * 100)}%
          </span>
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
            Workspace
          </p>
          <p className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
            {doneCount} of {tasks.length} done
          </p>
        </div>
      </div>

      {/* Scrollable middle area: Views + Categories + Tags */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pr-0.5">
        <SlidingPillGroup
          activeId={isFocusView ? '__focus__' : scope}
          scrollActiveIntoView
          className="space-y-5"
          pillClassName="rounded-xl"
          pillStyle={{
            backgroundColor: 'var(--accent-soft)',
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.14)',
          }}
        >
        {/* Views */}
        <nav className="space-y-1">
          {navItems.map((item) => {
            const active = !isFocusView && scope === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-pill-id={item.id}
                onClick={() => {
                  onSelectScope(item.id);
                  playSound('click');
                  triggerHaptic('select');
                }}
                className="relative z-10 w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-sm font-semibold transition-colors duration-200"
                style={{
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <span className="flex items-center gap-2.5 truncate">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="text-xs font-mono-num opacity-75">{item.count}</span>
              </button>
            );
          })}
          {onOpenFocus && (
            <button
              type="button"
              data-pill-id="__focus__"
              onClick={() => {
                onOpenFocus();
                playSound('click');
                triggerHaptic('select');
              }}
              className="relative z-10 w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-sm font-semibold transition-colors duration-200"
              style={{
                color: isFocusView ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Timer className="w-4 h-4" />
                <span className="truncate">Focus Timer</span>
              </span>
              {focusLabel && (
                <span
                  className="text-[11px] font-mono-num font-semibold"
                  style={{ color: focusRunning ? '#10b981' : 'var(--text-muted)' }}
                >
                  {focusLabel}
                </span>
              )}
            </button>
          )}
        </nav>

        {/* Saved Smart Filters */}
        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              Smart Filters
            </span>
            <button
              type="button"
              onClick={onOpenNewFilter}
              aria-label="Create smart filter"
              className="w-7 h-7 rounded-full glass-btn flex items-center justify-center"
              style={{ color: 'var(--text-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          {savedFilters.length === 0 ? (
            <button
              type="button"
              onClick={onOpenNewFilter}
              className="w-full text-left px-3 py-1.5 text-xs rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
              style={{ color: 'var(--text-muted)' }}
            >
              Save a custom filter…
            </button>
          ) : (
            <div className="space-y-0.5">
              {savedFilters.map((filter) => {
                const fScope: FilterScope = `filter:${filter.id}`;
                const active = !isFocusView && scope === fScope;
                const count = tasks.filter((t) => matchesSavedFilter(t, filter, today)).length;
                return (
                  <div key={filter.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      data-pill-id={fScope}
                      onClick={() => {
                        onSelectScope(active ? 'all' : fScope);
                        playSound('click');
                        triggerHaptic('select');
                      }}
                      className="relative z-10 flex-1 min-w-0 flex items-center justify-between px-3 py-1.5 rounded-xl text-sm font-semibold transition-colors duration-200"
                      style={{
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <SlidersHorizontal className="w-3.5 h-3.5 opacity-65 shrink-0" />
                        <span className="truncate">{filter.name}</span>
                      </span>
                      <span className="text-xs font-mono-num opacity-70">{count}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedFilter(filter.id)}
                      aria-label={`Delete filter ${filter.name}`}
                      className="relative z-10 p-1.5 rounded-lg opacity-0 group-hover:opacity-100 hover:bg-red-500/15 hover:text-red-400 transition-all"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Categories */}
        <div>
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              Categories
            </span>
            <button
              type="button"
              onClick={() => setAddingCat((v) => !v)}
              aria-label="Add category"
              className="w-7 h-7 rounded-full glass-btn flex items-center justify-center"
              style={{ color: 'var(--text-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {addingCat && (
            <form onSubmit={handleCreateCategory} className="mb-3 px-1 space-y-2">
              <input
                autoFocus
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Category name…"
                maxLength={40}
                className="w-full rounded-lg px-2.5 py-1.5 text-xs border focus-visible:outline-2"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-glass-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  {CATEGORY_COLORS.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCatColor(c)}
                      className="w-4 h-4 rounded-full transition-transform border border-black/15 dark:border-white/20"
                      style={{
                        backgroundColor: c,
                        transform: catColor === c ? 'scale(1.22)' : 'scale(1)',
                        outline: catColor === c ? '2px solid var(--text-primary)' : 'none',
                        outlineOffset: '1px',
                      }}
                      aria-label={`Select color ${c}`}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  className="text-xs font-semibold px-3 py-1 rounded-full glass-btn-accent"
                >
                  Add
                </button>
              </div>
            </form>
          )}

          <div className="space-y-0.5">
            {categories.map((cat) => {
              const catScope: FilterScope = `category:${cat.id}`;
              const active = !isFocusView && scope === catScope;
              const count = tasks.filter((t) => t.status !== 'done' && t.categoryId === cat.id).length;
              return (
                <div key={cat.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    data-pill-id={catScope}
                    onClick={() => {
                      onSelectScope(catScope);
                      playSound('click');
                      triggerHaptic('select');
                    }}
                    className="relative z-10 flex-1 min-w-0 flex items-center justify-between px-3 py-1.5 rounded-xl text-sm font-semibold transition-colors duration-200"
                    style={{
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="text-xs font-mono-num opacity-70">{count}</span>
                  </button>
                  {categories.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(cat.id)}
                      aria-label={`Delete ${cat.name}`}
                      className="relative z-10 p-1.5 rounded-lg opacity-0 group-hover:opacity-100 hover:bg-red-500/15 hover:text-red-400 transition-all"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Tags */}
        {allTags.length > 0 && (
          <div>
            <span className="block px-2 mb-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              Tags
            </span>
            <div className="space-y-0.5">
              {allTags.slice(0, 12).map(({ tag, count }) => {
                const tagScope: FilterScope = `tag:${tag}`;
                const active = !isFocusView && scope === tagScope;
                return (
                  <button
                    key={tag}
                    type="button"
                    data-pill-id={tagScope}
                    onClick={() => {
                      onSelectScope(active ? 'all' : tagScope);
                      playSound('click');
                      triggerHaptic('select');
                    }}
                    className="relative z-10 w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-sm font-semibold transition-colors duration-200"
                    style={{
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Hash className="w-3.5 h-3.5 opacity-60 shrink-0" />
                      <span className="truncate">{tag}</span>
                    </span>
                    <span className="text-xs font-mono-num opacity-65">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        </SlidingPillGroup>
      </div>

      {/* Weekly Streak & Completion Chart */}
      <InsightsStrip completionLog={completionLog} compact />

      {/* Bottom Utilities */}
      <div className="pt-2 mt-2 border-t space-y-0.5" style={{ borderColor: 'var(--border-glass)' }}>
        <button
          type="button"
          onClick={onOpenSync}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span className="flex items-center gap-2.5">
            <Cloud className="w-4 h-4" />
            Cloud Sync
          </span>
          <span className="text-xs font-medium" style={{ color: syncStatus === 'synced' ? '#10b981' : 'var(--text-muted)' }}>
            {syncStatus === 'synced' ? 'Active' : syncStatus === 'offline' ? 'Offline' : 'Local'}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenShortcuts}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4" />
            Shortcuts
          </span>
          <kbd
            className="text-[10px] font-mono-num px-1.5 py-0.5 rounded border"
            style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-muted)' }}
          >
            ?
          </kbd>
        </button>
        <button
          type="button"
          onClick={onOpenThemes}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Settings className="w-4 h-4" />
          Settings
        </button>
      </div>
    </aside>
  );
};
