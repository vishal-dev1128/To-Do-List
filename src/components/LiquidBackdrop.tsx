import React from 'react';

export const LiquidBackdrop: React.FC = React.memo(() => {
  return (
    <div
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none"
      aria-hidden="true"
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
        }}
      />
      {/* Crisp subtle hairline light plane */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, var(--orb-3) 0%, transparent 32%, transparent 100%)',
        }}
      />
      {/* Fine physical glass texture */}
      <div className="absolute inset-0 glass-grain" />
    </div>
  );
});

LiquidBackdrop.displayName = 'LiquidBackdrop';
