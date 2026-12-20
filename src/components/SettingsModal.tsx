import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BarChart3,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  FileDown,
  HardDrive,
  Keyboard,
  MonitorSmartphone,
  Moon,
  Palette,
  RotateCcw,
  Rows3,
  Search,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Vibrate,
  Volume2,
  X,
} from 'lucide-react';
import type { AppearanceMode, AppPreferences, Category, RowDensity, SyncState, Task, ThemeId } from '../types';
import { THEME_MAP, THEME_PAIR_MAP, THEMES } from '../lib/themes';
import { playSound } from '../lib/audio';
import { supportsHaptics, triggerHaptic } from '../lib/haptics';
import { usePWAInstall } from '../hooks/usePWA';
import { canUseNotifications, requestReminderPermission } from '../hooks/useReminders';
import { LIQUID_PILL_SPRING, SlidingPillGroup } from './SlidingPillGroup';
import { ProductivityAnalytics, type FocusDailyLog } from './ProductivityAnalytics';
import { exportSummaryPdf } from '../lib/pdfExport';
import type { PersistentStorageStatus, StorageAvailabilityStatus } from '../lib/storageService';
import type { ImportBackupResult } from '../hooks/useTaskStore';

export type SettingsSubPage = 'root' | 'analytics' | 'themes' | 'display' | 'sound' | 'backups';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  subPage?: SettingsSubPage;
  onSubPageChange?: (page: SettingsSubPage) => void;
  searchActive?: boolean;
  onSearchActiveChange?: (active: boolean) => void;
  preferences: AppPreferences;
  resolvedThemeId: ThemeId;
  systemIsDark: boolean;
  sync: SyncState;
  storageStatus?: StorageAvailabilityStatus;
  persistentStatus?: PersistentStorageStatus;
  corruptBackupKeys?: string[];
  onUpdate: (patch: Partial<AppPreferences>) => void;
  onOpenSync: () => void;
  onOpenShortcuts: () => void;
  onExportJSON: () => void;
  onExportCSV: () => void;
  onImportJSON: (file: File, mode: 'merge' | 'replace') => Promise<ImportBackupResult>;
  onClearAllData: () => Promise<void> | void;
  tasks?: Task[];
  categories?: Category[];
  completionLog?: Record<string, number>;
  focusLog?: FocusDailyLog;
}

const HISTORY_KEY = 'ace_settings_search_history_v1';

interface SearchableSetting {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  icon: React.ReactNode;
  iconColor: string;
  target: SettingsSubPage | 'toggle_dark' | 'toggle_reminders' | 'sync' | 'shortcuts';
}

function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(items: string[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 8)));
  } catch {
    // ignore storage errors
  }
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: () => void;
  label: string;
  isDark: boolean;
}> = ({ checked, onChange, label, isDark }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={(e) => {
      e.stopPropagation();
      onChange();
    }}
    className="relative w-[46px] h-[27px] rounded-full p-[3px] shrink-0 transition-colors duration-200"
    style={{
      backgroundColor: checked
        ? isDark
          ? '#34c759'
          : '#111113'
        : isDark
        ? 'rgba(255,255,255,0.22)'
        : 'rgba(17,17,19,0.16)',
    }}
  >
    <motion.span
      initial={false}
      animate={{ x: checked ? 19 : 0 }}
      transition={LIQUID_PILL_SPRING}
      className="block w-[21px] h-[21px] rounded-full bg-white shadow-sm will-change-transform"
    />
  </button>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  subPage: controlledSubPage,
  onSubPageChange,
  searchActive: controlledSearchActive,
  onSearchActiveChange,
  preferences,
  resolvedThemeId,
  systemIsDark,
  sync,
  storageStatus = 'available',
  persistentStatus = 'not_persisted',
  corruptBackupKeys = [],
  onUpdate,
  onOpenSync,
  onOpenShortcuts,
  onExportJSON,
  onExportCSV,
  onImportJSON,
  onClearAllData,
  tasks = [],
  categories = [],
  completionLog = {},
  focusLog = {},
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const [internalSubPage, setInternalSubPage] = useState<SettingsSubPage>('root');
  const [internalSearchActive, setInternalSearchActive] = useState(false);
  const subPage = controlledSubPage ?? internalSubPage;
  const setSubPage = (page: SettingsSubPage) => {
    setInternalSubPage(page);
    onSubPageChange?.(page);
  };
  const searchActive = controlledSearchActive ?? internalSearchActive;
  const setSearchActive = (active: boolean) => {
    setInternalSearchActive(active);
    onSearchActiveChange?.(active);
  };
  const [query, setQuery] = useState('');
  const [scrolled, setScrolled] = useState(false);
  const [history, setHistory] = useState<string[]>(() => loadSearchHistory());
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [pdfExported, setPdfExported] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [reminderStatus, setReminderStatus] = useState<string | null>(null);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const hapticsAvailable = supportsHaptics();
  const notificationsSupported = canUseNotifications();
  const notificationPermission = notificationsSupported ? Notification.permission : 'unsupported';

  const currentTheme = THEME_MAP[resolvedThemeId] ?? THEME_MAP.obsidian;
  const isDark = currentTheme.mode === 'dark';
  const appearanceMode: AppearanceMode =
    preferences.appearanceMode ?? (isDark ? 'dark' : 'light');

  // Pure ColorOS-inspired palette synced with Obsidian Black & Off-White
  const palette = isDark
    ? {
        bg: '#000000',
        headerBg: 'rgba(0, 0, 0, 0.88)',
        card: '#171719',
        cardHover: '#202023',
        searchBg: '#232326',
        divider: 'rgba(255, 255, 255, 0.08)',
        border: 'rgba(255, 255, 255, 0.06)',
        textPrimary: '#FFFFFF',
        textSecondary: 'rgba(255, 255, 255, 0.56)',
        textMuted: 'rgba(255, 255, 255, 0.4)',
      }
    : {
        bg: '#F4F3EF',
        headerBg: 'rgba(244, 243, 239, 0.88)',
        card: '#FFFFFF',
        cardHover: '#F7F6F2',
        searchBg: '#E7E6E0',
        divider: 'rgba(17, 17, 19, 0.07)',
        border: 'rgba(17, 17, 19, 0.06)',
        textPrimary: '#111113',
        textSecondary: 'rgba(17, 17, 19, 0.58)',
        textMuted: 'rgba(17, 17, 19, 0.42)',
      };

  useEffect(() => {
    if (!open) {
      setInternalSubPage('root');
      onSubPageChange?.('root');
      setInternalSearchActive(false);
      onSearchActiveChange?.(false);
      setQuery('');
      setScrolled(false);
      setConfirmClear(false);
      setClearingAll(false);
    }
  }, [open]);

  useEffect(() => {
    if (subPage !== 'backups' && confirmClear) {
      setConfirmClear(false);
    }
  }, [subPage, confirmClear]);

  useEffect(() => {
    if (!searchActive && query) {
      setQuery('');
      searchInputRef.current?.blur();
    }
  }, [searchActive, query]);

  const recordHistory = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setHistory((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
      saveSearchHistory(next);
      return next;
    });
  };

  const setAppearanceMode = (mode: AppearanceMode) => {
    if (mode === 'system') {
      onUpdate({ appearanceMode: 'system' });
    } else {
      const pair = THEME_PAIR_MAP[preferences.themeId] ?? THEME_PAIR_MAP.obsidian;
      onUpdate({ appearanceMode: mode, themeId: pair[mode] });
    }
    playSound('theme');
    triggerHaptic('select');
  };

  const handleToggleDarkMode = () => {
    setAppearanceMode(isDark ? 'light' : 'dark');
  };

  const handleToggleReminders = async () => {
    if (preferences.remindersEnabled) {
      onUpdate({ remindersEnabled: false });
      setReminderStatus(null);
      playSound('click');
      triggerHaptic('select');
      return;
    }

    onUpdate({ remindersEnabled: true });
    playSound('click');
    triggerHaptic('select');

    if (!notificationsSupported) {
      setReminderStatus('Browser notifications unavailable — in-app alerts stay active while ACE is open.');
      return;
    }

    const perm = await requestReminderPermission();
    if (perm === 'granted') {
      setReminderStatus('Desktop & mobile notifications enabled.');
    } else if (perm === 'denied') {
      setReminderStatus('Notifications blocked in browser settings — in-app alerts will still show.');
    } else {
      setReminderStatus('In-app reminder alerts active.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await onImportJSON(file, importMode);
    if (res.ok) {
      if (importMode === 'merge') {
        const added = res.added ?? res.count;
        const updated = res.updated ?? 0;
        const summary =
          added === 0 && updated === 0
            ? 'All tasks from backup are already up to date.'
            : `Merged backup: ${added} added${updated > 0 ? `, ${updated} updated` : ''}.`;
        setImportMsg({ ok: true, text: summary });
      } else {
        setImportMsg({ ok: true, text: `Restored ${res.count} tasks from backup.` });
      }
    } else {
      setImportMsg({ ok: false, text: res.error || 'Import failed.' });
    }
    e.target.value = '';
    setTimeout(() => setImportMsg(null), 4500);
  };

  const navigateSub = (page: SettingsSubPage) => {
    setSubPage(page);
    setSearchActive(false);
    setQuery('');
    playSound('click');
    triggerHaptic('select');
  };

  const handleActionTarget = (
    target: SearchableSetting['target'],
    historyTerm?: string
  ) => {
    if (historyTerm) recordHistory(historyTerm);
    if (target === 'toggle_dark') {
      handleToggleDarkMode();
    } else if (target === 'toggle_reminders') {
      void handleToggleReminders();
    } else if (target === 'sync') {
      onOpenSync();
      playSound('click');
    } else if (target === 'shortcuts') {
      onOpenShortcuts();
      playSound('click');
    } else {
      navigateSub(target);
    }
  };

  const allItems = useMemo<SearchableSetting[]>(
    () => [
      {
        id: 'dark_mode',
        title: 'Appearance mode',
        subtitle:
          appearanceMode === 'system'
            ? `System Default · ${systemIsDark ? 'Dark' : 'Light'} active`
            : `${currentTheme.name} active`,
        keywords: 'theme light dark mode system default black white appearance obsidian quartz',
        icon: isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />,
        iconColor: '#f59e0b',
        target: 'themes',
      },
      {
        id: 'themes',
        title: 'Themes & Glass Style',
        subtitle: `${currentTheme.name} · ${preferences.glassIntensity} blur`,
        keywords: 'theme color glass finish style refraction blur intensity appearance',
        icon: <Palette className="w-4 h-4" />,
        iconColor: '#f97316',
        target: 'themes',
      },
      {
        id: 'sound',
        title: 'Sound & vibration',
        subtitle: 'Crystalline audio & haptic feedback',
        keywords: 'audio sound effects mute haptic vibration tactile feedback',
        icon: <Volume2 className="w-4 h-4" />,
        iconColor: '#22c55e',
        target: 'sound',
      },
      {
        id: 'display',
        title: 'Display & density',
        subtitle: `${preferences.density === 'compact' ? 'Compact' : 'Comfortable'} rows & motion`,
        keywords: 'display density compact comfortable rows reduce motion battery',
        icon: <Rows3 className="w-4 h-4" />,
        iconColor: '#3b82f6',
        target: 'display',
      },
      {
        id: 'reminders',
        title: 'Browser reminders',
        subtitle: 'Alerts for scheduled task times',
        keywords: 'notifications alerts reminders bell schedule',
        icon: <Bell className="w-4 h-4" />,
        iconColor: '#ef4444',
        target: 'toggle_reminders',
      },
      {
        id: 'sync',
        title: 'Cloud Sync',
        subtitle: sync.status === 'synced' ? 'Active across devices' : 'Connect devices with sync key',
        keywords: 'cloud sync devices qr key offline workspace backup',
        icon: <Cloud className="w-4 h-4" />,
        iconColor: '#0ea5e9',
        target: 'sync',
      },
      {
        id: 'backups',
        title: 'Local backups & reset',
        subtitle: 'Export PDF, JSON, CSV, or reset local data',
        keywords: 'export import pdf report summary json csv backup download restore clear reset wipe refresh delete all data',
        icon: <HardDrive className="w-4 h-4" />,
        iconColor: '#8b5cf6',
        target: 'backups',
      },
      {
        id: 'analytics',
        title: 'Productivity Analytics',
        subtitle: 'Completion rates, streaks & focus charts',
        keywords: 'analytics charts stats progress streak focus time completion rate recharts',
        icon: <BarChart3 className="w-4 h-4" />,
        iconColor: '#10b981',
        target: 'analytics',
      },
      {
        id: 'shortcuts',
        title: 'Keyboard shortcuts',
        subtitle: 'Power-user keys & triage guide',
        keywords: 'keyboard shortcuts hotkeys keys navigation',
        icon: <Keyboard className="w-4 h-4" />,
        iconColor: '#14b8a6',
        target: 'shortcuts',
      },
    ],
    [isDark, currentTheme.name, preferences.glassIntensity, preferences.density, sync.status]
  );

  const suggestions = useMemo(() => allItems.slice(0, 4), [allItems]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.keywords.includes(q)
    );
  }, [allItems, query]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setScrolled(e.currentTarget.scrollTop > 36);
  };

  const cancelSearch = () => {
    setSearchActive(false);
    setQuery('');
    searchInputRef.current?.blur();
    playSound('click');
  };

  const RowDivider = () => (
    <div className="h-px ml-[54px] mr-4" style={{ backgroundColor: palette.divider }} />
  );

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
          />

          {/* Sheet / Modal Frame (Full-screen native feel on mobile, sleek rounded sheet on desktop) */}
          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 28, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            className="fixed inset-0 z-50 flex items-center justify-center sm:p-4 pointer-events-none"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Settings"
              className="pointer-events-auto relative w-full h-full sm:w-[460px] sm:h-[86vh] sm:max-h-[820px] sm:rounded-[34px] overflow-hidden flex flex-col border-0 sm:border shadow-2xl transition-colors duration-500 ease-out"
              style={{
                backgroundColor: palette.bg,
                borderColor: palette.border,
              }}
            >
              <AnimatePresence mode="wait" initial={false}>
                {subPage === 'root' ? (
                  <motion.div
                    key="root"
                    initial={{ opacity: 0, x: -18 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -18 }}
                    transition={{ type: 'spring', stiffness: 440, damping: 36 }}
                    className="flex-1 flex flex-col min-h-0"
                  >
                    {/* Scrollable Root Settings Body with Pinned Search Bar */}
                    <div
                      ref={scrollRef}
                      onScroll={handleScroll}
                      className="flex-1 overflow-y-auto overscroll-contain"
                    >
                      {/* Collapsing Large Display Title (hides smoothly when searching) */}
                      <motion.div
                        initial={false}
                        animate={{
                          height: searchActive ? 0 : 'auto',
                          opacity: searchActive ? 0 : 1,
                        }}
                        transition={{ type: 'spring', stiffness: 440, damping: 38 }}
                        className="overflow-hidden px-5 pt-5"
                      >
                        <div className="flex items-center justify-between pt-2 pb-3">
                          <h2
                            className="text-[32px] font-display font-medium tracking-tight leading-none"
                            style={{ color: palette.textPrimary }}
                          >
                            Settings
                          </h2>
                          <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close settings"
                            className="w-9 h-9 rounded-full glass-btn flex items-center justify-center"
                            style={{ color: palette.textPrimary }}
                          >
                            <X className="w-4.5 h-4.5" />
                          </button>
                        </div>
                      </motion.div>

                      {/* Pinned Sticky Search Pill Bar (matches reference video animation!) */}
                      <div
                        className="sticky top-0 z-20 px-4 py-3 transition-colors duration-500 ease-out"
                        style={{
                          backgroundColor: scrolled || searchActive ? palette.headerBg : palette.bg,
                          backdropFilter: scrolled || searchActive ? 'blur(20px)' : 'none',
                          WebkitBackdropFilter: scrolled || searchActive ? 'blur(20px)' : 'none',
                        }}
                      >
                        <div className="flex items-center gap-2.5">
                          <motion.div
                            layout
                            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                            className="flex-1 flex items-center gap-2.5 h-[42px] rounded-full px-3.5"
                            style={{ backgroundColor: palette.searchBg }}
                          >
                            <Search className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                            <input
                              ref={searchInputRef}
                              value={query}
                              onFocus={() => {
                                setSearchActive(true);
                                playSound('click');
                              }}
                              onChange={(e) => setQuery(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && query.trim()) {
                                  recordHistory(query.trim());
                                }
                              }}
                              placeholder="Search"
                              aria-label="Search settings"
                              className="flex-1 bg-transparent text-[15px] focus:outline-none min-w-0"
                              style={{ color: palette.textPrimary }}
                            />
                            {query && (
                              <button
                                type="button"
                                onClick={() => setQuery('')}
                                aria-label="Clear search"
                                className="p-0.5 rounded-full"
                                style={{ color: palette.textMuted }}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </motion.div>

                          <AnimatePresence initial={false}>
                            {searchActive && (
                              <motion.button
                                type="button"
                                initial={{ opacity: 0, width: 0, x: 14 }}
                                animate={{ opacity: 1, width: 'auto', x: 0 }}
                                exit={{ opacity: 0, width: 0, x: 14 }}
                                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                                onClick={cancelSearch}
                                className="text-[15px] font-medium whitespace-nowrap overflow-hidden shrink-0 px-1"
                                style={{ color: palette.textPrimary }}
                              >
                                Cancel
                              </motion.button>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>

                      {/* Animated Content Switch: Normal Grouped Settings vs Search Takeover */}
                      <div className="px-4 pb-10">
                        <AnimatePresence mode="wait" initial={false}>
                          {searchActive ? (
                            <motion.div
                              key="search-panel"
                              initial={{ opacity: 0, y: 12 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: 8 }}
                              transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                              className="space-y-5 pt-1"
                            >
                              {query.trim() ? (
                                /* Live Search Results */
                                <div
                                  className="rounded-[24px] overflow-hidden transition-colors duration-500 ease-out"
                                  style={{ backgroundColor: palette.card }}
                                >
                                  {searchResults.length === 0 ? (
                                    <p
                                      className="px-5 py-8 text-center text-sm"
                                      style={{ color: palette.textMuted }}
                                    >
                                      No settings match “{query}”
                                    </p>
                                  ) : (
                                    searchResults.map((item, idx) => (
                                      <React.Fragment key={item.id}>
                                        {idx > 0 && <RowDivider />}
                                        <button
                                          type="button"
                                          onClick={() => handleActionTarget(item.target, query.trim())}
                                          className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:opacity-90"
                                        >
                                          <span
                                            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                                            style={{ color: item.iconColor }}
                                          >
                                            {item.icon}
                                          </span>
                                          <div className="flex-1 min-w-0">
                                            <p
                                              className="text-[15px] font-medium truncate"
                                              style={{ color: palette.textPrimary }}
                                            >
                                              {item.title}
                                            </p>
                                            <p
                                              className="text-xs truncate mt-0.5"
                                              style={{ color: palette.textSecondary }}
                                            >
                                              {item.subtitle}
                                            </p>
                                          </div>
                                          <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                        </button>
                                      </React.Fragment>
                                    ))
                                  )}
                                </div>
                              ) : (
                                /* "You might be looking for" 2x2 Grid + Search History (matches video!) */
                                <>
                                  <div className="space-y-2.5">
                                    <p
                                      className="text-xs font-medium px-1"
                                      style={{ color: palette.textSecondary }}
                                    >
                                      You might be looking for
                                    </p>
                                    <div className="grid grid-cols-2 gap-2.5">
                                      {suggestions.map((item) => (
                                        <motion.button
                                          key={item.id}
                                          type="button"
                                          whileTap={{ scale: 0.96 }}
                                          onClick={() => handleActionTarget(item.target, item.title)}
                                          className="rounded-[22px] p-3.5 text-left space-y-2 transition-colors duration-500 ease-out"
                                          style={{ backgroundColor: palette.card }}
                                        >
                                          <span style={{ color: item.iconColor }} className="block">
                                            {item.icon}
                                          </span>
                                          <div>
                                            <p
                                              className="text-[14px] font-semibold leading-snug truncate"
                                              style={{ color: palette.textPrimary }}
                                            >
                                              {item.title}
                                            </p>
                                            <p
                                              className="text-[11px] leading-snug line-clamp-2 mt-0.5"
                                              style={{ color: palette.textSecondary }}
                                            >
                                              {item.subtitle}
                                            </p>
                                          </div>
                                        </motion.button>
                                      ))}
                                    </div>
                                  </div>

                                  {history.length > 0 && (
                                    <div className="space-y-2.5 pt-1">
                                      <div className="flex items-center justify-between px-1">
                                        <p className="text-xs font-medium" style={{ color: palette.textSecondary }}>
                                          Search history
                                        </p>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setHistory([]);
                                            saveSearchHistory([]);
                                            playSound('delete');
                                          }}
                                          aria-label="Clear search history"
                                          className="p-1 rounded-full hover:opacity-80"
                                          style={{ color: palette.textMuted }}
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                      <div className="flex flex-wrap gap-2">
                                        {history.map((term) => (
                                          <button
                                            key={term}
                                            type="button"
                                            onClick={() => setQuery(term)}
                                            className="px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors"
                                            style={{
                                              backgroundColor: palette.card,
                                              color: palette.textPrimary,
                                            }}
                                          >
                                            {term}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </>
                              )}
                            </motion.div>
                          ) : (
                            /* Normal ColorOS Grouped Settings Cards */
                            <motion.div
                              key="grouped-list"
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -6 }}
                              transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                              className="space-y-3.5"
                            >
                              {/* Workspace Profile Card */}
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenSync();
                                  playSound('click');
                                }}
                                className="w-full rounded-[26px] p-4 flex items-center gap-3.5 text-left active:scale-[0.99] transition-[transform,background-color] duration-500 ease-out"
                                style={{ backgroundColor: palette.card }}
                              >
                                <div
                                  className="w-12 h-12 rounded-full flex items-center justify-center shrink-0 text-sm font-display font-extrabold tracking-wider"
                                  style={{
                                    backgroundColor: isDark ? '#FFFFFF' : '#111113',
                                    color: isDark ? '#050505' : '#FFFFFF',
                                  }}
                                >
                                  ACE
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p
                                    className="text-[16px] font-semibold truncate"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    {sync.spaceTitle || 'ACE Workspace'}
                                  </p>
                                  <p
                                    className="text-xs truncate mt-0.5"
                                    style={{ color: palette.textSecondary }}
                                  >
                                    {sync.status === 'synced'
                                      ? 'Cloud sync active · offline ready'
                                      : 'Manage cloud sync & offline space'}
                                  </p>
                                </div>
                                <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                              </button>

                              {/* Group 1: Quick Controls */}
                              <div
                                className="rounded-[26px] overflow-hidden transition-colors duration-500"
                                style={{ backgroundColor: palette.card }}
                              >
                                <div className="px-4 pt-3.5 pb-3.5 space-y-2.5">
                                  <div className="flex items-center gap-3.5">
                                    <span
                                      className="w-7 h-7 flex items-center justify-center shrink-0"
                                      style={{ color: '#f59e0b' }}
                                    >
                                      {appearanceMode === 'system' ? (
                                        <MonitorSmartphone className="w-[19px] h-[19px]" />
                                      ) : isDark ? (
                                        <Moon className="w-[19px] h-[19px]" />
                                      ) : (
                                        <Sun className="w-[19px] h-[19px]" />
                                      )}
                                    </span>
                                    <div className="flex-1 min-w-0">
                                      <span
                                        className="block text-[15px] font-medium"
                                        style={{ color: palette.textPrimary }}
                                      >
                                        Appearance
                                      </span>
                                      <span
                                        className="block text-[11px]"
                                        style={{ color: palette.textSecondary }}
                                      >
                                        {appearanceMode === 'system'
                                          ? `System Default · ${systemIsDark ? 'Dark active' : 'Light active'}`
                                          : isDark
                                          ? `${currentTheme.name} active`
                                          : `${currentTheme.name} active`}
                                      </span>
                                    </div>
                                  </div>

                                  <SlidingPillGroup
                                    activeId={appearanceMode}
                                    className="grid grid-cols-3 gap-1 p-1 rounded-full"
                                    style={{ backgroundColor: palette.searchBg }}
                                    pillClassName="rounded-full"
                                    pillStyle={{
                                      backgroundColor: isDark ? '#FFFFFF' : '#111113',
                                      boxShadow: isDark
                                        ? '0 4px 12px rgba(0,0,0,0.45)'
                                        : '0 4px 12px rgba(17,17,19,0.22)',
                                    }}
                                  >
                                    {(
                                      [
                                        { id: 'dark', label: 'Dark', icon: Moon },
                                        { id: 'light', label: 'Light', icon: Sun },
                                        { id: 'system', label: 'System', icon: MonitorSmartphone },
                                      ] as const
                                    ).map((opt) => {
                                      const Icon = opt.icon;
                                      const active = appearanceMode === opt.id;
                                      return (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          data-pill-id={opt.id}
                                          onClick={() => setAppearanceMode(opt.id)}
                                          className="relative z-10 inline-flex items-center justify-center gap-1.5 py-2 rounded-full text-xs font-semibold transition-colors duration-200 active:scale-95"
                                          style={{
                                            color: active
                                              ? isDark
                                                ? '#050505'
                                                : '#FFFFFF'
                                              : palette.textSecondary,
                                          }}
                                        >
                                          <Icon className="w-3.5 h-3.5" />
                                          {opt.label}
                                        </button>
                                      );
                                    })}
                                  </SlidingPillGroup>
                                </div>

                                <RowDivider />

                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenSync();
                                    playSound('click');
                                  }}
                                  className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left active:opacity-75 transition-opacity"
                                >
                                  <span
                                    className="w-7 h-7 flex items-center justify-center shrink-0"
                                    style={{ color: '#3b82f6' }}
                                  >
                                    <Cloud className="w-[19px] h-[19px]" />
                                  </span>
                                  <span
                                    className="flex-1 text-[15px] font-medium"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    Cloud Sync
                                  </span>
                                  <span className="text-[13px]" style={{ color: palette.textSecondary }}>
                                    {sync.status === 'synced' ? 'Active' : sync.status === 'offline' ? 'Offline' : 'Off'}
                                  </span>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                </button>

                                <RowDivider />

                                <div
                                  onClick={() => void handleToggleReminders()}
                                  className="w-full flex items-center gap-3.5 px-4 py-3.5 cursor-pointer select-none"
                                >
                                  <span
                                    className="w-7 h-7 flex items-center justify-center shrink-0"
                                    style={{ color: '#0ea5e9' }}
                                  >
                                    <Bell className="w-[19px] h-[19px]" />
                                  </span>
                                  <span
                                    className="flex-1 text-[15px] font-medium"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    Reminders
                                  </span>
                                  <ToggleSwitch
                                    checked={preferences.remindersEnabled}
                                    onChange={() => void handleToggleReminders()}
                                    label="Toggle browser reminders"
                                    isDark={isDark}
                                  />
                                </div>
                                {reminderStatus && (
                                  <p
                                    className="text-[11px] px-4 pb-3 pl-[54px] -mt-1"
                                    style={{ color: palette.textSecondary }}
                                  >
                                    {reminderStatus}
                                  </p>
                                )}
                              </div>

                              {/* Group 2: Appearance, Display & Sound */}
                              <div
                                className="rounded-[26px] overflow-hidden transition-colors duration-500 ease-out"
                                style={{ backgroundColor: palette.card }}
                              >
                                <button
                                  type="button"
                                  onClick={() => navigateSub('themes')}
                                  className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left active:opacity-75 transition-opacity"
                                >
                                  <span
                                    className="w-7 h-7 flex items-center justify-center shrink-0"
                                    style={{ color: '#f97316' }}
                                  >
                                    <Palette className="w-[19px] h-[19px]" />
                                  </span>
                                  <span
                                    className="flex-1 text-[15px] font-medium"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    Themes & Glass Style
                                  </span>
                                  <span className="text-[13px] truncate max-w-[95px]" style={{ color: palette.textSecondary }}>
                                    {currentTheme.name}
                                  </span>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                </button>

                                <RowDivider />

                                <button
                                  type="button"
                                  onClick={() => navigateSub('display')}
                                  className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left active:opacity-75 transition-opacity"
                                >
                                  <span
                                    className="w-7 h-7 flex items-center justify-center shrink-0"
                                    style={{ color: '#eab308' }}
                                  >
                                    <Sparkles className="w-[19px] h-[19px]" />
                                  </span>
                                  <span
                                    className="flex-1 text-[15px] font-medium"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    Display & density
                                  </span>
                                  <span className="text-[13px] capitalize" style={{ color: palette.textSecondary }}>
                                    {preferences.density}
                                  </span>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                </button>

                                <RowDivider />

                                <button
                                  type="button"
                                  onClick={() => navigateSub('sound')}
                                  className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left active:opacity-75 transition-opacity"
                                >
                                  <span
                                    className="w-7 h-7 flex items-center justify-center shrink-0"
                                    style={{ color: '#22c55e' }}
                                  >
                                    <Volume2 className="w-[19px] h-[19px]" />
                                  </span>
                                  <span
                                    className="flex-1 text-[15px] font-medium"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    Sound & vibration
                                  </span>
                                  <span className="text-[13px]" style={{ color: palette.textSecondary }}>
                                    {preferences.soundEnabled ? 'On' : 'Off'}
                                  </span>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                </button>
                              </div>

                              {/* Group 3: Productivity & Data */}
                              <div
                                className="rounded-[26px] overflow-hidden transition-colors duration-500 ease-out"
                                style={{ backgroundColor: palette.card }}
                              >
                                <button
                                  type="button"
                                  onClick={() => navigateSub('analytics')}
                                  className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left active:opacity-75 transition-opacity"
                                >
                                  <span
                                    className="w-7 h-7 flex items-center justify-center shrink-0"
                                    style={{ color: '#10b981' }}
                                  >
                                    <BarChart3 className="w-[19px] h-[19px]" />
                                  </span>
                                  <span
                                    className="flex-1 text-[15px] font-medium"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    Productivity Analytics
                                  </span>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                </button>

                                <RowDivider />

                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenShortcuts();
                                    playSound('click');
                                  }}
                                  className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left active:opacity-75 transition-opacity"
                                >
                                  <span
                                    className="w-7 h-7 flex items-center justify-center shrink-0"
                                    style={{ color: '#14b8a6' }}
                                  >
                                    <Keyboard className="w-[19px] h-[19px]" />
                                  </span>
                                  <span
                                    className="flex-1 text-[15px] font-medium"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    Keyboard shortcuts
                                  </span>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                </button>

                                <RowDivider />

                                <button
                                  type="button"
                                  onClick={() => navigateSub('backups')}
                                  className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left active:opacity-75 transition-opacity"
                                >
                                  <span
                                    className="w-7 h-7 flex items-center justify-center shrink-0"
                                    style={{ color: '#8b5cf6' }}
                                  >
                                    <HardDrive className="w-[19px] h-[19px]" />
                                  </span>
                                  <span
                                    className="flex-1 text-[15px] font-medium"
                                    style={{ color: palette.textPrimary }}
                                  >
                                    Local backups
                                  </span>
                                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                </button>

                                {!isInstalled && (isInstallable || isIOS) && (
                                  <>
                                    <RowDivider />
                                    <button
                                      type="button"
                                      onClick={() => (isIOS ? setShowIOSGuide((v) => !v) : void install())}
                                      className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left active:opacity-75 transition-opacity"
                                    >
                                      <span
                                        className="w-7 h-7 flex items-center justify-center shrink-0"
                                        style={{ color: '#ec4899' }}
                                      >
                                        <Smartphone className="w-[19px] h-[19px]" />
                                      </span>
                                      <span
                                        className="flex-1 text-[15px] font-medium"
                                        style={{ color: palette.textPrimary }}
                                      >
                                        Install ACE App
                                      </span>
                                      <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                                    </button>
                                    {showIOSGuide && (
                                      <p
                                        className="text-xs px-4 pb-3 pl-[54px] -mt-1"
                                        style={{ color: palette.textSecondary }}
                                      >
                                        Tap Share in Safari, then choose Add to Home Screen.
                                      </p>
                                    )}
                                  </>
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  /* Animated Sub-Pages */
                  <motion.div
                    key={subPage}
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 24 }}
                    transition={{ type: 'spring', stiffness: 440, damping: 36 }}
                    className="flex-1 flex flex-col min-h-0"
                  >
                    <div
                      className="flex items-center justify-between px-4 py-4 shrink-0 transition-colors duration-500 ease-out"
                      style={{ backgroundColor: palette.bg }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSubPage('root');
                          playSound('click');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 h-9 rounded-full glass-btn text-[14px] font-medium"
                        style={{ color: palette.textPrimary }}
                      >
                        <ChevronLeft className="w-4 h-4" />
                        Back
                      </button>
                      <h3 className="text-[15px] font-semibold" style={{ color: palette.textPrimary }}>
                        {subPage === 'analytics'
                          ? 'Productivity Analytics'
                          : subPage === 'themes'
                          ? 'Themes & Glass Style'
                          : subPage === 'display'
                          ? 'Display & density'
                          : subPage === 'sound'
                          ? 'Sound & vibration'
                          : 'Local backups'}
                      </h3>
                      <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close settings"
                        className="w-9 h-9 rounded-full glass-btn flex items-center justify-center"
                        style={{ color: palette.textPrimary }}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto px-4 pb-10 space-y-4">
                      {subPage === 'themes' && (
                        <>
                          {/* Dark / Light / System Default Switcher */}
                          <div className="rounded-[26px] p-4 space-y-3 transition-colors duration-500" style={{ backgroundColor: palette.card }}>
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-medium" style={{ color: palette.textSecondary }}>
                                Appearance
                              </p>
                              <span className="text-[11px]" style={{ color: palette.textMuted }}>
                                {appearanceMode === 'system'
                                  ? `System Default (${systemIsDark ? 'Dark' : 'Light'})`
                                  : appearanceMode === 'dark'
                                  ? 'Always Dark'
                                  : 'Always Light'}
                              </span>
                            </div>
                            <SlidingPillGroup
                              activeId={appearanceMode}
                              className="grid grid-cols-3 gap-1 p-1 rounded-full"
                              style={{ backgroundColor: palette.searchBg }}
                              pillClassName="rounded-full"
                              pillStyle={{
                                backgroundColor: isDark ? '#FFFFFF' : '#111113',
                                boxShadow: isDark
                                  ? '0 4px 12px rgba(0,0,0,0.45)'
                                  : '0 4px 12px rgba(17,17,19,0.22)',
                              }}
                            >
                              {(
                                [
                                  { id: 'dark', label: 'Dark', icon: Moon },
                                  { id: 'light', label: 'Light', icon: Sun },
                                  { id: 'system', label: 'System', icon: MonitorSmartphone },
                                ] as const
                              ).map((opt) => {
                                const Icon = opt.icon;
                                const active = appearanceMode === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    data-pill-id={opt.id}
                                    onClick={() => setAppearanceMode(opt.id)}
                                    className="relative z-10 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-full text-xs font-semibold transition-colors duration-200 active:scale-95"
                                    style={{
                                      color: active
                                        ? isDark
                                          ? '#050505'
                                          : '#FFFFFF'
                                        : palette.textSecondary,
                                    }}
                                  >
                                    <Icon className="w-3.5 h-3.5" />
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </SlidingPillGroup>
                          </div>

                          {/* 6 Glass Finishes */}
                          <div className="rounded-[26px] p-4 space-y-3 transition-colors duration-500" style={{ backgroundColor: palette.card }}>
                            <p className="text-xs font-medium" style={{ color: palette.textSecondary }}>
                              Glass finishes
                            </p>
                            <SlidingPillGroup
                              activeId={resolvedThemeId}
                              className="grid grid-cols-2 gap-2.5"
                              pillClassName="rounded-2xl"
                              pillStyle={{
                                boxShadow: `inset 0 0 0 2px ${palette.textPrimary}, 0 6px 18px rgba(0,0,0,0.22)`,
                              }}
                            >
                              {THEMES.map((theme) => {
                                const active = resolvedThemeId === theme.id;
                                return (
                                  <button
                                    key={theme.id}
                                    type="button"
                                    data-pill-id={theme.id}
                                    onClick={() => {
                                      onUpdate({
                                        themeId: theme.id as ThemeId,
                                        appearanceMode: theme.mode,
                                      });
                                      playSound('theme');
                                      triggerHaptic('select');
                                    }}
                                    className="relative z-10 p-3 rounded-2xl text-left transition-transform active:scale-[0.97]"
                                    style={{
                                      backgroundColor: palette.searchBg,
                                    }}
                                  >
                                    <div className="flex items-center justify-between mb-2">
                                      <div className="flex -space-x-1">
                                        {theme.swatches.map((hex, idx) => (
                                          <span
                                            key={idx}
                                            className="w-4 h-4 rounded-full border border-black/15 dark:border-white/25"
                                            style={{ backgroundColor: hex }}
                                          />
                                        ))}
                                      </div>
                                      {active && (
                                        <Check
                                          className="w-3.5 h-3.5"
                                          style={{ color: palette.textPrimary }}
                                          strokeWidth={2.5}
                                        />
                                      )}
                                    </div>
                                    <p className="text-xs font-semibold truncate" style={{ color: palette.textPrimary }}>
                                      {theme.name}
                                    </p>
                                    <p className="text-[11px] mt-0.5 truncate" style={{ color: palette.textSecondary }}>
                                      {theme.mode === 'dark' ? 'Dark glass' : 'Light glass'}
                                    </p>
                                  </button>
                                );
                              })}
                            </SlidingPillGroup>
                          </div>

                          {/* Glass Refraction */}
                          <div className="rounded-[26px] p-4 space-y-3 transition-colors duration-500 ease-out" style={{ backgroundColor: palette.card }}>
                            <p className="text-xs font-medium" style={{ color: palette.textSecondary }}>
                              Glass refraction intensity
                            </p>
                            <SlidingPillGroup
                              activeId={preferences.glassIntensity}
                              className="grid grid-cols-3 gap-1 p-1 rounded-full"
                              style={{ backgroundColor: palette.searchBg }}
                              pillClassName="rounded-full"
                              pillStyle={{
                                backgroundColor: palette.card,
                                boxShadow: isDark
                                  ? 'inset 0 1px 0 rgba(255,255,255,0.16), 0 4px 10px rgba(0,0,0,0.35)'
                                  : '0 3px 10px rgba(17,17,19,0.12)',
                              }}
                            >
                              {(['subtle', 'balanced', 'ultra'] as const).map((level) => {
                                const active = preferences.glassIntensity === level;
                                return (
                                  <button
                                    key={level}
                                    type="button"
                                    data-pill-id={level}
                                    onClick={() => {
                                      onUpdate({ glassIntensity: level });
                                      playSound('click');
                                      triggerHaptic('select');
                                    }}
                                    className="relative z-10 py-2 rounded-full text-xs font-semibold capitalize transition-colors duration-200 active:scale-95"
                                    style={{
                                      color: active ? palette.textPrimary : palette.textSecondary,
                                    }}
                                  >
                                    {level}
                                  </button>
                                );
                              })}
                            </SlidingPillGroup>
                          </div>
                        </>
                      )}

                      {subPage === 'display' && (
                        <>
                          <div className="rounded-[26px] p-4 space-y-3 transition-colors duration-500 ease-out" style={{ backgroundColor: palette.card }}>
                            <p className="text-xs font-medium" style={{ color: palette.textSecondary }}>
                              Task row density
                            </p>
                            <SlidingPillGroup
                              activeId={preferences.density}
                              className="grid grid-cols-2 gap-1.5 p-1 rounded-full"
                              style={{ backgroundColor: palette.searchBg }}
                              pillClassName="rounded-full"
                              pillStyle={{
                                backgroundColor: palette.card,
                                boxShadow: isDark
                                  ? 'inset 0 1px 0 rgba(255,255,255,0.16), 0 4px 10px rgba(0,0,0,0.35)'
                                  : '0 3px 10px rgba(17,17,19,0.12)',
                              }}
                            >
                              {([
                                { id: 'comfortable', label: 'Comfortable' },
                                { id: 'compact', label: 'Compact' },
                              ] as Array<{ id: RowDensity; label: string }>).map((opt) => {
                                const active = preferences.density === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    data-pill-id={opt.id}
                                    onClick={() => {
                                      onUpdate({ density: opt.id });
                                      playSound('click');
                                      triggerHaptic('select');
                                    }}
                                    className="relative z-10 py-2.5 rounded-full text-xs font-semibold transition-colors duration-200 active:scale-95"
                                    style={{
                                      color: active ? palette.textPrimary : palette.textSecondary,
                                    }}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </SlidingPillGroup>
                          </div>

                          <div className="rounded-[26px] overflow-hidden transition-colors duration-500 ease-out" style={{ backgroundColor: palette.card }}>
                            <div
                              onClick={() => onUpdate({ reducedMotion: !preferences.reducedMotion })}
                              className="flex items-center justify-between gap-4 px-4 py-4 cursor-pointer"
                            >
                              <div>
                                <p className="text-[15px] font-medium" style={{ color: palette.textPrimary }}>
                                  Reduce motion
                                </p>
                                <p className="text-xs mt-0.5" style={{ color: palette.textSecondary }}>
                                  Pause ambient glass drift for battery savings
                                </p>
                              </div>
                              <ToggleSwitch
                                checked={preferences.reducedMotion}
                                onChange={() => onUpdate({ reducedMotion: !preferences.reducedMotion })}
                                label="Reduce motion"
                                isDark={isDark}
                              />
                            </div>
                          </div>
                        </>
                      )}

                      {subPage === 'sound' && (
                        <>
                          <div className="rounded-[26px] overflow-hidden transition-colors duration-500 ease-out" style={{ backgroundColor: palette.card }}>
                            <div className="flex items-center justify-between gap-3 px-4 py-4">
                              <div className="flex items-center gap-3 min-w-0">
                                <Volume2 className="w-5 h-5 shrink-0" style={{ color: '#22c55e' }} />
                                <div className="min-w-0">
                                  <p className="text-[15px] font-medium" style={{ color: palette.textPrimary }}>
                                    Sound effects
                                  </p>
                                  <p className="text-xs truncate" style={{ color: palette.textSecondary }}>
                                    Crystalline feedback on actions
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => playSound('complete')}
                                  className="text-xs px-3 py-1 rounded-full glass-btn font-medium"
                                  style={{ color: palette.textPrimary }}
                                >
                                  Test
                                </button>
                                <ToggleSwitch
                                  checked={preferences.soundEnabled}
                                  onChange={() => onUpdate({ soundEnabled: !preferences.soundEnabled })}
                                  label="Toggle sound effects"
                                  isDark={isDark}
                                />
                              </div>
                            </div>

                            <RowDivider />

                            <div className="flex items-center justify-between gap-3 px-4 py-4">
                              <div className="flex items-center gap-3 min-w-0">
                                <Vibrate className="w-5 h-5 shrink-0" style={{ color: '#f97316' }} />
                                <div className="min-w-0">
                                  <p className="text-[15px] font-medium" style={{ color: palette.textPrimary }}>
                                    Haptic feedback
                                  </p>
                                  <p className="text-xs truncate" style={{ color: palette.textSecondary }}>
                                    {hapticsAvailable ? 'Tactile pulses active' : 'Supported on Android'}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => triggerHaptic('complete')}
                                  className="text-xs px-3 py-1 rounded-full glass-btn font-medium"
                                  style={{ color: palette.textPrimary }}
                                >
                                  Test
                                </button>
                                <ToggleSwitch
                                  checked={preferences.hapticsEnabled}
                                  onChange={() => onUpdate({ hapticsEnabled: !preferences.hapticsEnabled })}
                                  label="Toggle haptic feedback"
                                  isDark={isDark}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="rounded-[26px] p-4 transition-colors duration-500 ease-out" style={{ backgroundColor: palette.card }}>
                            <p className="text-xs leading-relaxed" style={{ color: palette.textSecondary }}>
                              Browser reminders status:{' '}
                              <span style={{ color: palette.textPrimary }}>
                                {notificationPermission === 'granted'
                                  ? 'Allowed'
                                  : notificationPermission === 'denied'
                                  ? 'Blocked (in-app alerts active)'
                                  : notificationPermission === 'unsupported'
                                  ? 'In-app alerts only'
                                  : 'Ask when enabled'}
                              </span>
                            </p>
                          </div>
                        </>
                      )}

                      {subPage === 'backups' && (
                        <div className="space-y-3">
                          <div className="rounded-[26px] p-4 space-y-2.5 transition-colors duration-500 ease-out" style={{ backgroundColor: palette.card }}>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-[13px] font-medium" style={{ color: palette.textPrimary }}>
                                Import mode
                              </span>
                              <SlidingPillGroup
                                activeId={importMode}
                                className="inline-flex items-center p-1 rounded-full shrink-0"
                                style={{
                                  backgroundColor: isDark
                                    ? 'rgba(255,255,255,0.08)'
                                    : 'rgba(17,17,19,0.07)',
                                }}
                                pillClassName="rounded-full shadow-sm"
                                pillStyle={{
                                  backgroundColor: isDark ? '#FFFFFF' : '#111113',
                                }}
                                aria-label="Import backup mode"
                              >
                                {(['merge', 'replace'] as const).map((modeOption) => {
                                  const active = importMode === modeOption;
                                  return (
                                    <button
                                      key={modeOption}
                                      type="button"
                                      data-pill-id={modeOption}
                                      onClick={() => {
                                        setImportMode(modeOption);
                                        playSound('click');
                                        triggerHaptic('select');
                                      }}
                                      className="relative z-10 px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap"
                                      style={{
                                        color: active
                                          ? isDark
                                            ? '#111113'
                                            : '#FFFFFF'
                                          : palette.textSecondary,
                                      }}
                                    >
                                      {modeOption === 'merge' ? 'Merge' : 'Replace'}
                                    </button>
                                  );
                                })}
                              </SlidingPillGroup>
                            </div>
                            <p className="text-xs leading-relaxed" style={{ color: palette.textSecondary }}>
                              {importMode === 'merge'
                                ? 'Keeps your current tasks and safely adds or updates items from the JSON backup.'
                                : 'Replaces your current local task list with the contents of the JSON backup.'}
                            </p>
                          </div>

                          <div className="rounded-[26px] overflow-hidden transition-colors duration-500 ease-out" style={{ backgroundColor: palette.card }}>
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  exportSummaryPdf({
                                    tasks,
                                    categories,
                                    completionLog,
                                    focusLog,
                                    rangeDays: 30,
                                  });
                                  playSound('complete');
                                  triggerHaptic('complete');
                                  setPdfExported(true);
                                  window.setTimeout(() => setPdfExported(false), 2000);
                                } catch {
                                  playSound('click');
                                }
                              }}
                              className="w-full flex items-center gap-3.5 px-4 py-4 text-left active:opacity-75"
                            >
                              {pdfExported ? (
                                <Check className="w-5 h-5 shrink-0" style={{ color: '#10b981' }} />
                              ) : (
                                <FileDown className="w-5 h-5 shrink-0" style={{ color: '#ef4444' }} />
                              )}
                              <div className="flex-1 min-w-0">
                                <p className="text-[15px] font-medium" style={{ color: palette.textPrimary }}>
                                  {pdfExported ? 'PDF Summary Downloaded' : 'Export PDF Summary Report'}
                                </p>
                                <p className="text-xs" style={{ color: palette.textSecondary }}>
                                  Formatted 30-day report with charts, streaks & tasks
                                </p>
                              </div>
                              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                            </button>

                            <RowDivider />

                            <button
                              type="button"
                              onClick={onExportJSON}
                              className="w-full flex items-center gap-3.5 px-4 py-4 text-left active:opacity-75"
                            >
                              <Download className="w-5 h-5 shrink-0" style={{ color: '#8b5cf6' }} />
                              <div className="flex-1 min-w-0">
                                <p className="text-[15px] font-medium" style={{ color: palette.textPrimary }}>
                                  Export JSON Backup
                                </p>
                                <p className="text-xs" style={{ color: palette.textSecondary }}>
                                  Full versioned backup with subtasks, tags & schedules
                                </p>
                              </div>
                              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                            </button>

                            <RowDivider />

                            <button
                              type="button"
                              onClick={onExportCSV}
                              className="w-full flex items-center gap-3.5 px-4 py-4 text-left active:opacity-75"
                            >
                              <Download className="w-5 h-5 shrink-0" style={{ color: '#3b82f6' }} />
                              <div className="flex-1 min-w-0">
                                <p className="text-[15px] font-medium" style={{ color: palette.textPrimary }}>
                                  Export CSV
                                </p>
                                <p className="text-xs" style={{ color: palette.textSecondary }}>
                                  Spreadsheet-ready task list
                                </p>
                              </div>
                              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                            </button>

                            <RowDivider />

                            <button
                              type="button"
                              onClick={() => fileRef.current?.click()}
                              className="w-full flex items-center gap-3.5 px-4 py-4 text-left active:opacity-75"
                            >
                              <Upload className="w-5 h-5 shrink-0" style={{ color: '#22c55e' }} />
                              <div className="flex-1 min-w-0">
                                <p className="text-[15px] font-medium" style={{ color: palette.textPrimary }}>
                                  Import JSON ({importMode === 'merge' ? 'Merge' : 'Replace'})
                                </p>
                                <p className="text-xs" style={{ color: palette.textSecondary }}>
                                  Validate and restore tasks from a JSON backup file
                                </p>
                              </div>
                              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                            </button>
                            <input
                              ref={fileRef}
                              type="file"
                              accept="application/json,.json"
                              onChange={handleFileChange}
                              className="hidden"
                            />
                          </div>

                          {importMsg && (
                            <p
                              className="text-xs px-2 font-medium"
                              style={{ color: importMsg.ok ? '#22c55e' : '#ef4444' }}
                            >
                              {importMsg.text}
                            </p>
                          )}

                          <div
                            className="rounded-[26px] overflow-hidden transition-colors duration-500 ease-out"
                            style={{ backgroundColor: palette.card }}
                          >
                            {!confirmClear ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmClear(true);
                                  playSound('click');
                                  triggerHaptic('select');
                                }}
                                className="w-full flex items-center gap-3.5 px-4 py-4 text-left active:opacity-75"
                              >
                                <Trash2 className="w-5 h-5 shrink-0" style={{ color: '#ef4444' }} />
                                <div className="flex-1 min-w-0">
                                  <p className="text-[15px] font-medium" style={{ color: '#ef4444' }}>
                                    Clear All Data
                                  </p>
                                  <p className="text-xs" style={{ color: palette.textSecondary }}>
                                    Wipe all local tasks, plans & settings to start fresh
                                  </p>
                                </div>
                                <ChevronRight className="w-4 h-4 shrink-0" style={{ color: palette.textMuted }} />
                              </button>
                            ) : (
                              <div className="p-4 space-y-3">
                                <div className="flex items-start gap-3">
                                  <Trash2 className="w-5 h-5 shrink-0 mt-0.5" style={{ color: '#ef4444' }} />
                                  <div className="space-y-1 min-w-0">
                                    <p className="text-[14px] font-semibold" style={{ color: '#ef4444' }}>
                                      Clear all local data & refresh?
                                    </p>
                                    <p className="text-xs leading-relaxed" style={{ color: palette.textSecondary }}>
                                      This permanently removes all local tasks, categories, daily plans, Pomodoro history, saved filters, attachments, and settings on this device and reloads ACE fresh.
                                      {sync.spaceId ? ' Your Cloud Sync space will simply be disconnected from this device.' : ''}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    disabled={clearingAll}
                                    onClick={() => {
                                      setConfirmClear(false);
                                      playSound('click');
                                      triggerHaptic('tap');
                                    }}
                                    className="flex-1 py-2.5 rounded-2xl text-xs font-semibold transition-opacity active:opacity-75 disabled:opacity-50"
                                    style={{
                                      backgroundColor: isDark
                                        ? 'rgba(255,255,255,0.09)'
                                        : 'rgba(17,17,19,0.07)',
                                      color: palette.textPrimary,
                                    }}
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={clearingAll}
                                    onClick={async () => {
                                      setClearingAll(true);
                                      playSound('delete');
                                      triggerHaptic('delete');
                                      await onClearAllData();
                                    }}
                                    className="flex-1 py-2.5 rounded-2xl text-xs font-semibold text-white transition-opacity active:opacity-80 disabled:opacity-60"
                                    style={{ backgroundColor: '#ef4444' }}
                                  >
                                    {clearingAll ? 'Clearing...' : 'Yes, Clear & Refresh'}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="rounded-[26px] p-4 flex items-start gap-3 transition-colors duration-500 ease-out" style={{ backgroundColor: palette.card }}>
                            <RotateCcw className="w-4 h-4 shrink-0 mt-0.5" style={{ color: palette.textMuted }} />
                            <div className="space-y-1 min-w-0">
                              <p className="text-xs font-medium" style={{ color: palette.textPrimary }}>
                                Storage protection:{' '}
                                {storageStatus === 'blocked'
                                  ? 'Blocked / Private mode'
                                  : storageStatus === 'quota_exceeded'
                                  ? 'Storage quota full'
                                  : persistentStatus === 'persisted'
                                  ? 'Persistent (protected from browser eviction)'
                                  : 'Saved locally (auto-synced across tabs)'}
                              </p>
                              <p className="text-xs leading-relaxed" style={{ color: palette.textSecondary }}>
                                {storageStatus === 'available'
                                  ? 'Tasks are saved locally with schema versioning and cross-tab sync, even offline.'
                                  : 'Your browser is limiting local storage. Export a JSON backup regularly so your tasks stay safe.'}
                              </p>
                              {corruptBackupKeys.length > 0 && (
                                <p className="text-xs leading-relaxed pt-1" style={{ color: '#f59e0b' }}>
                                  A recovery snapshot was saved automatically in local storage ({corruptBackupKeys.join(', ')}) after an unreadable record was detected.
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {subPage === 'analytics' && (
                        <div
                          className="rounded-[26px] p-4 transition-colors duration-500 ease-out"
                          style={{ backgroundColor: palette.card }}
                        >
                          <ProductivityAnalytics
                            tasks={tasks}
                            categories={categories}
                            completionLog={completionLog}
                            focusLog={focusLog}
                            collapsible={false}
                            defaultExpanded
                            compact
                          />
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
