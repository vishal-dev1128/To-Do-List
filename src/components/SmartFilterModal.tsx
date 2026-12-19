import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { SlidersHorizontal, X } from 'lucide-react';
import type { Category, Priority, SavedFilter, SmartDueWindow } from '../types';
import { generateId } from '../lib/quickParse';

interface SmartFilterModalProps {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  tags: string[];
  onSave: (filter: SavedFilter) => void;
}

const DUE_OPTIONS: Array<{ id: SmartDueWindow; label: string }> = [
  { id: 'all', label: 'Any date' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Next 7 days' },
  { id: 'unscheduled', label: 'No due date' },
];

export const SmartFilterModal: React.FC<SmartFilterModalProps> = ({
  open,
  onClose,
  categories,
  tags,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [priority, setPriority] = useState<Priority | 'all'>('all');
  const [categoryId, setCategoryId] = useState<string>('all');
  const [tag, setTag] = useState<string>('all');
  const [dueWindow, setDueWindow] = useState<SmartDueWindow>('all');
  const [recurringOnly, setRecurringOnly] = useState(false);
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) {
      setName('');
      setPriority('all');
      setCategoryId('all');
      setTag('all');
      setDueWindow('all');
      setRecurringOnly(false);
      setIncludeCompleted(false);
      setQuery('');
    }
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    onSave({
      id: generateId('sf'),
      name: clean.slice(0, 36),
      priority,
      categoryId,
      tag,
      dueWindow,
      recurringOnly,
      includeCompleted,
      query: query.trim().slice(0, 60),
    });
    onClose();
  };

  const optionStyle: React.CSSProperties = {
    background: 'var(--bg-canvas)',
    color: 'var(--text-primary)',
  };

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
            <form
              onSubmit={handleSubmit}
              role="dialog"
              aria-modal="true"
              aria-label="Create smart filter"
              className="liquid-glass-strong pointer-events-auto w-full max-w-md rounded-3xl p-6 space-y-4"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <SlidersHorizontal className="w-5 h-5" style={{ color: 'var(--text-primary)' }} />
                  <div>
                    <h2 className="text-lg font-display font-semibold" style={{ color: 'var(--text-primary)' }}>
                      New Smart Filter
                    </h2>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Save a reusable view in your sidebar
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close smart filter dialog"
                  className="p-2 rounded-xl hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div>
                <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                  Filter name
                </label>
                <input
                  autoFocus
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={36}
                  placeholder="e.g. Urgent This Week"
                  className="w-full rounded-xl px-3 py-2 text-sm border focus-visible:outline-2"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as Priority | 'all')}
                    className="w-full rounded-xl px-3 py-2 text-xs border focus-visible:outline-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all" style={optionStyle}>Any priority</option>
                    <option value="urgent" style={optionStyle}>Urgent</option>
                    <option value="high" style={optionStyle}>High</option>
                    <option value="medium" style={optionStyle}>Medium</option>
                    <option value="low" style={optionStyle}>Low</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    Due window
                  </label>
                  <select
                    value={dueWindow}
                    onChange={(e) => setDueWindow(e.target.value as SmartDueWindow)}
                    className="w-full rounded-xl px-3 py-2 text-xs border focus-visible:outline-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {DUE_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id} style={optionStyle}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    Category
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-xs border focus-visible:outline-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all" style={optionStyle}>Any category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id} style={optionStyle}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    Tag
                  </label>
                  <select
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-xs border focus-visible:outline-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all" style={optionStyle}>Any tag</option>
                    {tags.map((t) => (
                      <option key={t} value={t} style={optionStyle}>
                        #{t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                  Contains text (optional)
                </label>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  maxLength={60}
                  placeholder="Match title, notes, or tag…"
                  className="w-full rounded-xl px-3 py-2 text-xs border focus-visible:outline-2"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={recurringOnly}
                    onChange={(e) => setRecurringOnly(e.target.checked)}
                    className="rounded accent-current"
                  />
                  Recurring only
                </label>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={includeCompleted}
                    onChange={(e) => setIncludeCompleted(e.target.checked)}
                    className="rounded accent-current"
                  />
                  Include completed
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium border hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                  style={{ borderColor: 'var(--border-glass)', color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!name.trim()}
                  className="px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
                >
                  Save Filter
                </button>
              </div>
            </form>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
