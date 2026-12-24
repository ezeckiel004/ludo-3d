export type QualitySetting = 'auto' | 'low' | 'medium' | 'high';
export type QualityTier = 'low' | 'medium' | 'high';

export interface QualityProfile {
  tier: QualityTier;
  dpr: number;
  shadows: boolean;
  shadowMapSize: number;
  bloom: boolean;
  envResolution: number;
  particles: number;
}

export function detectAutoTier(): QualityTier {
  if (typeof window === 'undefined') return 'medium';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const cores = navigator.hardwareConcurrency ?? 8;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const narrow = window.innerWidth < 900;
  if (!coarse && !narrow && cores >= 4) return 'high';
  if ((coarse || narrow) && (cores <= 4 || memory <= 4)) return 'low';
  return 'medium';
}

export function qualityProfile(tier: QualityTier): QualityProfile {
  const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (tier === 'low') {
    return {
      tier,
      dpr: 1,
      shadows: false,
      shadowMapSize: 512,
      bloom: false,
      envResolution: 128,
      particles: 0.45,
    };
  }
  if (tier === 'medium') {
    return {
      tier,
      dpr: Math.min(deviceDpr, 1.5),
      shadows: true,
      shadowMapSize: 1024,
      bloom: false,
      envResolution: 256,
      particles: 0.8,
    };
  }
  return {
    tier,
    dpr: Math.min(deviceDpr, 2),
    shadows: true,
    shadowMapSize: 2048,
    bloom: true,
    envResolution: 256,
    particles: 1,
  };
}

export function resolveQuality(setting: QualitySetting, downgraded: QualityTier | null): QualityProfile {
  const tier: QualityTier = setting === 'auto' ? (downgraded ?? detectAutoTier()) : setting;
  return qualityProfile(tier);
}
