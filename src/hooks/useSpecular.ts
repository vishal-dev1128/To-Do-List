import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';

const INTERACTIVE_FLOW_SELECTOR = '.glass-btn, .glass-btn-accent, .luminous-tilt';
const LIGHT_SURFACE_SELECTOR = '.specular-surface, .glass-btn, .glass-btn-accent, .luminous-tilt';
const INTERACTIVE_TAP_SELECTOR =
  'button, a, [role="tab"], [role="switch"], [role="button"], .glass-btn, .glass-btn-accent, .luminous-tilt, .specular-surface';

const MAX_ACTIVE_TAP_ORBS = 6;
const glowDecayTimers = new WeakMap<HTMLElement, number>();

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clearGlowDecay(el: HTMLElement) {
  const existing = glowDecayTimers.get(el);
  if (existing !== undefined) {
    window.clearTimeout(existing);
    glowDecayTimers.delete(el);
  }
}

function applyLightVars(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  pressed: boolean,
  pressure: number
) {
  clearGlowDecay(el);
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  const nx = clamp((localX / rect.width - 0.5) * 2, -1, 1);
  const ny = clamp((localY / rect.height - 0.5) * 2, -1, 1);
  const rimAngle = (Math.atan2(ny, nx) * 180) / Math.PI + 90;
  const strength = pressed ? clamp(pressure > 0 ? 0.78 + pressure * 0.42 : 1.0, 0.82, 1.2) : 0.68;

  el.style.setProperty('--mx', `${localX.toFixed(1)}px`);
  el.style.setProperty('--my', `${localY.toFixed(1)}px`);
  el.style.setProperty('--rim-angle', `${rimAngle.toFixed(1)}deg`);
  el.style.setProperty('--glow-opacity', strength.toFixed(2));
}

function applyMotionVars(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  pressure: number,
  reducedMotion: boolean
) {
  if (reducedMotion) return;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  const nx = clamp((localX / rect.width - 0.5) * 2, -1, 1);
  const ny = clamp((localY / rect.height - 0.5) * 2, -1, 1);
  const pressureBoost = pressure > 0 ? clamp(0.85 + pressure * 0.35, 0.85, 1.2) : 1;

  const isLargeCard = rect.width > 220 || rect.height > 120;
  const maxShift = (isLargeCard ? 1.8 : 2.6) * pressureBoost;
  const maxTilt = (isLargeCard ? 1.25 : 3.2) * pressureBoost;
  const scaleDown = isLargeCard ? 0.992 : 0.955;

  el.style.setProperty('--flow-tx', `${(nx * maxShift).toFixed(2)}px`);
  el.style.setProperty('--flow-ty', `${(ny * maxShift).toFixed(2)}px`);
  el.style.setProperty('--flow-rx', `${(-ny * maxTilt).toFixed(2)}deg`);
  el.style.setProperty('--flow-ry', `${(nx * maxTilt).toFixed(2)}deg`);
  el.style.setProperty('--flow-scale', `${scaleDown}`);
  el.setAttribute('data-luminous-pressed', 'true');
}

function releaseLuminousVars(
  el: HTMLElement | null,
  immediateGlowReset = false,
  settleOpacity = 0
) {
  if (!el) return;
  el.removeAttribute('data-luminous-pressed');
  el.style.setProperty('--flow-tx', '0px');
  el.style.setProperty('--flow-ty', '0px');
  el.style.setProperty('--flow-rx', '0deg');
  el.style.setProperty('--flow-ry', '0deg');
  el.style.setProperty('--flow-scale', '1');

  clearGlowDecay(el);
  if (immediateGlowReset) {
    el.style.setProperty('--glow-opacity', String(settleOpacity));
    return;
  }

  // Hold peak bloom briefly so fast mobile taps still glow visibly before fading
  const timer = window.setTimeout(() => {
    glowDecayTimers.delete(el);
    el.style.setProperty('--glow-opacity', String(settleOpacity));
  }, 85);
  glowDecayTimers.set(el, timer);
}

function getTapGlowLayer(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  let layer = document.getElementById('ace-tap-glow-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'ace-tap-glow-layer';
    layer.className = 'tap-glow-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
  }
  return layer;
}

function spawnTapGlow(_e: PointerEvent) {
  // Tap glow disabled to optimize main-thread GC and achieve 120fps
}

/**
 * Global 120Hz Luminous Rendering & Touch-Flow Engine.
 * Senses pointer/touch coordinates, direction, and pressure with zero React re-renders,
 * driving tap-bloom glows, specular caustics, directional edge refraction, and elastic touch recoil.
 */
export function useLuminousEngine(reducedMotion: boolean) {
  const pressedLightRef = useRef<HTMLElement | null>(null);
  const pressedMotionRef = useRef<HTMLElement | null>(null);
  const hoverLightRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const isFormOrDragControl = (node: EventTarget | null): boolean => {
      if (!(node instanceof Element)) return true;
      return Boolean(
        node.closest('input, textarea, select, [contenteditable="true"], [data-drag-handle="true"]')
      );
    };

    const schedule = (fn: () => void) => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        fn();
      });
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element)) return;
      spawnTapGlow(e);

      const lightTarget = e.target.closest<HTMLElement>(LIGHT_SURFACE_SELECTOR);
      const motionTarget = isFormOrDragControl(e.target)
        ? null
        : e.target.closest<HTMLElement>(INTERACTIVE_FLOW_SELECTOR);

      if (pressedLightRef.current && pressedLightRef.current !== lightTarget) {
        releaseLuminousVars(pressedLightRef.current, true);
      }
      if (pressedMotionRef.current && pressedMotionRef.current !== motionTarget) {
        releaseLuminousVars(pressedMotionRef.current, true);
      }

      pressedLightRef.current = lightTarget;
      pressedMotionRef.current = motionTarget;

      if (!lightTarget && !motionTarget) return;
      const { clientX, clientY, pressure } = e;
      schedule(() => {
        if (lightTarget) applyLightVars(lightTarget, clientX, clientY, true, pressure);
        if (motionTarget) applyMotionVars(motionTarget, clientX, clientY, pressure, reducedRef.current);
      });
    };

    const onPointerMove = (e: PointerEvent) => {
      // Touch devices don't hover; skip move work on touch unless an element is actively pressed to maintain 120fps touch scrolling
      if (e.pointerType === 'touch' && !pressedLightRef.current && !pressedMotionRef.current) {
        return;
      }

      const pressedLight = pressedLightRef.current;
      const pressedMotion = pressedMotionRef.current;
      const hoverLight =
        e.pointerType !== 'touch' && e.target instanceof Element
          ? e.target.closest<HTMLElement>(LIGHT_SURFACE_SELECTOR)
          : null;

      if (hoverLightRef.current && hoverLightRef.current !== hoverLight && hoverLightRef.current !== pressedLight) {
        releaseLuminousVars(hoverLightRef.current, true);
      }
      hoverLightRef.current = hoverLight;

      const lightTarget = pressedLight ?? hoverLight;
      if (!lightTarget && !pressedMotion) return;

      const { clientX, clientY, pressure } = e;
      const isPressed = Boolean(pressedLight);
      schedule(() => {
        if (lightTarget) applyLightVars(lightTarget, clientX, clientY, isPressed, pressure);
        if (pressedMotion) applyMotionVars(pressedMotion, clientX, clientY, pressure, reducedRef.current);
      });
    };

    const onPointerUpOrCancel = (e?: PointerEvent) => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const isMouseHover = Boolean(e && e.pointerType !== 'touch');
      if (pressedLightRef.current) {
        const el = pressedLightRef.current;
        const settle = isMouseHover && hoverLightRef.current === el ? 0.68 : 0;
        releaseLuminousVars(el, false, settle);
        pressedLightRef.current = null;
      }
      if (pressedMotionRef.current) {
        const el = pressedMotionRef.current;
        const settle = isMouseHover && hoverLightRef.current === el ? 0.68 : 0;
        releaseLuminousVars(el, false, settle);
        pressedMotionRef.current = null;
      }
    };

    const onWindowBlur = () => {
      onPointerUpOrCancel();
      if (hoverLightRef.current) {
        releaseLuminousVars(hoverLightRef.current, true);
        hoverLightRef.current = null;
      }
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUpOrCancel, { passive: true });
    window.addEventListener('pointercancel', onPointerUpOrCancel, { passive: true });
    window.addEventListener('blur', onWindowBlur);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUpOrCancel);
      window.removeEventListener('pointercancel', onPointerUpOrCancel);
      window.removeEventListener('blur', onWindowBlur);
      document.getElementById('ace-tap-glow-layer')?.remove();
    };
  }, []);
}

/**
 * Local surface hook supporting both pointer hover and touch caustics.
 */
export function useSpecular() {
  const rafRef = useRef<number | null>(null);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    // Touch scrolling should never execute hover calculations
    if (e.pointerType === 'touch') return;
    const target = e.currentTarget;
    const clientX = e.clientX;
    const clientY = e.clientY;
    const pressure = e.pressure;
    const isPressed = e.buttons > 0;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      applyLightVars(target, clientX, clientY, isPressed, pressure);
      rafRef.current = null;
    });
  }, []);

  return { onPointerMove };
}
