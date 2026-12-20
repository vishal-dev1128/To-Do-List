import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

interface LiquidBackdropProps {
  isDarkMode?: boolean;
}

export const LiquidBackdrop: React.FC<LiquidBackdropProps> = React.memo(({ isDarkMode = true }) => {
  const prevDarkRef = useRef<boolean>(isDarkMode);
  const [sweep, setSweep] = useState<{ key: number; toDark: boolean } | null>(null);

  useEffect(() => {
    if (prevDarkRef.current === isDarkMode) return;
    prevDarkRef.current = isDarkMode;
    setSweep({ key: Date.now(), toDark: isDarkMode });
    const timer = window.setTimeout(() => {
      setSweep((curr) => (curr && Date.now() - curr.key >= 650 ? null : curr));
    }, 720);
    return () => clearTimeout(timer);
  }, [isDarkMode]);

  return (
    <div
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none"
      aria-hidden="true"
      style={{ contain: 'strict', isolation: 'isolate' }}
    >
      {/* Top architectural sheen */}
      <div
        className="aura-orb animate-aura-a"
        style={{
          width: '62vw',
          height: '38vw',
          maxWidth: '920px',
          maxHeight: '560px',
          top: '-18%',
          left: '12%',
          background: 'radial-gradient(ellipse, var(--orb-1) 0%, transparent 72%)',
          contain: 'strict',
        }}
      />
      {/* Bottom counter reflection */}
      <div
        className="aura-orb animate-aura-b"
        style={{
          width: '50vw',
          height: '44vw',
          maxWidth: '760px',
          maxHeight: '640px',
          bottom: '-22%',
          right: '-6%',
          background: 'radial-gradient(circle, var(--orb-2) 0%, transparent 72%)',
          contain: 'strict',
        }}
      />
      {/* Crisp subtle hairline light plane */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, var(--orb-3) 0%, transparent 32%, transparent 100%)',
          contain: 'strict',
        }}
      />
      {/* Fine physical glass texture */}
      <div className="absolute inset-0 glass-grain transition-opacity duration-500" />

      {/* Seamless Radial Gradient Sweep during Dark <-> Light / System transitions */}
      <AnimatePresence>
        {sweep && (
          <motion.div
            key={sweep.key}
            initial={{ opacity: 0.72, scale: 0.92 }}
            animate={{ opacity: 0, scale: 1.12 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.68, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 pointer-events-none"
            style={{
              background: sweep.toDark
                ? 'radial-gradient(135% 110% at 50% 0%, rgba(28, 28, 34, 0.55) 0%, rgba(5, 5, 5, 0.42) 52%, transparent 100%)'
                : 'radial-gradient(135% 110% at 50% 0%, rgba(255, 253, 248, 0.78) 0%, rgba(245, 244, 240, 0.48) 54%, transparent 100%)',
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
});

LiquidBackdrop.displayName = 'LiquidBackdrop';
