import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Category, Priority, Task } from '../types';
import { dateToISO, todayISO } from './quickParse';
import type { FocusDailyLog } from '../components/ProductivityAnalytics';

export type ReportRangeDays = 7 | 14 | 30;

export interface PdfReportInput {
  tasks: Task[];
  categories: Category[];
  completionLog: Record<string, number>;
  focusLog: FocusDailyLog;
  rangeDays?: ReportRangeDays;
}

interface DayMetric {
  iso: string;
  shortLabel: string;
  completed: number;
  focusMinutes: number;
  focusSessions: number;
}

const PRIORITY_ORDER: Record<Priority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const PRIORITY_COLORS: Record<Priority, [number, number, number]> = {
  urgent: [239, 68, 68],
  high: [249, 115, 22],
  medium: [217, 119, 6],
  low: [100, 116, 139],
};

const PRIORITY_LABELS: Record<Priority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const STATUS_LABELS: Record<Task['status'], string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  done: 'Done',
};

const INK: [number, number, number] = [17, 17, 19];
const SLATE: [number, number, number] = [82, 82, 91];
const MUTED: [number, number, number] = [132, 138, 148];
const RULE: [number, number, number] = [226, 232, 240];
const SURFACE: [number, number, number] = [248, 250, 252];
const ACCENT: [number, number, number] = [16, 185, 129];
const ACCENT_BLUE: [number, number, number] = [59, 130, 246];

function shiftDate(base: Date, deltaDays: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
}

function formatMinutes(total: number): string {
  const rounded = Math.max(0, Math.round(total));
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Strip characters outside printable Latin-1 range so standard PDF Helvetica
 * never renders garbled glyph boxes for emojis or rare symbols.
 */
function safePdfText(value: string | undefined | null): string {
  if (!value) return '';
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hexToRgb(hex: string | undefined): [number, number, number] {
  if (!hex || !/^#?[0-9a-fA-F]{6}$/.test(hex)) return [100, 116, 139];
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function computeStreaks(
  completionLog: Record<string, number>,
  focusLog: FocusDailyLog,
  today: string
): { current: number; longest: number; activeDaysTotal: number } {
  const activeDates = new Set<string>();
  for (const [k, v] of Object.entries(completionLog)) {
    if (v > 0 && /^\d{4}-\d{2}-\d{2}$/.test(k)) activeDates.add(k);
  }
  for (const [k, v] of Object.entries(focusLog)) {
    if (v && (v.minutes > 0 || v.sessions > 0) && /^\d{4}-\d{2}-\d{2}$/.test(k)) {
      activeDates.add(k);
    }
  }
  if (activeDates.size === 0) return { current: 0, longest: 0, activeDaysTotal: 0 };

  const now = new Date();
  let cursor = activeDates.has(today) ? now : shiftDate(now, -1);
  let current = 0;
  while (activeDates.has(dateToISO(cursor))) {
    current += 1;
    cursor = shiftDate(cursor, -1);
    if (current > 3650) break;
  }

  const sorted = Array.from(activeDates).sort();
  let longest = 0;
  let run = 0;
  let prevTime: number | null = null;
  for (const iso of sorted) {
    const [y, m, d] = iso.split('-').map(Number);
    const t = Date.UTC(y, m - 1, d);
    if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prevTime = t;
  }

  return { current, longest, activeDaysTotal: activeDates.size };
}

function drawMiniBarChart(
  doc: jsPDF,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    title: string;
    subtitle: string;
    values: number[];
    labels: string[];
    color: [number, number, number];
    unitSuffix?: string;
    rangeDays: ReportRangeDays;
  }
): void {
  const { x, y, w, h, title, subtitle, values, labels, color, unitSuffix = '', rangeDays } = opts;

  // Card frame
  doc.setFillColor(...SURFACE);
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, 'FD');

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(title, x + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(subtitle, x + w - 4, y + 6, { align: 'right' });

  // Plot area
  const plotX = x + 4;
  const plotY = y + 11;
  const plotW = w - 8;
  const plotH = h - 19;
  const baseLineY = plotY + plotH;

  const maxVal = Math.max(1, ...values);

  // Subtle horizontal gridlines (2 lines)
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.18);
  doc.line(plotX, plotY, plotX + plotW, plotY);
  doc.line(plotX, plotY + plotH * 0.5, plotX + plotW, plotY + plotH * 0.5);
  doc.setDrawColor(203, 213, 225);
  doc.line(plotX, baseLineY, plotX + plotW, baseLineY);

  // Max tick label
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(...MUTED);
  doc.text(`${Math.round(maxVal)}${unitSuffix}`, plotX, plotY - 1);

  const count = values.length;
  const gap = count <= 7 ? 2.4 : count <= 14 ? 1.3 : 0.7;
  const barW = Math.max(1, (plotW - gap * (count - 1)) / count);
  const labelStep = rangeDays === 7 ? 1 : rangeDays === 14 ? 2 : 5;

  for (let i = 0; i < count; i += 1) {
    const val = values[i];
    const barX = plotX + i * (barW + gap);
    const barH = val > 0 ? Math.max(1.2, (val / maxVal) * (plotH - 1)) : 0.6;
    const barY = baseLineY - barH;

    if (val > 0) {
      const isLast = i === count - 1;
      doc.setFillColor(
        isLast ? color[0] : Math.round(color[0] + (255 - color[0]) * 0.25),
        isLast ? color[1] : Math.round(color[1] + (255 - color[1]) * 0.25),
        isLast ? color[2] : Math.round(color[2] + (255 - color[2]) * 0.25)
      );
      doc.roundedRect(barX, barY, barW, barH, 0.6, 0.6, 'F');

      // Show numeric value above bars on 7D range
      if (rangeDays === 7) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6);
        doc.setTextColor(...SLATE);
        doc.text(`${Math.round(val)}`, barX + barW / 2, barY - 1.2, { align: 'center' });
      }
    } else {
      doc.setFillColor(226, 232, 240);
      doc.rect(barX, baseLineY - 0.5, barW, 0.5, 'F');
    }

    const showLabel = i % labelStep === 0 || i === count - 1;
    if (showLabel) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(...MUTED);
      doc.text(labels[i], barX + barW / 2, baseLineY + 3.8, { align: 'center' });
    }
  }
}

export function exportSummaryPdf({
  tasks,
  categories,
  completionLog,
  focusLog,
  rangeDays = 30,
}: PdfReportInput): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  const today = todayISO();
  const now = new Date();

  const generatedLabel = now.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const generatedTime = now.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });

  // Compute daily metrics for selected range
  const days: DayMetric[] = [];
  let rangeCompleted = 0;
  let rangeFocusMinutes = 0;
  let rangeFocusSessions = 0;
  let activeDaysInRange = 0;

  for (let i = rangeDays - 1; i >= 0; i -= 1) {
    const d = shiftDate(now, -i);
    const iso = dateToISO(d);
    const completed = Math.max(0, Number(completionLog[iso] ?? 0));
    const entry = focusLog[iso];
    const focusMinutes = Math.max(0, Number(entry?.minutes ?? 0));
    const focusSessions = Math.max(0, Number(entry?.sessions ?? 0));
    rangeCompleted += completed;
    rangeFocusMinutes += focusMinutes;
    rangeFocusSessions += focusSessions;
    if (completed > 0 || focusMinutes > 0 || focusSessions > 0) {
      activeDaysInRange += 1;
    }
    const shortLabel =
      rangeDays === 7
        ? d.toLocaleDateString(undefined, { weekday: 'short' })
        : d.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
    days.push({ iso, shortLabel, completed, focusMinutes, focusSessions });
  }

  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((t) => t.status === 'done').length;
  const inProgressTasks = tasks.filter((t) => t.status === 'in_progress').length;
  const todoTasks = tasks.filter((t) => t.status === 'todo').length;
  const overdueTasks = tasks.filter(
    (t) => t.status !== 'done' && t.dueDate && t.dueDate < today
  ).length;
  const completionRate = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
  const streaks = computeStreaks(completionLog, focusLog, today);

  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  // ---------------- MASTHEAD ----------------
  doc.setFillColor(...INK);
  doc.rect(0, 0, pageW, 28, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  doc.text('ACE', margin, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(212, 212, 216);
  doc.text('Productivity & Task Summary Report', margin, 19.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`Last ${rangeDays} Days`, pageW - margin, 12.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(161, 161, 170);
  doc.text(`Generated ${generatedLabel} at ${generatedTime}`, pageW - margin, 19, {
    align: 'right',
  });

  // ---------------- KPI STRIP ----------------
  let y = 35;
  const kpiGap = 3.5;
  const kpiW = (contentW - kpiGap * 3) / 4;
  const kpiH = 22;

  const kpis = [
    {
      label: 'COMPLETION RATE',
      value: `${completionRate}%`,
      sub: `${doneTasks} of ${totalTasks} tasks done`,
      accent: ACCENT,
      barPct: completionRate,
    },
    {
      label: 'CURRENT STREAK',
      value: `${streaks.current} ${streaks.current === 1 ? 'day' : 'days'}`,
      sub: `${activeDaysInRange}/${rangeDays} active days`,
      accent: [245, 158, 11] as [number, number, number],
      barPct: Math.round((activeDaysInRange / rangeDays) * 100),
    },
    {
      label: 'BEST STREAK',
      value: `${streaks.longest} ${streaks.longest === 1 ? 'day' : 'days'}`,
      sub: `${streaks.activeDaysTotal} total active days`,
      accent: ACCENT,
      barPct: null,
    },
    {
      label: 'FOCUS TIME',
      value: formatMinutes(rangeFocusMinutes),
      sub: `${rangeFocusSessions} ${rangeFocusSessions === 1 ? 'session' : 'sessions'} logged`,
      accent: ACCENT_BLUE,
      barPct: null,
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.25);
    doc.roundedRect(kx, y, kpiW, kpiH, 2.2, 2.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...MUTED);
    doc.text(k.label, kx + 3.5, y + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(...INK);
    doc.text(k.value, kx + 3.5, y + 12.6);

    if (k.barPct !== null) {
      const bw = kpiW - 7;
      doc.setFillColor(226, 232, 240);
      doc.roundedRect(kx + 3.5, y + 14.8, bw, 1.5, 0.75, 0.75, 'F');
      if (k.barPct > 0) {
        doc.setFillColor(...k.accent);
        doc.roundedRect(
          kx + 3.5,
          y + 14.8,
          Math.max(1.5, (bw * Math.min(100, k.barPct)) / 100),
          1.5,
          0.75,
          0.75,
          'F'
        );
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...SLATE);
      doc.text(k.sub, kx + 3.5, y + 19.6);
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...SLATE);
      doc.text(k.sub, kx + 3.5, y + 18.2);
    }
  });

  // Compact status summary line
  y += kpiH + 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...SLATE);
  doc.text(
    `Status snapshot:   ${todoTasks} To Do   |   ${inProgressTasks} In Progress   |   ${doneTasks} Done   |   ${overdueTasks} Overdue`,
    margin,
    y + 2
  );

  // ---------------- CHARTS ----------------
  y += 6.5;
  const chartGap = 4;
  const chartW = (contentW - chartGap) / 2;
  const chartH = 42;

  const avgCompleted = (rangeCompleted / rangeDays).toFixed(1);
  const avgFocus = Math.round(rangeFocusMinutes / rangeDays);

  drawMiniBarChart(doc, {
    x: margin,
    y,
    w: chartW,
    h: chartH,
    title: 'Tasks Completed',
    subtitle: `${rangeCompleted} total (${avgCompleted}/day)`,
    values: days.map((d) => d.completed),
    labels: days.map((d) => d.shortLabel),
    color: ACCENT,
    rangeDays,
  });

  drawMiniBarChart(doc, {
    x: margin + chartW + chartGap,
    y,
    w: chartW,
    h: chartH,
    title: 'Focus Time',
    subtitle: `${formatMinutes(rangeFocusMinutes)} (avg ${avgFocus}m/day)`,
    values: days.map((d) => d.focusMinutes),
    labels: days.map((d) => d.shortLabel),
    color: ACCENT_BLUE,
    unitSuffix: 'm',
    rangeDays,
  });

  // ---------------- BREAKDOWNS ----------------
  y += chartH + 6.5;
  const halfW = (contentW - 4) / 2;
  const colRightX = margin + halfW + 4;

  // Priority breakdown
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text('Completion by Priority', margin, y);

  let py = y + 3.5;
  const priorities: Priority[] = ['urgent', 'high', 'medium', 'low'];
  priorities.forEach((p) => {
    const bucket = tasks.filter((t) => t.priority === p);
    const done = bucket.filter((t) => t.status === 'done').length;
    const rate = bucket.length > 0 ? Math.round((done / bucket.length) * 100) : 0;
    const rgb = PRIORITY_COLORS[p];

    doc.setFillColor(...rgb);
    doc.circle(margin + 1.5, py + 1.4, 1.1, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...INK);
    doc.text(PRIORITY_LABELS[p], margin + 4.5, py + 2.3);

    doc.setFontSize(7.3);
    doc.setTextColor(...SLATE);
    doc.text(`${done}/${bucket.length} (${rate}%)`, margin + halfW, py + 2.3, {
      align: 'right',
    });

    const barY = py + 3.8;
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(margin, barY, halfW, 1.6, 0.8, 0.8, 'F');
    if (rate > 0) {
      doc.setFillColor(...rgb);
      doc.roundedRect(margin, barY, Math.max(1.6, (halfW * rate) / 100), 1.6, 0.8, 0.8, 'F');
    }
    py += 8.2;
  });

  // Category / list breakdown
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text('Completion by List', colRightX, y);

  const listRows = categories
    .map((cat) => {
      const bucket = tasks.filter((t) => t.categoryId === cat.id);
      const done = bucket.filter((t) => t.status === 'done').length;
      return {
        name: safePdfText(cat.name) || 'List',
        color: hexToRgb(cat.color),
        total: bucket.length,
        done,
        rate: bucket.length > 0 ? Math.round((done / bucket.length) * 100) : 0,
      };
    })
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 4);

  let cy = y + 3.5;
  if (listRows.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...MUTED);
    doc.text('No categorized tasks yet.', colRightX, cy + 4);
  } else {
    listRows.forEach((item) => {
      doc.setFillColor(...item.color);
      doc.circle(colRightX + 1.5, cy + 1.4, 1.1, 'F');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...INK);
      const shortName = item.name.length > 22 ? `${item.name.slice(0, 21)}...` : item.name;
      doc.text(shortName, colRightX + 4.5, cy + 2.3);

      doc.setFontSize(7.3);
      doc.setTextColor(...SLATE);
      doc.text(`${item.done}/${item.total} (${item.rate}%)`, colRightX + halfW, cy + 2.3, {
        align: 'right',
      });

      const barY = cy + 3.8;
      doc.setFillColor(226, 232, 240);
      doc.roundedRect(colRightX, barY, halfW, 1.6, 0.8, 0.8, 'F');
      if (item.rate > 0) {
        doc.setFillColor(...item.color);
        doc.roundedRect(
          colRightX,
          barY,
          Math.max(1.6, (halfW * item.rate) / 100),
          1.6,
          0.8,
          0.8,
          'F'
        );
      }
      cy += 8.2;
    });
  }

  // ---------------- TASK DIRECTORY TABLE ----------------
  const tableStartY = Math.max(py, cy) + 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...INK);
  doc.text(`Task Summary (${totalTasks})`, margin, tableStartY);

  if (tasks.length === 0) {
    doc.setFillColor(...SURFACE);
    doc.setDrawColor(...RULE);
    doc.roundedRect(margin, tableStartY + 3, contentW, 16, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text(
      'No tasks are currently saved in your workspace.',
      margin + contentW / 2,
      tableStartY + 12.5,
      { align: 'center' }
    );
  } else {
    const sortedTasks = [...tasks].sort((a, b) => {
      const aDone = a.status === 'done' ? 1 : 0;
      const bDone = b.status === 'done' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const aProg = a.status === 'in_progress' ? 0 : 1;
      const bProg = b.status === 'in_progress' ? 0 : 1;
      if (aDone === 0 && aProg !== bProg) return aProg - bProg;
      if (PRIORITY_ORDER[a.priority] !== PRIORITY_ORDER[b.priority]) {
        return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      }
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return a.order - b.order;
    });

    const tableRows = sortedTasks.map((t) => {
      const cat = categoryMap.get(t.categoryId);
      const subDone = t.subtasks.filter((s) => s.completed).length;
      const subSuffix =
        t.subtasks.length > 0 ? ` [${subDone}/${t.subtasks.length} subtasks]` : '';
      const dueStr = t.dueDate
        ? t.dueDate < today && t.status !== 'done'
          ? `${t.dueDate} (!)`
          : t.dueDate
        : '-';
      const tagsStr = t.tags.length > 0 ? t.tags.map((tg) => `#${safePdfText(tg)}`).join(' ') : '-';
      return [
        STATUS_LABELS[t.status],
        PRIORITY_LABELS[t.priority],
        `${safePdfText(t.title) || 'Untitled task'}${subSuffix}`,
        safePdfText(cat?.name) || '-',
        dueStr,
        tagsStr,
      ];
    });

    autoTable(doc, {
      startY: tableStartY + 3,
      margin: { left: margin, right: margin, bottom: 16, top: 14 },
      head: [['Status', 'Priority', 'Task', 'List', 'Due', 'Tags']],
      body: tableRows,
      theme: 'plain',
      headStyles: {
        fillColor: INK,
        textColor: [255, 255, 255],
        fontSize: 7.5,
        fontStyle: 'bold',
        cellPadding: { top: 2.6, bottom: 2.6, left: 2.6, right: 2.6 },
      },
      bodyStyles: {
        fontSize: 7.6,
        textColor: INK,
        cellPadding: { top: 2.4, bottom: 2.4, left: 2.6, right: 2.6 },
        lineColor: RULE,
        lineWidth: 0.15,
      },
      alternateRowStyles: {
        fillColor: SURFACE,
      },
      columnStyles: {
        0: { cellWidth: 21 },
        1: { cellWidth: 16, fontStyle: 'bold' },
        2: { cellWidth: 'auto' },
        3: { cellWidth: 24 },
        4: { cellWidth: 22 },
        5: { cellWidth: 26, textColor: SLATE },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 1) {
          const text = String(data.cell.raw ?? '').toLowerCase();
          if (text === 'urgent') data.cell.styles.textColor = PRIORITY_COLORS.urgent;
          else if (text === 'high') data.cell.styles.textColor = PRIORITY_COLORS.high;
          else if (text === 'medium') data.cell.styles.textColor = PRIORITY_COLORS.medium;
          else data.cell.styles.textColor = PRIORITY_COLORS.low;
        }
        if (data.section === 'body' && data.column.index === 0) {
          const text = String(data.cell.raw ?? '');
          if (text === 'Done') data.cell.styles.textColor = ACCENT;
          else if (text === 'In Progress') data.cell.styles.textColor = ACCENT_BLUE;
          else data.cell.styles.textColor = SLATE;
        }
        if (data.section === 'body' && data.column.index === 4) {
          if (String(data.cell.raw ?? '').includes('(!)')) {
            data.cell.styles.textColor = [220, 38, 38];
            data.cell.styles.fontStyle = 'bold';
          }
        }
      },
    });
  }

  // ---------------- RUNNING FOOTERS ----------------
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.2);
    doc.line(margin, pageH - 11, pageW - margin, pageH - 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text('ACE Productivity Summary Report · Local workspace data', margin, pageH - 6.8);
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 6.8, { align: 'right' });
  }

  const fileName = `ACE-Summary-Report-${today}.pdf`;
  doc.save(fileName);
  return fileName;
}
