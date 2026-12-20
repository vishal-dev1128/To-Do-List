import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

export interface PremiumSelectOption<T extends string = string> {
  value: T;
  label: string;
  dotColor?: string;
  icon?: React.ReactNode;
  description?: string;
}

interface PremiumSelectProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: Array<PremiumSelectOption<T>>;
  ariaLabel?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  className?: string;
  disabled?: boolean;
  withFeedback?: boolean;
}

interface MenuPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function PremiumSelect<T extends string = string>({
  value,
  onChange,
  options,
  ariaLabel,
  placeholder = 'Select…',
  size = 'md',
  className = '',
  disabled = false,
  withFeedback = true,
}: PremiumSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value) ?? null;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const gap = 8;
    const margin = 12;
    const spaceBelow = viewportH - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const estimatedHeight = Math.min(280, options.length * 42 + 12);

    const openUpward = spaceBelow < Math.min(180, estimatedHeight) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, openUpward ? spaceAbove : spaceBelow));

    const minWidth = Math.max(rect.width, 168);
    const width = Math.min(minWidth, viewportW - margin * 2);
    const clampedLeft = Math.max(margin, Math.min(rect.left, viewportW - width - margin));

    if (openUpward) {
      setMenuPos({
        left: clampedLeft,
        width,
        bottom: viewportH - rect.top + gap,
        maxHeight,
        placement: 'top',
      });
    } else {
      setMenuPos({
        left: clampedLeft,
        width,
        top: rect.bottom + gap,
        maxHeight,
        placement: 'bottom',
      });
    }
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const currentIdx = options.findIndex((o) => o.value === value);
    setHighlightedIdx(currentIdx >= 0 ? currentIdx : 0);
  }, [open, options, value, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev + 1) % Math.max(1, options.length));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev - 1 + options.length) % Math.max(1, options.length));
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        setHighlightedIdx(0);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        setHighlightedIdx(Math.max(0, options.length - 1));
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const opt = options[highlightedIdx];
        if (opt) {
          onChange(opt.value);
          if (withFeedback) {
            playSound('click');
            triggerHaptic('select');
          }
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    const handleReposition = () => updatePosition();
    const handleScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      updatePosition();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, options, highlightedIdx, onChange, withFeedback, updatePosition]);

  const handleToggle = () => {
    if (disabled) return;
    if (withFeedback) {
      playSound('click');
      triggerHaptic('tap');
    }
    setOpen((prev) => !prev);
  };

  const handleSelect = (opt: PremiumSelectOption<T>) => {
    onChange(opt.value);
    if (withFeedback) {
      playSound('click');
      triggerHaptic('select');
    }
    setOpen(false);
    triggerRef.current?.focus();
  };

  const isSm = size === 'sm';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={handleToggle}
        className={`group w-full flex items-center justify-between gap-2 rounded-2xl border text-left transition-all duration-200 focus:outline-none disabled:opacity-50 ${
          isSm ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-sm'
        } ${className}`}
        style={{
          backgroundColor: open ? 'var(--bg-elevated, var(--bg-input))' : 'var(--bg-input)',
          borderColor: open ? 'var(--border-glass-strong)' : 'var(--border-glass)',
          color: 'var(--text-primary)',
          boxShadow: open
            ? '0 0 0 3px color-mix(in srgb, var(--text-primary) 10%, transparent)'
            : 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 5%, transparent)',
        }}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {selectedOption?.dotColor && (
            <span
              className="w-2 h-2 rounded-full shrink-0 ring-2 ring-black/5 dark:ring-white/10"
              style={{ backgroundColor: selectedOption.dotColor }}
            />
          )}
          {selectedOption?.icon && (
            <span className="shrink-0 flex items-center" style={{ color: 'var(--text-secondary)' }}>
              {selectedOption.icon}
            </span>
          )}
          <span
            className="truncate font-medium"
            style={{
              color: selectedOption ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`shrink-0 transition-transform duration-200 ease-out ${
            isSm ? 'w-3.5 h-3.5' : 'w-4 h-4'
          } ${open ? 'rotate-180' : ''}`}
          style={{ color: open ? 'var(--text-primary)' : 'var(--text-muted)' }}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && menuPos && (
              <motion.div
                ref={menuRef}
                role="listbox"
                aria-label={ariaLabel}
                initial={{
                  opacity: 0,
                  scale: 0.96,
                  y: menuPos.placement === 'bottom' ? -6 : 6,
                }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  scale: 0.96,
                  y: menuPos.placement === 'bottom' ? -4 : 4,
                }}
                transition={{ type: 'spring', stiffness: 520, damping: 36, mass: 0.65 }}
                className="pointer-events-auto fixed z-[140] liquid-glass-strong rounded-2xl p-1.5 overflow-y-auto shadow-[0_18px_48px_-10px_rgba(0,0,0,0.45)]"
                style={{
                  left: menuPos.left,
                  width: menuPos.width,
                  top: menuPos.top,
                  bottom: menuPos.bottom,
                  maxHeight: menuPos.maxHeight,
                  transformOrigin: menuPos.placement === 'bottom' ? 'top center' : 'bottom center',
                }}
              >
                {options.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightedIdx;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => handleSelect(opt)}
                      className={`w-full flex items-center justify-between gap-2.5 rounded-xl text-left transition-colors duration-150 ${
                        isSm ? 'px-2.5 py-2 text-xs' : 'px-3 py-2.5 text-[13px]'
                      }`}
                      style={{
                        backgroundColor: isSelected
                          ? 'color-mix(in srgb, var(--text-primary) 12%, transparent)'
                          : isHighlighted
                          ? 'color-mix(in srgb, var(--text-primary) 7%, transparent)'
                          : 'transparent',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span className="flex items-center gap-2.5 min-w-0 flex-1">
                        {opt.dotColor && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: opt.dotColor }}
                          />
                        )}
                        {opt.icon && (
                          <span
                            className="shrink-0 flex items-center"
                            style={{
                              color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                            }}
                          >
                            {opt.icon}
                          </span>
                        )}
                        <span className="flex flex-col min-w-0">
                          <span
                            className={`truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}
                          >
                            {opt.label}
                          </span>
                          {opt.description && (
                            <span
                              className="text-[11px] truncate"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {opt.description}
                            </span>
                          )}
                        </span>
                      </span>
                      {isSelected && (
                        <Check
                          className={`shrink-0 ${isSm ? 'w-3.5 h-3.5' : 'w-4 h-4'}`}
                          style={{ color: 'var(--text-primary)' }}
                          strokeWidth={2.5}
                        />
                      )}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}

interface PremiumCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

export const PremiumCheckbox: React.FC<PremiumCheckboxProps> = ({
  checked,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    onClick={() => {
      onChange(!checked);
      playSound('click');
      triggerHaptic('tap');
    }}
    className="inline-flex items-center gap-2.5 text-xs font-medium rounded-xl px-3 py-2 border transition-all duration-200 active:scale-[0.98]"
    style={{
      backgroundColor: checked
        ? 'color-mix(in srgb, var(--text-primary) 10%, transparent)'
        : 'var(--bg-input)',
      borderColor: checked ? 'var(--border-glass-strong)' : 'var(--border-glass)',
      color: checked ? 'var(--text-primary)' : 'var(--text-secondary)',
    }}
  >
    <span
      className="w-4 h-4 rounded-[6px] border flex items-center justify-center shrink-0 transition-all duration-200"
      style={{
        backgroundColor: checked ? 'var(--text-primary)' : 'transparent',
        borderColor: checked ? 'var(--text-primary)' : 'var(--border-glass-strong)',
        color: 'var(--bg-canvas)',
      }}
    >
      {checked && <Check className="w-3 h-3" strokeWidth={3} />}
    </span>
    <span className="whitespace-nowrap">{label}</span>
  </button>
);
