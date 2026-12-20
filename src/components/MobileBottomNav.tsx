import React from 'react';
import { motion } from 'framer-motion';
import { CalendarRange, Home, LayoutGrid, Plus, Timer } from 'lucide-react';
import { FLOW_ELASTIC_SPRING } from '../lib/motion';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import type { ViewMode } from '../types';

interface MobileBottomNavProps {
  activeView: ViewMode;
  isOverlayOpen: boolean;
  isDarkMode: boolean;
  focusRunning: boolean;
  focusLabel: string | null;
  onSelectView: (mode: ViewMode) => void;
  onQuickAdd: () => void;
}

interface NavTabItem {
  id: ViewMode;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

const LEFT_TABS: NavTabItem[] = [
  { id: 'list', label: 'Home', icon: Home },
  { id: 'board', label: 'Board', icon: LayoutGrid },
];

const RIGHT_TABS: NavTabItem[] = [
  { id: 'calendar', label: 'Plan', icon: CalendarRange },
  { id: 'focus', label: 'Focus', icon: Timer },
];

const INDICATOR_SPRING = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 36,
  mass: 0.72,
};

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeView,
  isOverlayOpen,
  isDarkMode,
  focusRunning,
  focusLabel,
  onSelectView,
  onQuickAdd,
}) => {
  const renderTab = (item: NavTabItem) => {
    const Icon = item.icon;
    const isActive = !isOverlayOpen && activeView === item.id;
    const showLiveTimer = item.id === 'focus' && focusRunning && activeView !== 'focus';

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onSelectView(item.id);
          playSound('click');
          triggerHaptic('select');
        }}
        aria-label={item.label}
        aria-current={isActive ? 'page' : undefined}
        className="relative flex flex-col items-center justify-center h-[52px] min-w-0 flex-1 rounded-2xl select-none transition-transform duration-150 active:scale-[0.94] focus-visible:outline-2"
        style={{
          color: isActive
            ? isDarkMode
              ? '#FFFFFF'
              : '#111113'
            : isDarkMode
            ? 'rgba(255, 255, 255, 0.68)'
            : 'rgba(17, 17, 19, 0.62)',
        }}
      >
        <span className="relative flex items-center justify-center w-[46px] h-[28px] rounded-full">
          {isActive && (
            <motion.span
              layoutId="mobileNavActivePill"
              transition={INDICATOR_SPRING}
              aria-hidden="true"
              className="absolute inset-0 rounded-full will-change-transform"
              style={{
                backgroundColor: isDarkMode
                  ? 'rgba(255, 255, 255, 0.14)'
                  : 'rgba(17, 17, 19, 0.09)',
                boxShadow: isDarkMode
                  ? 'inset 0 1px 0 rgba(255, 255, 255, 0.22)'
                  : 'inset 0 1px 0 rgba(255, 255, 255, 0.72)',
              }}
            />
          )}
          <span className="relative z-10 flex items-center justify-center">
            <Icon className="w-[19px] h-[19px]" strokeWidth={isActive ? 2.3 : 1.85} />
          </span>
          {showLiveTimer && (
            <span
              className="absolute -top-0.5 right-1.5 w-2 h-2 rounded-full ring-2"
              style={{
                backgroundColor: '#10b981',
                ['--tw-ring-color' as string]: isDarkMode ? '#0c0c0e' : '#ffffff',
              }}
              aria-label="Focus timer running"
            />
          )}
        </span>

        <span
          className={`mt-0.5 text-[10.5px] leading-none tracking-[-0.01em] whitespace-nowrap ${
            isActive ? 'font-bold' : 'font-medium'
          }`}
        >
          {showLiveTimer && focusLabel ? (
            <span className="font-mono-num text-[10px]">{focusLabel}</span>
          ) : (
            item.label
          )}
        </span>
      </button>
    );
  };

  return (
    <motion.div
      initial={{ y: 20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={INDICATOR_SPRING}
      className="lg:hidden fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(10px,env(safe-area-inset-bottom))] pointer-events-none flex justify-center"
    >
      <nav
        aria-label="Primary navigation"
        className="pointer-events-auto relative w-full max-w-[404px] h-[62px] px-1.5 rounded-[26px] border grid grid-cols-[1fr_1fr_auto_1fr_1fr] items-center gap-0.5"
        style={{
          backgroundColor: isDarkMode
            ? 'rgba(13, 13, 15, 0.88)'
            : 'rgba(255, 255, 255, 0.90)',
          backdropFilter: 'blur(28px) saturate(180%)',
          WebkitBackdropFilter: 'blur(28px) saturate(180%)',
          borderColor: isDarkMode
            ? 'rgba(255, 255, 255, 0.14)'
            : 'rgba(17, 17, 19, 0.10)',
          boxShadow: isDarkMode
            ? 'inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 18px 42px -12px rgba(0, 0, 0, 0.78)'
            : 'inset 0 1px 0 rgba(255, 255, 255, 0.96), 0 16px 36px -12px rgba(17, 17, 19, 0.18)',
        }}
      >
        {LEFT_TABS.map(renderTab)}

        {/* Center Symmetric Quick Add Action */}
        <div className="flex items-center justify-center px-1.5">
          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.90, rotate: 90 }}
            transition={FLOW_ELASTIC_SPRING}
            onClick={() => {
              onQuickAdd();
              playSound('click');
              triggerHaptic('tap');
            }}
            aria-label="Add new task"
            className="w-[46px] h-[46px] rounded-[18px] flex items-center justify-center select-none focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-contrast)',
              boxShadow: isDarkMode
                ? '0 8px 20px -4px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.45)'
                : '0 8px 18px -4px rgba(17, 17, 19, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.28)',
            }}
          >
            <Plus className="w-[22px] h-[22px]" strokeWidth={2.5} />
          </motion.button>
        </div>

        {RIGHT_TABS.map(renderTab)}
      </nav>
    </motion.div>
  );
};
