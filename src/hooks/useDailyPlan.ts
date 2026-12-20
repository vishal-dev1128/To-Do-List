import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyPlanEntry, TimeBlock } from '../types';
import { generateId, todayISO } from '../lib/quickParse';
import {
  CORRUPT_BACKUP_KEYS,
  CURRENT_SCHEMA_VERSION,
  STORAGE_KEYS,
  readVersioned,
  subscribeStorageEvent,
  writeVersioned,
} from '../lib/storageService';

interface DailyPlanState {
  plansByDate: Record<string, DailyPlanEntry>;
  timeBlocks: TimeBlock[];
}

function clampStartMinute(mins: number): number {
  const rounded = Math.round(mins / 15) * 15;
  return Math.max(360, Math.min(1350, rounded)); // 06:00 to 22:30
}

function clampDuration(mins: number): number {
  const rounded = Math.round(mins / 15) * 15;
  return Math.max(15, Math.min(360, rounded));
}

export function formatMinuteLabel(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatMinuteShort(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function timeInputToMinute(val: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(val.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function formatDurationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hrs = minutes / 60;
  return Number.isInteger(hrs) ? `${hrs}h` : `${minutes}m`;
}

function validateDailyPlanState(data: unknown): DailyPlanState | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const parsed = data as Partial<DailyPlanState>;
  const plansByDate: Record<string, DailyPlanEntry> = {};
  if (parsed.plansByDate && typeof parsed.plansByDate === 'object' && !Array.isArray(parsed.plansByDate)) {
    for (const [dateKey, entry] of Object.entries(parsed.plansByDate)) {
      if (!entry || typeof entry !== 'object') continue;
      plansByDate[dateKey] = {
        date: typeof entry.date === 'string' ? entry.date : dateKey,
        topThreeIds: Array.isArray(entry.topThreeIds)
          ? entry.topThreeIds.filter((x): x is string => typeof x === 'string').slice(0, 3)
          : [],
        intention: typeof entry.intention === 'string' ? entry.intention.slice(0, 140) : '',
        completedRitualAt:
          typeof entry.completedRitualAt === 'number' ? entry.completedRitualAt : null,
      };
    }
  }
  const timeBlocks: TimeBlock[] = Array.isArray(parsed.timeBlocks)
    ? parsed.timeBlocks
        .filter(
          (b): b is TimeBlock =>
            Boolean(b) &&
            typeof b.id === 'string' &&
            typeof b.taskId === 'string' &&
            typeof b.date === 'string' &&
            typeof b.startMinute === 'number' &&
            typeof b.durationMinutes === 'number'
        )
        .map((b) => ({
          ...b,
          startMinute: clampStartMinute(b.startMinute),
          durationMinutes: clampDuration(b.durationMinutes),
        }))
    : [];
  return { plansByDate, timeBlocks };
}

function loadStateResult() {
  return readVersioned<DailyPlanState>({
    key: STORAGE_KEYS.dailyPlan,
    corruptBackupKey: CORRUPT_BACKUP_KEYS.dailyPlan,
    fallback: () => ({ plansByDate: {}, timeBlocks: [] }),
    validate: validateDailyPlanState,
  });
}

export function useDailyPlan() {
  const initialRef = useRef<ReturnType<typeof loadStateResult> | null>(null);
  if (!initialRef.current) {
    initialRef.current = loadStateResult();
  }
  const [state, setState] = useState<DailyPlanState>(() => initialRef.current!.value);
  const isHydratedRef = useRef(false);
  const skipWriteRef = useRef(initialRef.current.recoveredFromCorruption);
  const crossTabRef = useRef(false);

  useEffect(() => {
    isHydratedRef.current = true;
    return subscribeStorageEvent([STORAGE_KEYS.dailyPlan], (evt) => {
      const valid = validateDailyPlanState(evt.data);
      if (!valid) return;
      crossTabRef.current = true;
      skipWriteRef.current = false;
      setState(valid);
    });
  }, []);

  useEffect(() => {
    if (!isHydratedRef.current) return;
    if (crossTabRef.current) {
      crossTabRef.current = false;
      return;
    }
    if (skipWriteRef.current) {
      if (state === initialRef.current?.value) return;
      skipWriteRef.current = false;
    }
    writeVersioned(STORAGE_KEYS.dailyPlan, state, CURRENT_SCHEMA_VERSION);
  }, [state]);

  const getPlanForDate = useCallback(
    (date = todayISO()): DailyPlanEntry => {
      return (
        state.plansByDate[date] ?? {
          date,
          topThreeIds: [],
          intention: '',
          completedRitualAt: null,
        }
      );
    },
    [state.plansByDate]
  );

  const getBlocksForDate = useCallback(
    (date = todayISO()): TimeBlock[] => {
      return state.timeBlocks
        .filter((b) => b.date === date)
        .sort((a, b) => a.startMinute - b.startMinute);
    },
    [state.timeBlocks]
  );

  const getTaskBlock = useCallback(
    (taskId: string, date = todayISO()): TimeBlock | null => {
      return (
        state.timeBlocks.find((b) => b.taskId === taskId && b.date === date) ?? null
      );
    },
    [state.timeBlocks]
  );

  const isTaskInTopThree = useCallback(
    (taskId: string, date = todayISO()): boolean => {
      const plan = state.plansByDate[date];
      return Boolean(plan && plan.topThreeIds.includes(taskId));
    },
    [state.plansByDate]
  );

  const setTopThree = useCallback((taskIds: string[], date = todayISO()) => {
    const unique = Array.from(new Set(taskIds)).slice(0, 3);
    setState((prev) => {
      const existing = prev.plansByDate[date] ?? {
        date,
        topThreeIds: [],
        intention: '',
        completedRitualAt: null,
      };
      return {
        ...prev,
        plansByDate: {
          ...prev.plansByDate,
          [date]: {
            ...existing,
            topThreeIds: unique,
          },
        },
      };
    });
  }, []);

  const pinToTopThree = useCallback((taskId: string, date = todayISO()): boolean => {
    let added = false;
    setState((prev) => {
      const existing = prev.plansByDate[date] ?? {
        date,
        topThreeIds: [],
        intention: '',
        completedRitualAt: null,
      };
      if (existing.topThreeIds.includes(taskId)) {
        added = true;
        return prev;
      }
      if (existing.topThreeIds.length >= 3) {
        return prev;
      }
      added = true;
      return {
        ...prev,
        plansByDate: {
          ...prev.plansByDate,
          [date]: {
            ...existing,
            topThreeIds: [...existing.topThreeIds, taskId],
          },
        },
      };
    });
    return added;
  }, []);

  const unpinFromTopThree = useCallback((taskId: string, date = todayISO()) => {
    setState((prev) => {
      const existing = prev.plansByDate[date];
      if (!existing || !existing.topThreeIds.includes(taskId)) return prev;
      return {
        ...prev,
        plansByDate: {
          ...prev.plansByDate,
          [date]: {
            ...existing,
            topThreeIds: existing.topThreeIds.filter((id) => id !== taskId),
          },
        },
      };
    });
  }, []);

  const toggleTopThree = useCallback(
    (taskId: string, date = todayISO()): { pinned: boolean; limitReached: boolean } => {
      const current = state.plansByDate[date]?.topThreeIds ?? [];
      if (current.includes(taskId)) {
        unpinFromTopThree(taskId, date);
        return { pinned: false, limitReached: false };
      }
      if (current.length >= 3) {
        return { pinned: false, limitReached: true };
      }
      pinToTopThree(taskId, date);
      return { pinned: true, limitReached: false };
    },
    [state.plansByDate, pinToTopThree, unpinFromTopThree]
  );

  const setDailyIntention = useCallback((intention: string, date = todayISO()) => {
    const clean = intention.slice(0, 140);
    setState((prev) => {
      const existing = prev.plansByDate[date] ?? {
        date,
        topThreeIds: [],
        intention: '',
        completedRitualAt: null,
      };
      return {
        ...prev,
        plansByDate: {
          ...prev.plansByDate,
          [date]: {
            ...existing,
            intention: clean,
          },
        },
      };
    });
  }, []);

  const completeRitual = useCallback((date = todayISO()) => {
    setState((prev) => {
      const existing = prev.plansByDate[date] ?? {
        date,
        topThreeIds: [],
        intention: '',
        completedRitualAt: null,
      };
      return {
        ...prev,
        plansByDate: {
          ...prev.plansByDate,
          [date]: {
            ...existing,
            completedRitualAt: Date.now(),
          },
        },
      };
    });
  }, []);

  const findNextOpenMinute = useCallback(
    (date = todayISO(), preferredStart?: number, durationMinutes = 60): number => {
      const dayBlocks = state.timeBlocks
        .filter((b) => b.date === date)
        .sort((a, b) => a.startMinute - b.startMinute);

      const now = new Date();
      const today = todayISO();
      const defaultStart =
        preferredStart ??
        (date === today
          ? Math.max(540, Math.min(1200, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30))
          : 540); // 9:00 AM

      for (let candidate = defaultStart; candidate <= 1290; candidate += 30) {
        const end = candidate + durationMinutes;
        const overlaps = dayBlocks.some(
          (b) => candidate < b.startMinute + b.durationMinutes && end > b.startMinute
        );
        if (!overlaps) return clampStartMinute(candidate);
      }
      return clampStartMinute(defaultStart);
    },
    [state.timeBlocks]
  );

  const upsertTimeBlock = useCallback(
    (input: { taskId: string; date: string; startMinute: number; durationMinutes?: number }) => {
      const startMinute = clampStartMinute(input.startMinute);
      const durationMinutes = clampDuration(input.durationMinutes ?? 60);
      setState((prev) => {
        const existingIdx = prev.timeBlocks.findIndex(
          (b) => b.taskId === input.taskId && b.date === input.date
        );
        if (existingIdx !== -1) {
          const next = [...prev.timeBlocks];
          next[existingIdx] = {
            ...next[existingIdx],
            startMinute,
            durationMinutes:
              input.durationMinutes !== undefined
                ? durationMinutes
                : next[existingIdx].durationMinutes,
          };
          return { ...prev, timeBlocks: next };
        }
        const block: TimeBlock = {
          id: generateId('blk'),
          taskId: input.taskId,
          date: input.date,
          startMinute,
          durationMinutes,
        };
        return { ...prev, timeBlocks: [...prev.timeBlocks, block] };
      });
    },
    []
  );

  const moveTimeBlock = useCallback((blockId: string, startMinute: number) => {
    const nextStart = clampStartMinute(startMinute);
    setState((prev) => ({
      ...prev,
      timeBlocks: prev.timeBlocks.map((b) =>
        b.id === blockId ? { ...b, startMinute: nextStart } : b
      ),
    }));
  }, []);

  const resizeTimeBlock = useCallback((blockId: string, durationMinutes: number) => {
    const nextDur = clampDuration(durationMinutes);
    setState((prev) => ({
      ...prev,
      timeBlocks: prev.timeBlocks.map((b) =>
        b.id === blockId ? { ...b, durationMinutes: nextDur } : b
      ),
    }));
  }, []);

  const removeTimeBlock = useCallback((blockId: string) => {
    setState((prev) => ({
      ...prev,
      timeBlocks: prev.timeBlocks.filter((b) => b.id !== blockId),
    }));
  }, []);

  const removeTaskTimeBlocks = useCallback((taskId: string, date?: string) => {
    setState((prev) => ({
      ...prev,
      timeBlocks: prev.timeBlocks.filter(
        (b) => !(b.taskId === taskId && (!date || b.date === date))
      ),
    }));
  }, []);

  const cleanupTaskReferences = useCallback((taskId: string) => {
    setState((prev) => {
      const nextPlans: Record<string, DailyPlanEntry> = {};
      for (const [d, entry] of Object.entries(prev.plansByDate)) {
        nextPlans[d] = {
          ...entry,
          topThreeIds: entry.topThreeIds.filter((id) => id !== taskId),
        };
      }
      return {
        plansByDate: nextPlans,
        timeBlocks: prev.timeBlocks.filter((b) => b.taskId !== taskId),
      };
    });
  }, []);

  return {
    plansByDate: state.plansByDate,
    timeBlocks: state.timeBlocks,
    getPlanForDate,
    getBlocksForDate,
    getTaskBlock,
    isTaskInTopThree,
    setTopThree,
    pinToTopThree,
    unpinFromTopThree,
    toggleTopThree,
    setDailyIntention,
    completeRitual,
    findNextOpenMinute,
    upsertTimeBlock,
    moveTimeBlock,
    resizeTimeBlock,
    removeTimeBlock,
    removeTaskTimeBlocks,
    cleanupTaskReferences,
  };
}
