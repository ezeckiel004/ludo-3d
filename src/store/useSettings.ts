'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type QualitySetting = 'auto' | 'low' | 'medium' | 'high';
export type ReduceMotionSetting = 'auto' | 'on' | 'off';

interface SettingsState {
  sound: boolean;
  music: boolean;
  quality: QualitySetting;
  reduceMotion: ReduceMotionSetting;
  setSound: (value: boolean) => void;
  setMusic: (value: boolean) => void;
  setQuality: (value: QualitySetting) => void;
  setReduceMotion: (value: ReduceMotionSetting) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      sound: true,
      music: false,
      quality: 'auto',
      reduceMotion: 'auto',
      setSound: (sound) => set({ sound }),
      setMusic: (music) => set({ music }),
      setQuality: (quality) => set({ quality }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
    }),
    {
      name: 'ludo3d-settings-v1',
    },
  ),
);
