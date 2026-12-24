'use client';

import { create } from 'zustand';
import { apiFetch, ApiError } from '@/lib/api';
import type { ProfileData } from '@/lib/catalog';

type ProfileStatus = 'idle' | 'loading' | 'ready' | 'needs_guest' | 'error';

interface ProfileState {
  status: ProfileStatus;
  profile: ProfileData | null;
  error: string | null;
  fetchProfile: () => Promise<ProfileData | null>;
  setProfile: (profile: ProfileData | null) => void;
  clear: () => void;
}

export const useProfileStore = create<ProfileState>((set, get) => ({
  status: 'idle',
  profile: null,
  error: null,
  fetchProfile: async () => {
    if (get().status === 'idle') set({ status: 'loading' });
    try {
      const data = await apiFetch<{ profile: ProfileData | null; needsGuest: boolean }>('/api/profile');
      if (data.profile) {
        set({ status: 'ready', profile: data.profile, error: null });
        return data.profile;
      }
      set({ status: 'needs_guest', profile: null, error: null });
      return null;
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : 'Impossible de charger le profil pour le moment.';
      set({ status: 'error', error: message });
      return null;
    }
  },
  setProfile: (profile) => set({ profile, status: profile ? 'ready' : 'needs_guest', error: null }),
  clear: () => set({ status: 'idle', profile: null, error: null }),
}));
