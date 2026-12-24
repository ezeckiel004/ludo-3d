import { describe, expect, it } from 'vitest';
import {
  HOME_LANE_COORDS,
  TRACK_COORDS,
  coordForProgress,
  gridToWorld,
  stackOffset,
  worldForProgress,
} from '@/game/board';
import { SAFE_CELLS, START_OFFSETS, type Color } from '@/game/constants';

describe('plan du plateau 3D', () => {
  it('contient 52 cases de piste uniques et adjacentes', () => {
    expect(TRACK_COORDS).toHaveLength(52);
    expect(new Set(TRACK_COORDS.map(([c, r]) => `${c}:${r}`)).size).toBe(52);
    for (let i = 0; i < TRACK_COORDS.length; i += 1) {
      const [c1, r1] = TRACK_COORDS[i]!;
      const [c2, r2] = TRACK_COORDS[(i + 1) % TRACK_COORDS.length]!;
      // Quatre virages passent en diagonale autour du centre ; le reste est orthogonal.
      expect(Math.max(Math.abs(c1 - c2), Math.abs(r1 - r2))).toBe(1);
      expect(c1 !== c2 || r1 !== r2).toBe(true);
      expect(c1).toBeGreaterThanOrEqual(0);
      expect(c1).toBeLessThanOrEqual(14);
      expect(r1).toBeGreaterThanOrEqual(0);
      expect(r1).toBeLessThanOrEqual(14);
    }
  });

  it('place les départs et les étoiles aux bons endroits', () => {
    expect(TRACK_COORDS[START_OFFSETS[0]]).toEqual([6, 13]);
    expect(TRACK_COORDS[START_OFFSETS[1]]).toEqual([1, 6]);
    expect(TRACK_COORDS[START_OFFSETS[2]]).toEqual([8, 1]);
    expect(TRACK_COORDS[START_OFFSETS[3]]).toEqual([13, 8]);
    for (const star of [8, 21, 34, 47]) {
      expect(SAFE_CELLS).toContain(star);
      expect(TRACK_COORDS[star]).toBeDefined();
    }
  });

  it('donne 5 cases de couloir final par couleur, sans doublon avec la piste', () => {
    const trackSet = new Set(TRACK_COORDS.map(([c, r]) => `${c}:${r}`));
    for (const color of [0, 1, 2, 3] as Color[]) {
      const lane = HOME_LANE_COORDS[color];
      expect(lane).toHaveLength(5);
      for (const coord of lane) {
        expect(trackSet.has(`${coord[0]}:${coord[1]}`)).toBe(false);
      }
      for (let pos = 51; pos <= 55; pos += 1) {
        expect(coordForProgress(color, pos)).toBeDefined();
      }
      expect(coordForProgress(color, 56)).toBeNull();
      expect(coordForProgress(color, -1)).toBeNull();
    }
  });

  it('convertit les coordonnées et regroupe les pions empilés', () => {
    expect(gridToWorld([7, 7])).toEqual([0, 0]);
    expect(worldForProgress(0, 0)).toEqual([-1, 6]);
    expect(worldForProgress(0, 50)).toEqual([0, 7]);
    expect(worldForProgress(0, 51)).toEqual([0, 6]);
    expect(stackOffset(0, 1)).toEqual([0, 0]);
    expect(stackOffset(0, 2)).not.toEqual(stackOffset(1, 2));
    expect(stackOffset(0, 4)).not.toEqual(stackOffset(2, 4));
  });
});
