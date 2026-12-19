import { useEffect, useRef } from 'react';
import type { Task } from '../types';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface UseRemindersOptions {
  tasks: Task[];
  remindersEnabled: boolean;
  onTrigger: (task: Task) => void;
}

export function canUseNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestReminderPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!canUseNotifications()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export function useReminders({ tasks, remindersEnabled, onTrigger }: UseRemindersOptions): void {
  const firedRef = useRef<Set<string>>(new Set());
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;

  useEffect(() => {
    if (!remindersEnabled) return;

    const check = () => {
      const now = Date.now();
      for (const task of tasksRef.current) {
        if (task.status === 'done' || !task.reminderAt) continue;
        const dueMs = new Date(task.reminderAt).getTime();
        if (Number.isNaN(dueMs)) continue;
        // Fire only if within the last 12 hours and due now
        if (dueMs <= now && now - dueMs < 12 * 3600_000) {
          const key = `${task.id}:${task.reminderAt}`;
          if (firedRef.current.has(key)) continue;
          firedRef.current.add(key);

          playSound('sync');
          triggerHaptic('complete');
          onTriggerRef.current(task);

          if (canUseNotifications() && Notification.permission === 'granted') {
            try {
              new Notification('ACE Reminder', {
                body: task.title,
                icon: '/pwa-192x192.png',
                tag: key,
              });
            } catch {
              // Fall back to in-app toast handled by onTrigger
            }
          }
        }
      }
    };

    check();
    const id = window.setInterval(check, 20_000);
    return () => clearInterval(id);
  }, [remindersEnabled]);
}
