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
  /** Partie locale : la caméra pivote vers le joueur dont c'est le tour. */
  cameraFollow: boolean;
  setSound: (value: boolean) => void;
  setMusic: (value: boolean) => void;
  setQuality: (value: QualitySetting) => void;
  setReduceMotion: (value: ReduceMotionSetting) => void;
  setCameraFollow: (value: boolean) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      sound: true,
      music: false,
      quality: 'auto',
      reduceMotion: 'auto',
      cameraFollow: true,
      setSound: (sound) => set({ sound }),
      setMusic: (music) => set({ music }),
      setQuality: (quality) => set({ quality }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      setCameraFollow: (cameraFollow) => set({ cameraFollow }),
    }),
    {
      name: 'ludo3d-settings-v1',
    },
  ),
);
