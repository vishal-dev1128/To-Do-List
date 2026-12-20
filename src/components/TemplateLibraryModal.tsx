import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  LayoutTemplate,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Category, Priority, RecurrenceRule } from '../types';
import { PRIORITY_META } from '../lib/themes';
import { RECURRENCE_LABELS, todayISO, tomorrowISO } from '../lib/quickParse';
import {
  BUILT_IN_TEMPLATES,
  createCustomTemplate,
  loadCustomTemplates,
  saveCustomTemplates,
  type TaskTemplate,
  type TemplateGroup,
} from '../lib/taskTemplates';
import { PremiumSelect } from './PremiumSelect';
import { SlidingPillGroup } from './SlidingPillGroup';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface TemplateLibraryModalProps {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  onApplyTemplate: (template: TaskTemplate, options: { dueDate: string }) => void;
}

const GROUP_TABS: Array<{ id: TemplateGroup; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'work', label: 'Work' },
  { id: 'life', label: 'Life' },
  { id: 'errands', label: 'Errands' },
  { id: 'custom', label: 'Custom' },
];

export const TemplateLibraryModal: React.FC<TemplateLibraryModalProps> = ({
  open,
  onClose,
  categories,
  onApplyTemplate,
}) => {
  const [group, setGroup] = useState<TemplateGroup>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [customTemplates, setCustomTemplates] = useState<TaskTemplate[]>(() =>
    loadCustomTemplates()
  );
  const [creating, setCreating] = useState(false);

  // Builder form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');
  const [duePreset, setDuePreset] = useState<'' | 'today' | 'tomorrow'>('today');
  const [listName, setListName] = useState(categories[0]?.name || 'Personal');
  const [checklistText, setChecklistText] = useState('');

  useEffect(() => {
    if (open) {
      setCustomTemplates(loadCustomTemplates());
      setQuery('');
      setCreating(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (creating) setCreating(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, creating, onClose]);

  const allTemplates = useMemo(
    () => [...customTemplates, ...BUILT_IN_TEMPLATES],
    [customTemplates]
  );

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allTemplates.filter((tpl) => {
      if (group !== 'all' && tpl.group !== group) return false;
      if (!q) return true;
      return (
        tpl.name.toLowerCase().includes(q) ||
        tpl.description.toLowerCase().includes(q) ||
        tpl.suggestedListName.toLowerCase().includes(q) ||
        tpl.subtasks.some((s) => s.toLowerCase().includes(q)) ||
        tpl.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [allTemplates, group, query]);

  const handleApply = (tpl: TaskTemplate) => {
    const dueDate =
      tpl.duePreset === 'today'
        ? todayISO()
        : tpl.duePreset === 'tomorrow'
        ? tomorrowISO()
        : '';
    onApplyTemplate(tpl, { dueDate });
    playSound('complete');
    triggerHaptic('complete');
    onClose();
  };

  const handleSaveCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const lines = checklistText
      .split('\n')
      .map((l) => l.replace(/^[-*•\[\]xX\s]+/, '').trim())
      .filter(Boolean);
    const matchedCat = categories.find(
      (c) => c.name.trim().toLowerCase() === listName.trim().toLowerCase()
    );
    const created = createCustomTemplate({
      name,
      description,
      priority,
      recurrence,
      duePreset,
      suggestedListName: listName.trim() || 'Personal',
      suggestedListColor: matchedCat?.color || '#3b82f6',
      subtasks: lines,
    });
    const next = [created, ...customTemplates];
    setCustomTemplates(next);
    saveCustomTemplates(next);
    playSound('add');
    triggerHaptic('tap');

    // Reset form & jump to Custom tab so user sees it immediately
    setName('');
    setDescription('');
    setPriority('medium');
    setRecurrence('none');
    setDuePreset('today');
    setChecklistText('');
    setCreating(false);
    setGroup('custom');
    setExpandedId(created.id);
  };

  const handleDeleteCustom = (id: string) => {
    const next = customTemplates.filter((t) => t.id !== id);
    setCustomTemplates(next);
    saveCustomTemplates(next);
    playSound('delete');
    triggerHaptic('delete');
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
            role="dialog"
            aria-modal="true"
            aria-label="Task Template Library"
            className="fixed inset-x-3 bottom-3 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 z-50 w-auto sm:w-full sm:max-w-[660px] max-h-[86dvh] flex flex-col liquid-glass-strong rounded-[26px] border overflow-hidden shadow-2xl"
            style={{ borderColor: 'var(--border-glass-strong)' }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b shrink-0"
              style={{ borderColor: 'var(--border-glass)' }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <LayoutTemplate className="w-4 h-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <h2
                    className="text-sm sm:text-[15px] font-display font-semibold tracking-tight truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Task Templates
                  </h2>
                  <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                    Apply ready-made checklists in one tap
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setCreating((v) => !v);
                    playSound('click');
                    triggerHaptic('tap');
                  }}
                  className={`inline-flex items-center gap-1 h-8 px-3 rounded-full text-xs font-semibold transition-colors ${
                    creating ? 'glass-btn' : 'glass-btn-accent'
                  }`}
                  style={creating ? { color: 'var(--text-primary)' } : undefined}
                >
                  {creating ? (
                    <>Cancel</>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" strokeWidth={2.4} />
                      New Template
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close templates"
                  className="w-8 h-8 rounded-full glass-btn flex items-center justify-center"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
              {creating ? (
                <form onSubmit={handleSaveCustom} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Template name
                    </label>
                    <input
                      autoFocus
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Monthly Rent & Bills, Client Onboarding…"
                      maxLength={80}
                      className="w-full h-10 rounded-xl px-3.5 text-sm border focus:outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Short description (optional)
                    </label>
                    <input
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="When do you use this workflow?"
                      maxLength={160}
                      className="w-full h-9 rounded-xl px-3.5 text-xs border focus:outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Priority
                      </label>
                      <PremiumSelect
                        value={priority}
                        onChange={(val) => setPriority(val as Priority)}
                        options={(['urgent', 'high', 'medium', 'low'] as Priority[]).map((p) => ({
                          value: p,
                          label: PRIORITY_META[p].label,
                          dotColor: PRIORITY_META[p].color,
                        }))}
                        ariaLabel="Template priority"
                        size="sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Repeat
                      </label>
                      <PremiumSelect
                        value={recurrence}
                        onChange={(val) => setRecurrence(val as RecurrenceRule)}
                        options={(['none', 'daily', 'weekdays', 'weekly', 'monthly'] as RecurrenceRule[]).map(
                          (rule) => ({
                            value: rule,
                            label: rule === 'none' ? 'No repeat' : RECURRENCE_LABELS[rule],
                          })
                        )}
                        ariaLabel="Template repeat schedule"
                        size="sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        Default due
                      </label>
                      <PremiumSelect
                        value={duePreset}
                        onChange={(val) => setDuePreset(val as '' | 'today' | 'tomorrow')}
                        options={[
                          { value: 'today', label: 'Today' },
                          { value: 'tomorrow', label: 'Tomorrow' },
                          { value: '', label: 'No date' },
                        ]}
                        ariaLabel="Template due date preset"
                        size="sm"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      Target list name
                    </label>
                    <input
                      value={listName}
                      onChange={(e) => setListName(e.target.value)}
                      placeholder="Grocery, Work, Personal…"
                      maxLength={40}
                      className="w-full h-9 rounded-xl px-3 text-xs border focus:outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Checklist subtasks (one per line)
                    </label>
                    <textarea
                      value={checklistText}
                      onChange={(e) => setChecklistText(e.target.value)}
                      rows={5}
                      placeholder={'Review open tasks\nPay utilities\nSet top 3 priorities'}
                      className="w-full rounded-xl px-3.5 py-2.5 text-xs border focus:outline-none resize-none leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setCreating(false)}
                      className="h-9 px-4 rounded-full glass-btn text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!name.trim()}
                      className="h-9 px-5 rounded-full glass-btn-accent text-xs font-semibold disabled:opacity-45"
                    >
                      Save Template
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {/* Search & Filter Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <div
                      className="flex-1 flex items-center gap-2 h-9 px-3 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                      }}
                    >
                      <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search Weekly Review, Grocery…"
                        className="flex-1 bg-transparent text-xs focus:outline-none min-w-0"
                        style={{ color: 'var(--text-primary)' }}
                      />
                    </div>

                    <div className="overflow-x-auto no-scrollbar shrink-0">
                      <SlidingPillGroup
                        activeId={group}
                        className="inline-flex items-center p-0.5 rounded-full border"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-glass)',
                        }}
                        pillClassName="rounded-full"
                        pillStyle={{ backgroundColor: 'var(--accent)' }}
                      >
                        {GROUP_TABS.map((tab) => {
                          const active = group === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              data-pill-id={tab.id}
                              onClick={() => {
                                setGroup(tab.id);
                                playSound('click');
                                triggerHaptic('select');
                              }}
                              className="relative z-10 px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors"
                              style={{
                                color: active ? 'var(--accent-contrast)' : 'var(--text-muted)',
                              }}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </SlidingPillGroup>
                    </div>
                  </div>

                  {/* Template List */}
                  {filteredTemplates.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {group === 'custom'
                          ? 'No custom templates yet'
                          : 'No matching templates'}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {group === 'custom'
                          ? 'Tap “New Template” above to save your own reusable checklist.'
                          : 'Try another search term or switch filter tabs.'}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y" style={{ borderColor: 'var(--border-glass)' }}>
                      {filteredTemplates.map((tpl) => {
                        const expanded = expandedId === tpl.id;
                        const prio = PRIORITY_META[tpl.priority];
                        return (
                          <div key={tpl.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className="text-sm font-semibold tracking-tight"
                                    style={{ color: 'var(--text-primary)' }}
                                  >
                                    {tpl.name}
                                  </span>
                                  {tpl.isCustom && (
                                    <span
                                      className="text-[10px] font-semibold uppercase tracking-[0.06em]"
                                      style={{ color: 'var(--accent)' }}
                                    >
                                      Custom
                                    </span>
                                  )}
                                </div>
                                {tpl.description && (
                                  <p
                                    className="text-xs leading-relaxed"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    {tpl.description}
                                  </p>
                                )}
                                <div
                                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  <span className="inline-flex items-center gap-1 font-medium" style={{ color: prio.color }}>
                                    <span
                                      className="w-1.5 h-1.5 rounded-full"
                                      style={{ backgroundColor: prio.color }}
                                    />
                                    {prio.label}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <span
                                      className="w-1.5 h-1.5 rounded-full"
                                      style={{ backgroundColor: tpl.suggestedListColor }}
                                    />
                                    {tpl.suggestedListName}
                                  </span>
                                  {tpl.recurrence !== 'none' && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="inline-flex items-center gap-1">
                                        <Repeat className="w-3 h-3" />
                                        {RECURRENCE_LABELS[tpl.recurrence]}
                                      </span>
                                    </>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExpandedId(expanded ? null : tpl.id);
                                      playSound('click');
                                    }}
                                    className="inline-flex items-center gap-1 font-mono-num hover:underline"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    <CheckSquare className="w-3 h-3" />
                                    {tpl.subtasks.length} steps
                                    {expanded ? (
                                      <ChevronUp className="w-3 h-3" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                                {tpl.isCustom && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCustom(tpl.id)}
                                    aria-label={`Delete template ${tpl.name}`}
                                    className="w-8 h-8 rounded-full glass-btn flex items-center justify-center hover:text-red-400"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleApply(tpl)}
                                  className="h-8 px-3.5 rounded-full glass-btn-accent text-xs font-semibold whitespace-nowrap active:scale-95 transition-transform"
                                >
                                  Apply
                                </button>
                              </div>
                            </div>

                            <AnimatePresence initial={false}>
                              {expanded && tpl.subtasks.length > 0 && (
                                <motion.ul
                                  initial={{ opacity: 0, y: -4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -4 }}
                                  transition={{ duration: 0.14 }}
                                  className="pl-2 border-l space-y-1.5"
                                  style={{ borderColor: 'var(--border-glass-strong)' }}
                                >
                                  {tpl.subtasks.map((step, i) => (
                                    <li
                                      key={i}
                                      className="flex items-start gap-2 text-xs"
                                      style={{ color: 'var(--text-secondary)' }}
                                    >
                                      <span
                                        className="font-mono-num text-[10px] mt-0.5 opacity-65 shrink-0 w-4"
                                        style={{ color: 'var(--text-muted)' }}
                                      >
                                        {i + 1}.
                                      </span>
                                      <span>{step}</span>
                                    </li>
                                  ))}
                                </motion.ul>
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
