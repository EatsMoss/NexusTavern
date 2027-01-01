import { useSyncExternalStore } from 'react';

const listeners = new Set();
let midnightTimer = null;
let lastDay = null;

export function getLocalDaySnapshot() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function scheduleMidnight() {
  if (midnightTimer !== null) clearTimeout(midnightTimer);
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  midnightTimer = setTimeout(refreshLocalDay, Math.max(1, midnight.getTime() - now.getTime()));
}

function refreshLocalDay() {
  const nextDay = getLocalDaySnapshot();
  if (nextDay !== lastDay) {
    lastDay = nextDay;
    listeners.forEach((listener) => listener());
  }
  scheduleMidnight();
}

/** Share one calendar-day timer across all mounted chronological feeds. */
export function subscribeLocalDay(listener) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  listeners.add(listener);
  if (listeners.size === 1) {
    lastDay = getLocalDaySnapshot();
    scheduleMidnight();
    window.addEventListener('focus', refreshLocalDay);
    document.addEventListener('visibilitychange', refreshLocalDay);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(midnightTimer);
      midnightTimer = null;
      window.removeEventListener('focus', refreshLocalDay);
      document.removeEventListener('visibilitychange', refreshLocalDay);
    }
  };
}

export function useLocalDay() {
  return useSyncExternalStore(subscribeLocalDay, getLocalDaySnapshot, getLocalDaySnapshot);
}