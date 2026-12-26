export type Color = 0 | 1 | 2 | 3;

export const COLORS: readonly Color[] = [0, 1, 2, 3] as const;

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export const COLOR_NAMES: Record<Color, string> = {
  0: 'Rubis',
  1: 'Émeraude',
  2: 'Soleil',
  3: 'Saphir',
};

export const COLOR_HEX: Record<Color, string> = {
  0: '#E5383B',
  1: '#2DBE60',
  2: '#FFC22E',
  3: '#2F7DF6',
};

/** Symbole distinct par couleur, lisible par les daltoniens. */
export const COLOR_SYMBOLS: Record<Color, string> = {
  0: '◆',
  1: '▲',
  2: '●',
  3: '■',
};

export const COLOR_DARK_HEX: Record<Color, string> = {
  0: '#8E1B1E',
  1: '#156B33',
  2: '#A56F00',
  3: '#17489B',
};

export const START_OFFSETS: Record<Color, number> = { 0: 0, 1: 13, 2: 26, 3: 39 };

/** Les 4 départs et les 4 étoiles. */
export const SAFE_CELLS: readonly number[] = [0, 13, 26, 39, 8, 21, 34, 47] as const;
export const STAR_CELLS: readonly number[] = [8, 21, 34, 47] as const;

export const TRACK_LENGTH = 52;
/** 0 à 50 sur la piste, 51 à 55 dans le couloir, 56 = arrivée. */
export const HOME_LANE_START = 51;
export const FINISH_POSITION = 56;
/** Marqueur de base pour les chemins d'animation (un pion sorti de base part de là). */
export const BASE_PATH_POSITION = -100;
export const PAWNS_PER_PLAYER = 4;

export const ONLINE_TURN_MS = 30_000;
export const ONLINE_MISSED_TURNS_FOR_BOT = 3;
export const AUTO_MOVE_DELAY_MS = 700;
