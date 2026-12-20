import { useEffect, useState } from 'react';

function readSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function useSystemDarkMode(): boolean {
  const [isDark, setIsDark] = useState<boolean>(readSystemDark);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setIsDark(mq.matches);

    const onChange = (e: MediaQueryListEvent) => {
      setIsDark(e.matches);
    };

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }

    // Legacy mobile WebView fallback
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return isDark;
}
