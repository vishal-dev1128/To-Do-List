import React from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Minus } from 'lucide-react';
import type { Priority } from '../types';
import { PRIORITY_META } from '../lib/themes';

interface PriorityIndicatorProps {
  priority: Priority;
  showLabel?: boolean;
}

export const PriorityIndicator: React.FC<PriorityIndicatorProps> = ({
  priority,
  showLabel = true,
}) => {
  const meta = PRIORITY_META[priority];
  const Icon =
    priority === 'urgent'
      ? AlertTriangle
      : priority === 'high'
        ? ArrowUp
        : priority === 'medium'
          ? Minus
          : ArrowDown;

  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0"
      style={{ color: meta.color }}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
      {showLabel && <span>{meta.label}</span>}
    </span>
  );
};
