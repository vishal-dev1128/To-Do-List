import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS: Array<{ title: string; items: Array<{ keys: string[]; label: string }> }> = [
  {
    title: 'Navigation',
    items: [
      { keys: ['J', '↓'], label: 'Move highlight down' },
      { keys: ['K', '↑'], label: 'Move highlight up' },
      { keys: ['Enter', 'E'], label: 'Inspect highlighted task' },
      { keys: ['Esc'], label: 'Close panel or clear focus' },
    ],
  },
  {
    title: 'Task Actions',
    items: [
      { keys: ['X', 'Space'], label: 'Toggle complete' },
      { keys: ['F'], label: 'Launch focus timer' },
      { keys: ['D'], label: 'Delete highlighted task (undoable)' },
      { keys: ['N', '/'], label: 'Quick-add new task' },
    ],
  },
  {
    title: 'Views & Tools',
    items: [
      { keys: ['1'], label: 'List view' },
      { keys: ['2'], label: 'Board view' },
      { keys: ['3'], label: 'Calendar & Timeline view' },
      { keys: ['4'], label: 'Pomodoro Focus timer' },
      { keys: ['Ctrl', 'K'], label: 'Open command bar' },
      { keys: ['?'], label: 'Open this shortcuts guide' },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Keyboard shortcuts"
              className="liquid-glass-strong pointer-events-auto w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-3xl p-6 space-y-5"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <Keyboard className="w-5 h-5" style={{ color: 'var(--text-primary)' }} />
                  <div>
                    <h2 className="text-lg font-display font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Keyboard Shortcuts
                    </h2>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Power-user controls for rapid task triage
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close shortcuts guide"
                  className="p-2 rounded-xl hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4">
                {GROUPS.map((group) => (
                  <div key={group.title} className="space-y-1.5">
                    <h3 className="text-xs font-medium px-1" style={{ color: 'var(--text-muted)' }}>
                      {group.title}
                    </h3>
                    <div
                      className="rounded-2xl border divide-y overflow-hidden"
                      style={{
                        borderColor: 'var(--border-glass)',
                        backgroundColor: 'var(--bg-input)',
                      }}
                    >
                      {group.items.map((item) => (
                        <div
                          key={item.label}
                          className="flex items-center justify-between gap-4 px-3.5 py-2.5"
                          style={{ borderColor: 'var(--border-glass)' }}
                        >
                          <span className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                            {item.label}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {item.keys.map((key, idx) => (
                              <React.Fragment key={key}>
                                {idx > 0 && (
                                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                    /
                                  </span>
                                )}
                                <kbd
                                  className="px-2 py-0.5 rounded-md border text-[11px] font-mono-num font-medium"
                                  style={{
                                    backgroundColor: 'var(--bg-glass)',
                                    borderColor: 'var(--border-glass-strong)',
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  {key}
                                </kbd>
                              </React.Fragment>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
