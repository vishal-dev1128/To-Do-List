import { useCallback, useRef } from 'react';
import type React from 'react';

/**
 * Updates --mx and --my CSS variables directly via requestAnimationFrame
 * to deliver silky 120Hz specular glass refraction with zero React re-renders.
 */
export function useSpecular() {
  const rafRef = useRef<number | null>(null);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    const target = e.currentTarget;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const rect = target.getBoundingClientRect();
      target.style.setProperty('--mx', `${clientX - rect.left}px`);
      target.style.setProperty('--my', `${clientY - rect.top}px`);
      rafRef.current = null;
    });
  }, []);

  return { onPointerMove };
}
