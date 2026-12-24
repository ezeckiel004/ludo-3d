'use client';

import { useEffect, useState } from 'react';
import { useSettings } from '@/store/useSettings';

export function usePrefersReducedMotion(): boolean {
  const [prefers, setPrefers] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPrefers(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return prefers;
}

export function useReducedMotionSetting(): boolean {
  const setting = useSettings((s) => s.reduceMotion);
  const prefers = usePrefersReducedMotion();
  if (setting === 'on') return true;
  if (setting === 'off') return false;
  return prefers;
}
