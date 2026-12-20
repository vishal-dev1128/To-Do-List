import type { AppearanceMode, Priority, TaskStatus, ThemeId, ThemeMeta } from '../types';

export const THEMES: ThemeMeta[] = [
  {
    id: 'obsidian',
    name: 'Obsidian Black',
    description: 'Pure black canvas with smoked glass & crisp white type',
    mode: 'dark',
    metaColor: '#050505',
    swatches: ['#050505', '#27272a', '#ffffff'],
  },
  {
    id: 'quartz',
    name: 'Off-White',
    description: 'Premium alabaster paper with frosted porcelain glass',
    mode: 'light',
    metaColor: '#f5f4f0',
    swatches: ['#f5f4f0', '#e4e2dc', '#111113'],
  },
  {
    id: 'aurora',
    name: 'Graphite',
    description: 'Deep neutral charcoal with satin silver rims',
    mode: 'dark',
    metaColor: '#0e0e10',
    swatches: ['#0e0e10', '#3f3f46', '#f4f4f5'],
  },
  {
    id: 'glacier',
    name: 'Chalk',
    description: 'Minimal cool stone with crisp light glass',
    mode: 'light',
    metaColor: '#f1f2f4',
    swatches: ['#f1f2f4', '#d1d5db', '#101216'],
  },
  {
    id: 'ocean',
    name: 'Midnight',
    description: 'Dark slate ink with understated glass depth',
    mode: 'dark',
    metaColor: '#07090d',
    swatches: ['#07090d', '#334155', '#f8fafc'],
  },
  {
    id: 'rose',
    name: 'Sand',
    description: 'Warm travertine off-white with soft glass edges',
    mode: 'light',
    metaColor: '#f3efe8',
    swatches: ['#f3efe8', '#d6cfc2', '#181614'],
  },
];

export const THEME_MAP: Record<ThemeId, ThemeMeta> = THEMES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ThemeId, ThemeMeta>
);

export const THEME_PAIR_MAP: Record<ThemeId, { dark: ThemeId; light: ThemeId }> = {
  obsidian: { dark: 'obsidian', light: 'quartz' },
  quartz: { dark: 'obsidian', light: 'quartz' },
  aurora: { dark: 'aurora', light: 'glacier' },
  glacier: { dark: 'aurora', light: 'glacier' },
  ocean: { dark: 'ocean', light: 'rose' },
  rose: { dark: 'ocean', light: 'rose' },
};

export function resolveEffectiveThemeId(
  themeId: ThemeId,
  appearanceMode: AppearanceMode | undefined,
  systemIsDark: boolean
): ThemeId {
  const mode = appearanceMode ?? THEME_MAP[themeId]?.mode ?? 'dark';
  const targetMode: 'dark' | 'light' =
    mode === 'system' ? (systemIsDark ? 'dark' : 'light') : mode;
  const pair = THEME_PAIR_MAP[themeId] ?? THEME_PAIR_MAP.obsidian;
  return pair[targetMode];
}

export const PRIORITY_META: Record<
  Priority,
  { label: string; rank: number; color: string; bg: string }
> = {
  urgent: {
    label: 'Urgent',
    rank: 0,
    color: '#e5484d',
    bg: 'rgba(229, 72, 77, 0.14)',
  },
  high: {
    label: 'High',
    rank: 1,
    color: '#e5953c',
    bg: 'rgba(229, 149, 60, 0.14)',
  },
  medium: {
    label: 'Medium',
    rank: 2,
    color: '#8e95a2',
    bg: 'rgba(142, 149, 162, 0.14)',
  },
  low: {
    label: 'Low',
    rank: 3,
    color: '#6b7280',
    bg: 'rgba(107, 114, 128, 0.12)',
  },
};

export const STATUS_META: Record<TaskStatus, { label: string; short: string }> = {
  todo: { label: 'To Do', short: 'To Do' },
  in_progress: { label: 'In Progress', short: 'Doing' },
  done: { label: 'Completed', short: 'Done' },
};

export const CATEGORY_COLORS = [
  '#f4f4f5',
  '#a1a1aa',
  '#e5484d',
  '#e5953c',
  '#46a758',
  '#6e7c91',
  '#9c89b8',
  '#71717a',
];

export function applyThemeToDocument(
  themeId: ThemeId,
  glassIntensity: 'subtle' | 'balanced' | 'ultra',
  reducedMotion: boolean
): void {
  const root = document.documentElement;
  const theme = THEME_MAP[themeId] ?? THEMES[0];
  const prevTheme = root.getAttribute('data-theme');
  if (prevTheme && prevTheme !== theme.id) {
    root.classList.add('theme-morphing');
    window.setTimeout(() => {
      if (root.getAttribute('data-theme') === theme.id) {
        root.classList.remove('theme-morphing');
      }
    }, 680);
  }
  root.style.removeProperty('background-color');
  root.setAttribute('data-theme', theme.id);
  if (theme.mode === 'dark') {
    root.classList.add('dark');
    root.classList.remove('light');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
  }

  const blurMap = {
    subtle: { blur: '16px', sat: '125%' },
    balanced: { blur: '28px', sat: '140%' },
    ultra: { blur: '42px', sat: '165%' },
  }[glassIntensity];
  root.style.setProperty('--glass-blur', blurMap.blur);
  root.style.setProperty('--glass-sat', blurMap.sat);

  if (reducedMotion) {
    root.classList.add('reduce-motion');
  } else {
    root.classList.remove('reduce-motion');
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme.metaColor);
  }
}
