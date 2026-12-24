import type { Color } from '@/game/constants';
import type { CaptureRef } from '@/game/types';

export interface RollAnim {
  kind: 'roll';
  face: number;
  start: number;
  duration: number;
  nonce: number;
}

export interface MoveAnim {
  kind: 'move';
  color: Color;
  pawnId: number;
  from: number;
  to: number;
  path: number[];
  dice: number | null;
  captures: CaptureRef[];
  finished: boolean;
  entered: boolean;
  start: number;
  stepDuration: number;
  landingAt: number;
  duration: number;
  nonce: number;
}

export type SceneAnim = RollAnim | MoveAnim | null;

export type SfxCallback = (name: import('@/lib/sound').SfxName) => void;
