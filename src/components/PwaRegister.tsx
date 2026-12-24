'use client';

import { useEffect, useState } from 'react';
import { useSettings } from '@/store/useSettings';
import { sound } from '@/lib/sound';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const PWA_EVENT = 'ludo:pwa-prompt';

export function usePwaInstall(): { canInstall: boolean; install: () => Promise<void> } {
  const [canInstall, setCanInstall] = useState(false);

  useEffect(() => {
    const update = () => setCanInstall(Boolean(deferredPrompt));
    window.addEventListener(PWA_EVENT, update);
    window.addEventListener('appinstalled', update);
    update();
    return () => {
      window.removeEventListener(PWA_EVENT, update);
      window.removeEventListener('appinstalled', update);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => undefined);
    deferredPrompt = null;
    window.dispatchEvent(new Event(PWA_EVENT));
  };

  return { canInstall, install };
}

/** Enregistre le service worker, capte l'invite d'installation et applique les réglages audio. */
export function PwaRegister() {
  const soundOn = useSettings((s) => s.sound);
  const musicOn = useSettings((s) => s.music);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      deferredPrompt = event as BeforeInstallPromptEvent;
      window.dispatchEvent(new Event(PWA_EVENT));
    };
    const onInstalled = () => {
      deferredPrompt = null;
      window.dispatchEvent(new Event(PWA_EVENT));
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    sound.setSfxEnabled(soundOn);
    sound.setMusicEnabled(musicOn);
  }, [soundOn, musicOn]);

  useEffect(() => {
    const unlock = () => {
      sound.unlock();
      if (useSettings.getState().music) sound.startMusic();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  return null;
}
