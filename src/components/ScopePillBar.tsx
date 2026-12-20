import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { FilterScope } from '../types';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import { LIQUID_PILL_SPRING } from './SlidingPillGroup';

interface ScopeItem {
  id: FilterScope;
  label: string;
}

interface ScopePillBarProps {
  items: ScopeItem[];
  activeId: FilterScope;
  isDarkMode: boolean;
  onSelect: (id: FilterScope) => void;
}

export const ScopePillBar: React.FC<ScopePillBarProps> = ({
  items,
  activeId,
  isDarkMode,
  onSelect,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const positionedRef = useRef(false);
  const prevLeftRef = useRef(0);
  const stretchTimerRef = useRef<number | null>(null);
  const [stretch, setStretch] = useState<{ sx: number; sy: number }>({ sx: 1, sy: 1 });
  const [pill, setPill] = useState<{ left: number; width: number; ready: boolean; visible: boolean }>({
    left: 0,
    width: 0,
    ready: false,
    visible: false,
  });

  const measure = useCallback(
    (shouldScroll = false) => {
      const btn = btnRefs.current[activeId];
      if (!btn) {
        setPill((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const nextLeft = btn.offsetLeft;
      const nextWidth = btn.offsetWidth;
      if (!positionedRef.current) {
        positionedRef.current = true;
        prevLeftRef.current = nextLeft;
        setPill({ left: nextLeft, width: nextWidth, ready: false, visible: true });
        requestAnimationFrame(() => {
          setPill((prev) => (prev.ready ? prev : { ...prev, ready: true }));
        });
      } else {
        const deltaX = Math.abs(nextLeft - prevLeftRef.current);
        prevLeftRef.current = nextLeft;
        if (deltaX > 10) {
          const sx = Math.min(1.18, 1 + deltaX / 400);
          const sy = 1 / Math.sqrt(sx);
          setStretch({ sx, sy });
          if (stretchTimerRef.current !== null) clearTimeout(stretchTimerRef.current);
          stretchTimerRef.current = window.setTimeout(() => {
            setStretch({ sx: 1, sy: 1 });
          }, 125);
        }
        setPill({ left: nextLeft, width: nextWidth, ready: true, visible: true });
      }

      if (shouldScroll && trackRef.current) {
        const scrollParent = trackRef.current.parentElement;
        if (scrollParent && scrollParent.scrollWidth > scrollParent.clientWidth) {
          const btnLeft = btn.offsetLeft;
          const btnRight = btnLeft + btn.offsetWidth;
          const currentLeft = scrollParent.scrollLeft;
          const visibleWidth = scrollParent.clientWidth;
          if (btnLeft < currentLeft) {
            scrollParent.scrollTo({ left: Math.max(0, btnLeft - 16), behavior: 'smooth' });
          } else if (btnRight > currentLeft + visibleWidth) {
            scrollParent.scrollTo({ left: btnRight - visibleWidth + 16, behavior: 'smooth' });
          }
        }
      }
    },
    [activeId]
  );

  // Measure synchronously before paint so initial mount never animates from x=0
  useLayoutEffect(() => {
    measure(false);
  }, [measure, items.length]);

  // Keep pill aligned on window resize / font load / orientation change
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const ro = new ResizeObserver(() => measure(false));
    const onResize = () => measure(false);
    ro.observe(track);
    window.addEventListener('resize', onResize);
    return () => {
      if (stretchTimerRef.current !== null) clearTimeout(stretchTimerRef.current);
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [measure]);

  return (
    <div className="overflow-x-auto no-scrollbar -mx-4 px-4">
      <div
        ref={trackRef}
        role="tablist"
        aria-label="Task scopes"
        className="relative inline-flex items-center p-1 rounded-full border specular-surface"
        style={{
          backgroundColor: isDarkMode ? 'rgba(20, 20, 22, 0.78)' : 'rgba(255, 255, 255, 0.80)',
          backdropFilter: 'blur(22px) saturate(160%)',
          WebkitBackdropFilter: 'blur(22px) saturate(160%)',
          borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.11)' : 'rgba(17, 17, 19, 0.08)',
          boxShadow: isDarkMode
            ? 'inset 0 1px 0 rgba(255, 255, 255, 0.14)'
            : 'inset 0 1px 0 rgba(255, 255, 255, 0.94)',
        }}
      >
        {/* Permanently mounted GPU-accelerated gliding droplet pill */}
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={{
            x: pill.left,
            width: pill.width,
            opacity: pill.visible ? 1 : 0,
            scaleX: pill.visible ? stretch.sx : 0.9,
            scaleY: pill.visible ? stretch.sy : 0.9,
          }}
          transition={
            pill.ready
              ? {
                  x: LIQUID_PILL_SPRING,
                  width: LIQUID_PILL_SPRING,
                  scaleX: { type: 'spring', stiffness: 460, damping: 24, mass: 0.65 },
                  scaleY: { type: 'spring', stiffness: 460, damping: 24, mass: 0.65 },
                  opacity: { duration: 0.16, ease: 'easeOut' },
                }
              : { duration: 0 }
          }
          className="pointer-events-none absolute left-0 top-1 bottom-1 rounded-full will-change-transform"
          style={{
            backgroundColor: 'var(--accent)',
            boxShadow: isDarkMode
              ? '0 4px 14px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.65)'
              : '0 4px 12px rgba(17, 17, 19, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.25)',
          }}
        />

        {items.map((item) => {
          const active = activeId === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                btnRefs.current[item.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                onSelect(item.id);
                playSound('click');
                triggerHaptic('select');
              }}
              className="relative z-10 px-3.5 h-8 rounded-full text-[12.5px] font-semibold whitespace-nowrap shrink-0 select-none transition-colors duration-200 active:scale-95"
              style={{
                color: active
                  ? 'var(--accent-contrast)'
                  : isDarkMode
                  ? 'rgba(255, 255, 255, 0.62)'
                  : 'rgba(17, 17, 19, 0.56)',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
