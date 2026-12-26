import { FINISH_POSITION, START_OFFSETS, type Color } from './constants';

export type GridCoord = readonly [col: number, row: number];

/**
 * Piste commune de 52 cases, vue de dessus (colonne, ligne), de 0 à 14.
 * L'ordre suit le sens horaire. Les index 0, 13, 26 et 39 sont les départs.
 */
export const TRACK_COORDS: readonly GridCoord[] = [
  [6, 13],
  [6, 12],
  [6, 11],
  [6, 10],
  [6, 9],
  [5, 8],
  [4, 8],
  [3, 8],
  [2, 8],
  [1, 8],
  [0, 8],
  [0, 7],
  [0, 6],
  [1, 6],
  [2, 6],
  [3, 6],
  [4, 6],
  [5, 6],
  [6, 5],
  [6, 4],
  [6, 3],
  [6, 2],
  [6, 1],
  [6, 0],
  [7, 0],
  [8, 0],
  [8, 1],
  [8, 2],
  [8, 3],
  [8, 4],
  [8, 5],
  [9, 6],
  [10, 6],
  [11, 6],
  [12, 6],
  [13, 6],
  [14, 6],
  [14, 7],
  [14, 8],
  [13, 8],
  [12, 8],
  [11, 8],
  [10, 8],
  [9, 8],
  [8, 9],
  [8, 10],
  [8, 11],
  [8, 12],
  [8, 13],
  [8, 14],
  [7, 14],
  [6, 14],
] as const;

/** Couloirs finaux : 5 cases (progressions 51 à 55). */
export const HOME_LANE_COORDS: Record<Color, readonly GridCoord[]> = {
  0: [
    [7, 13],
    [7, 12],
    [7, 11],
    [7, 10],
    [7, 9],
  ],
  1: [
    [1, 7],
    [2, 7],
    [3, 7],
    [4, 7],
    [5, 7],
  ],
  2: [
    [7, 1],
    [7, 2],
    [7, 3],
    [7, 4],
    [7, 5],
  ],
  3: [
    [13, 7],
    [12, 7],
    [11, 7],
    [10, 7],
    [9, 7],
  ],
};

/** Ancrage de l'arrivée dans le triangle central, par couleur. */
export const FINISH_ANCHOR: Record<Color, readonly [x: number, z: number]> = {
  0: [0, 1.45],
  1: [-1.45, 0],
  2: [0, -1.45],
  3: [1.45, 0],
};

/** Emplacements de base des 4 pions, en coordonnées monde (x, z). */
export const BASE_SLOTS: Record<Color, readonly (readonly [x: number, z: number])[]> = {
  0: [
    [-5.6, 2.6],
    [-2.4, 2.6],
    [-5.6, 5.4],
    [-2.4, 5.4],
  ],
  1: [
    [-5.6, -5.4],
    [-2.4, -5.4],
    [-5.6, -2.6],
    [-2.4, -2.6],
  ],
  2: [
    [2.4, -5.4],
    [5.6, -5.4],
    [2.4, -2.6],
    [5.6, -2.6],
  ],
  3: [
    [2.4, 2.6],
    [5.6, 2.6],
    [2.4, 5.4],
    [5.6, 5.4],
  ],
};

/** Coins extérieurs des zones de base (x, z), pour le rendu 3D. */
export const HOME_AREAS: Record<Color, { minX: number; maxX: number; minZ: number; maxZ: number }> = {
  0: { minX: -7, maxX: -1.6, minZ: 1.6, maxZ: 7 },
  1: { minX: -7, maxX: -1.6, minZ: -7, maxZ: -1.6 },
  2: { minX: 1.6, maxX: 7, minZ: -7, maxZ: -1.6 },
  3: { minX: 1.6, maxX: 7, minZ: 1.6, maxZ: 7 },
};

export function gridToWorld(coord: GridCoord): [number, number] {
  return [coord[0] - 7, coord[1] - 7];
}

/** Case (colonne, ligne) d'un pion sur la piste ou le couloir. */
export function coordForProgress(color: Color, pos: number): GridCoord | null {
  if (pos < 0 || pos === FINISH_POSITION) return null;
  if (pos <= 50) {
    const cell = (START_OFFSETS[color] + pos) % TRACK_COORDS.length;
    return TRACK_COORDS[cell] ?? null;
  }
  return HOME_LANE_COORDS[color][pos - 51] ?? null;
}

/** Position monde de base, au centre de la case (x, z). */
export function worldForProgress(color: Color, pos: number): [number, number] | null {
  const coord = coordForProgress(color, pos);
  return coord ? gridToWorld(coord) : null;
}

/** Case (colonne, ligne) de la piste commune pour un décalage quelconque (négatif = derrière le départ). */
export function trackCoordForOffset(color: Color, offset: number): GridCoord | null {
  const cell =
    (((START_OFFSETS[color] + offset) % TRACK_COORDS.length) + TRACK_COORDS.length) % TRACK_COORDS.length;
  return TRACK_COORDS[cell] ?? null;
}

/** Position monde sur la piste commune pour un décalage quelconque (négatif = derrière le départ). */
export function worldForTrackOffset(color: Color, offset: number): [number, number] | null {
  const coord = trackCoordForOffset(color, offset);
  return coord ? gridToWorld(coord) : null;
}

/** Position monde d'un pion dans sa base. */
export function baseSlot(color: Color, pawnId: number): [number, number] {
  const slot = BASE_SLOTS[color][pawnId % 4]!;
  return [slot[0], slot[1]];
}

/** Clé de regroupement pour empiler les pions sur une même case. */
export function cellKey(color: Color, pos: number): string {
  if (pos === -1) return `base-${color}`;
  if (pos === FINISH_POSITION) return `finish-${color}`;
  const coord = coordForProgress(color, pos);
  return coord ? `${coord[0]}:${coord[1]}` : `unknown-${pos}`;
}

/** Décalage circulaire pour plusieurs pions sur une même case. */
export function stackOffset(index: number, count: number): [number, number] {
  if (count <= 1) return [0, 0];
  const radius = count === 2 ? 0.19 : count === 3 ? 0.23 : 0.26;
  const angle = (index / count) * Math.PI * 2 + Math.PI / 4;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}
