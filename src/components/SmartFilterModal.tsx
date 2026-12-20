import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { SlidersHorizontal, X } from 'lucide-react';
import type { Category, Priority, SavedFilter, SmartDueWindow } from '../types';
import { generateId } from '../lib/quickParse';
import { PRIORITY_META } from '../lib/themes';
import {
  PremiumCheckbox,
  PremiumSelect,
  type PremiumSelectOption,
} from './PremiumSelect';

interface SmartFilterModalProps {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  tags: string[];
  onSave: (filter: SavedFilter) => void;
}

const DUE_OPTIONS: Array<PremiumSelectOption<SmartDueWindow>> = [
  { value: 'all', label: 'Any date' },
  { value: 'overdue', label: 'Overdue', dotColor: '#ef4444' },
  { value: 'today', label: 'Today', dotColor: '#f59e0b' },
  { value: 'week', label: 'Next 7 days', dotColor: '#3b82f6' },
  { value: 'unscheduled', label: 'No due date', dotColor: '#94a3b8' },
];

const PRIORITY_OPTIONS: Array<PremiumSelectOption<Priority | 'all'>> = [
  { value: 'all', label: 'Any priority' },
  { value: 'urgent', label: PRIORITY_META.urgent.label, dotColor: PRIORITY_META.urgent.color },
  { value: 'high', label: PRIORITY_META.high.label, dotColor: PRIORITY_META.high.color },
  { value: 'medium', label: PRIORITY_META.medium.label, dotColor: PRIORITY_META.medium.color },
  { value: 'low', label: PRIORITY_META.low.label, dotColor: PRIORITY_META.low.color },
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

  const categoryOptions = useMemo<Array<PremiumSelectOption<string>>>(
    () => [
      { value: 'all', label: 'Any category' },
      ...categories.map((c) => ({ value: c.id, label: c.name, dotColor: c.color })),
    ],
    [categories]
  );

  const tagOptions = useMemo<Array<PremiumSelectOption<string>>>(
    () => [
      { value: 'all', label: 'Any tag' },
      ...tags.map((t) => ({ value: t, label: `#${t}` })),
    ],
    [tags]
  );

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
                  className="w-9 h-9 rounded-full glass-btn flex items-center justify-center shrink-0"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <X className="w-4 h-4" />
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
                  className="w-full rounded-2xl px-3.5 py-2.5 text-sm border focus:outline-none transition-shadow"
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
                  <PremiumSelect
                    value={priority}
                    onChange={(val) => setPriority(val)}
                    options={PRIORITY_OPTIONS}
                    ariaLabel="Filter priority"
                    size="sm"
                  />
                </div>

                <div>
                  <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    Due window
                  </label>
                  <PremiumSelect
                    value={dueWindow}
                    onChange={(val) => setDueWindow(val)}
                    options={DUE_OPTIONS}
                    ariaLabel="Filter due window"
                    size="sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    Category
                  </label>
                  <PremiumSelect
                    value={categoryId}
                    onChange={(val) => setCategoryId(val)}
                    options={categoryOptions}
                    ariaLabel="Filter category"
                    size="sm"
                  />
                </div>

                <div>
                  <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                    Tag
                  </label>
                  <PremiumSelect
                    value={tag}
                    onChange={(val) => setTag(val)}
                    options={tagOptions}
                    ariaLabel="Filter tag"
                    size="sm"
                  />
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
                  className="w-full rounded-2xl px-3.5 py-2 text-xs border focus:outline-none transition-shadow"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-glass)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <PremiumCheckbox
                  checked={recurringOnly}
                  onChange={setRecurringOnly}
                  label="Recurring only"
                />
                <PremiumCheckbox
                  checked={includeCompleted}
                  onChange={setIncludeCompleted}
                  label="Include completed"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full glass-btn text-xs font-medium"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!name.trim()}
                  className="px-4 py-2 rounded-full glass-btn-accent text-xs font-semibold disabled:opacity-45"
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
