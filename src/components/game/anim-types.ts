import type { Color } from '@/game/constants';
import type { CaptureRef } from '@/game/types';

export interface RollAnim {
  kind: 'roll';
  face: number;
  /** Règles africaines : second dé. */
  face2?: number;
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
  dice2?: number | null;
  /** Couloir dont les cases (51..55) servent à dessiner le trajet (couloir adverse). */
  lane?: Color | null;
  captures: CaptureRef[];
  finished: boolean;
  entered: boolean;
  /** Règles africaines : base adverse d'où revient le pion récupéré. */
  capturedFrom?: Color | null;
  /** Récupération : le pion vole de la base adverse vers sa propre base. */
  recovered?: boolean;
  start: number;
  stepDuration: number;
  landingAt: number;
  duration: number;
  nonce: number;
}

export type SceneAnim = RollAnim | MoveAnim | null;

export type SfxCallback = (name: import('@/lib/sound').SfxName) => void;
