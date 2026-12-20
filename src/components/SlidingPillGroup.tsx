import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FLOW_SPRING } from '../lib/motion';

export const LIQUID_PILL_SPRING = FLOW_SPRING;

interface SlidingPillGroupProps {
  activeId: string | number | null | undefined;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  pillClassName?: string;
  pillStyle?: React.CSSProperties;
  role?: React.AriaRole;
  'aria-label'?: string;
  scrollActiveIntoView?: boolean;
}

export const SlidingPillGroup: React.FC<SlidingPillGroupProps> = ({
  activeId,
  children,
  className = '',
  style,
  pillClassName = 'rounded-full',
  pillStyle,
  role,
  'aria-label': ariaLabel,
  scrollActiveIntoView = false,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const positionedRef = useRef(false);
  const prevLeftRef = useRef(0);
  const stretchTimerRef = useRef<number | null>(null);
  const [stretch, setStretch] = useState<{ sx: number; sy: number }>({ sx: 1, sy: 1 });
  const [pill, setPill] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    ready: boolean;
    visible: boolean;
  }>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    ready: false,
    visible: false,
  });

  const measure = useCallback(
    (shouldScroll = false) => {
      const track = trackRef.current;
      if (!track || activeId === null || activeId === undefined || activeId === '') {
        positionedRef.current = false;
        setPill((prev) => (prev.visible ? { ...prev, visible: false, ready: false } : prev));
        return;
      }

      const targetKey = String(activeId);
      const candidates = track.querySelectorAll<HTMLElement>('[data-pill-id]');
      let target: HTMLElement | null = null;
      for (let i = 0; i < candidates.length; i += 1) {
        if (candidates[i].getAttribute('data-pill-id') === targetKey) {
          target = candidates[i];
          break;
        }
      }

      if (!target || target.offsetWidth === 0 || target.offsetHeight === 0) {
        positionedRef.current = false;
        setPill((prev) => (prev.visible ? { ...prev, visible: false, ready: false } : prev));
        return;
      }

      let left = 0;
      let top = 0;
      let curr: HTMLElement | null = target;
      while (curr && curr !== track) {
        left += curr.offsetLeft;
        top += curr.offsetTop;
        curr = curr.offsetParent as HTMLElement | null;
      }

      const width = target.offsetWidth;
      const height = target.offsetHeight;

      if (!positionedRef.current) {
        positionedRef.current = true;
        prevLeftRef.current = left;
        setPill({ left, top, width, height, ready: false, visible: true });
        requestAnimationFrame(() => {
          setPill((prev) => (prev.ready ? prev : { ...prev, ready: true }));
        });
      } else {
        const deltaX = Math.abs(left - prevLeftRef.current);
        prevLeftRef.current = left;
        if (deltaX > 10) {
          const sx = Math.min(1.16, 1 + deltaX / 440);
          const sy = 1 / Math.sqrt(sx);
          setStretch({ sx, sy });
          if (stretchTimerRef.current !== null) clearTimeout(stretchTimerRef.current);
          stretchTimerRef.current = window.setTimeout(() => {
            setStretch({ sx: 1, sy: 1 });
          }, 125);
        }

        setPill((prev) => {
          if (
            prev.visible &&
            prev.ready &&
            prev.left === left &&
            prev.top === top &&
            prev.width === width &&
            prev.height === height
          ) {
            return prev;
          }
          return { left, top, width, height, ready: true, visible: true };
        });
      }

      if (shouldScroll && scrollActiveIntoView && target) {
        const scrollParent =
          (target.closest('.overflow-x-auto') as HTMLElement | null) ||
          (track.parentElement && track.parentElement.scrollWidth > track.parentElement.clientWidth
            ? track.parentElement
            : null);
        if (scrollParent) {
          const targetLeft = target.offsetLeft;
          const targetRight = targetLeft + target.offsetWidth;
          const currentLeft = scrollParent.scrollLeft;
          const visibleWidth = scrollParent.clientWidth;
          if (targetLeft < currentLeft) {
            scrollParent.scrollTo({ left: Math.max(0, targetLeft - 16), behavior: 'smooth' });
          } else if (targetRight > currentLeft + visibleWidth) {
            scrollParent.scrollTo({ left: targetRight - visibleWidth + 16, behavior: 'smooth' });
          }
        }
      }
    },
    [activeId, scrollActiveIntoView]
  );

  useLayoutEffect(() => {
    measure(false);
  }, [measure, children]);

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
    <div ref={trackRef} role={role} aria-label={ariaLabel} className={`relative ${className}`} style={style}>
      <motion.span
        aria-hidden="true"
        initial={false}
        animate={{
          x: pill.left,
          y: pill.top,
          width: pill.width,
          height: pill.height,
          opacity: pill.visible ? 1 : 0,
          scaleX: pill.visible ? stretch.sx : 0.92,
          scaleY: pill.visible ? stretch.sy : 0.92,
        }}
        transition={
          pill.ready
            ? {
                x: LIQUID_PILL_SPRING,
                y: LIQUID_PILL_SPRING,
                width: LIQUID_PILL_SPRING,
                height: LIQUID_PILL_SPRING,
                scaleX: { type: 'spring', stiffness: 460, damping: 24, mass: 0.65 },
                scaleY: { type: 'spring', stiffness: 460, damping: 24, mass: 0.65 },
                opacity: { duration: 0.16, ease: 'easeOut' },
              }
            : { duration: 0 }
        }
        className={`pointer-events-none absolute left-0 top-0 z-0 will-change-transform ${pillClassName}`}
        style={pillStyle}
      />
      {children}
    </div>
  );
};
