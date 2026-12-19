import React, { useMemo } from 'react';
import { Flame } from 'lucide-react';
import { dateToISO } from '../lib/quickParse';

interface InsightsStripProps {
  completionLog: Record<string, number>;
  compact?: boolean;
}

export const InsightsStrip: React.FC<InsightsStripProps> = ({ completionLog, compact = false }) => {
  const stats = useMemo(() => {
    const days: Array<{ iso: string; label: string; count: number; isToday: boolean }> = [];
    const today = new Date();
    const todayStr = dateToISO(today);

    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = dateToISO(d);
      days.push({
        iso,
        label: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
        count: completionLog[iso] || 0,
        isToday: iso === todayStr,
      });
    }

    const weekTotal = days.reduce((sum, d) => sum + d.count, 0);
    const maxCount = Math.max(1, ...days.map((d) => d.count));

    // Calculate current streak (counting back from today, or yesterday if nothing logged yet today)
    let streak = 0;
    const cursor = new Date(today);
    if ((completionLog[dateToISO(cursor)] || 0) === 0) {
      cursor.setDate(cursor.getDate() - 1);
    }
    for (let i = 0; i < 365; i++) {
      const iso = dateToISO(cursor);
      if ((completionLog[iso] || 0) > 0) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }

    return { days, weekTotal, maxCount, streak };
  }, [completionLog]);

  return (
    <div
      className={`${compact ? 'px-1.5 pt-3 mt-2 border-t' : 'liquid-glass rounded-2xl p-4'}`}
      style={{ borderColor: compact ? 'var(--border-glass)' : undefined }}
    >
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-1.5">
          <Flame className="w-3.5 h-3.5" style={{ color: stats.streak > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }} />
          <span className="text-xs font-semibold font-mono-num" style={{ color: 'var(--text-primary)' }}>
            {stats.streak}d streak
          </span>
        </div>
        <span className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
          {stats.weekTotal} this week
        </span>
      </div>

      {/* Minimal 7-day monochrome bar chart */}
      <div className="grid grid-cols-7 gap-1.5 items-end h-12" role="img" aria-label={`Weekly completions: ${stats.weekTotal} tasks`}>
        {stats.days.map((day) => {
          const ratio = day.count > 0 ? Math.max(0.18, day.count / stats.maxCount) : 0.08;
          return (
            <div key={day.iso} className="flex flex-col items-center gap-1 h-full justify-end" title={`${day.iso}: ${day.count} completed`}>
              <div className="w-full h-8 flex items-end rounded-sm overflow-hidden" style={{ backgroundColor: 'color-mix(in srgb, var(--border-glass) 55%, transparent)' }}>
                <div
                  className="w-full rounded-sm origin-bottom transition-transform duration-300"
                  style={{
                    height: '100%',
                    transform: `scaleY(${ratio})`,
                    backgroundColor:
                      day.count > 0
                        ? day.isToday
                          ? 'var(--accent)'
                          : 'color-mix(in srgb, var(--text-primary) 58%, transparent)'
                        : 'transparent',
                  }}
                />
              </div>
              <span
                className="text-[10px] font-mono-num leading-none"
                style={{
                  color: day.isToday ? 'var(--text-primary)' : 'var(--text-muted)',
                  fontWeight: day.isToday ? 600 : 400,
                }}
              >
                {day.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
