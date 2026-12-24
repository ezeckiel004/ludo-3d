import type { BotDifficulty, Color } from '@/game/constants';
import { normalizeRoomRules, type RoomRules } from '@/lib/catalog';

export type LocalGameMode = 'local' | 'bot';
export interface LocalGameSetup {
  mode: LocalGameMode;
  /** Nombre total de joueurs (humains en local, humain + bots en mode ordinateur). */
  players: number;
  names: string[];
  difficulty: BotDifficulty;
  /** Règles choisies à la création de la partie. */
  rules: RoomRules;
}

const STORAGE_KEY = 'ludo3d-setup-v1';

export const BOT_NAMES = ['Ada', 'Nova', 'Turing', 'Pixel'];

export function defaultLocalColors(players: number): Color[] {
  if (players <= 2) return [0, 2];
  if (players === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}

export function buildSetup(
  mode: LocalGameMode,
  players: number,
  names: string[],
  difficulty: BotDifficulty,
  rules?: Partial<RoomRules> | null,
): LocalGameSetup {
  const count = Math.min(4, Math.max(2, players));
  return {
    mode,
    players: count,
    names: Array.from({ length: count }, (_, i) => (names[i]?.trim() || (mode === 'bot' ? (i === 0 ? 'Toi' : BOT_NAMES[i - 1] ?? `Bot ${i}`) : `Joueur ${i + 1}`)).slice(0, 20)),
    difficulty,
    rules: normalizeRoomRules(rules),
  };
}

export function saveSetup(setup: LocalGameSetup): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(setup));
  } catch {
    /* stockage indisponible : le jeu reste utilisable sans sauvegarde */
  }
}

export function loadSetup(): LocalGameSetup | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalGameSetup>;
    if (parsed.mode !== 'local' && parsed.mode !== 'bot') return null;
    const players = Number(parsed.players);
    if (!Number.isInteger(players) || players < 2 || players > 4) return null;
    const names = Array.isArray(parsed.names) ? parsed.names.map((n) => String(n).slice(0, 20)) : [];
    const difficulty: BotDifficulty = parsed.difficulty === 'easy' || parsed.difficulty === 'hard' ? parsed.difficulty : 'medium';
    return buildSetup(parsed.mode, players, names, difficulty, parsed.rules ?? null);
  } catch {
    return null;
  }
}

/** Tire un dé local (1..6) avec crypto si disponible. */
export function randomLocalDice(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    const limit = Math.floor(0x1_0000_0000 / 6) * 6;
    let value = 0;
    do {
      crypto.getRandomValues(buffer);
      value = buffer[0]!;
    } while (value >= limit);
    return (value % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}
