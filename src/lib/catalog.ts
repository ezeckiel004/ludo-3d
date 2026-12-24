import type { Color } from '@/game/constants';
import type { GameRules, RulesetId } from '@/game/types';

/* -------------------------------------------------------------------------- */
/*  Progression, niveaux et récompenses                                        */
/* -------------------------------------------------------------------------- */

export const XP_REWARDS = {
  gameCompleted: 50,
  victory: 150,
  second: 75,
  capture: 10,
  pawnHome: 15,
} as const;

export type XpKind = 'game_completed' | 'victory' | 'second' | 'capture' | 'pawn_home' | 'achievement';

/** XP nécessaire pour passer du niveau N au niveau N+1. */
export function xpForNextLevel(level: number): number {
  return 100 * Math.max(1, level);
}

/** XP cumulé au début du niveau N (niveau 1 = 0). */
export function totalXpForLevel(level: number): number {
  const n = Math.max(1, level);
  return 50 * (n - 1) * n;
}

export function levelFromXp(xp: number): number {
  const safe = Math.max(0, Math.floor(xp));
  let level = 1;
  while (safe >= totalXpForLevel(level + 1)) level += 1;
  return level;
}

export function levelProgress(xp: number): { level: number; xpInLevel: number; xpForNext: number; pct: number } {
  const level = levelFromXp(xp);
  const xpInLevel = xp - totalXpForLevel(level);
  const xpForNext = xpForNextLevel(level);
  return { level, xpInLevel, xpForNext, pct: Math.min(100, Math.max(0, (xpInLevel / xpForNext) * 100)) };
}

/** Pièces offertes en atteignant un niveau (à partir du niveau 2). */
export function coinsForLevel(level: number): number {
  if (level <= 1) return 0;
  return 100 + (level - 1) * 25;
}

export const DAILY_BASE_COINS = 40;
export const DAILY_STREAK_BONUS = 15;
export const DAILY_MAX_STREAK_BONUS = 7;

export function dailyRewardCoins(streak: number): number {
  const effective = Math.min(Math.max(1, streak), DAILY_MAX_STREAK_BONUS);
  return DAILY_BASE_COINS + (effective - 1) * DAILY_STREAK_BONUS;
}

export const WELCOME_COINS = 150;

/* -------------------------------------------------------------------------- */
/*  Cosmétiques                                                               */
/* -------------------------------------------------------------------------- */

export type CosmeticType = 'pion_skin' | 'dice_skin' | 'board_skin';

export type PionSkin = 'classique' | 'nacre' | 'or_royal' | 'neon' | 'glace';
export type DiceSkin = 'ivoire' | 'rubis' | 'or' | 'cosmique' | 'menthe';
export type BoardSkin = 'bois' | 'nuit' | 'ivoire_or';

export interface CosmeticDef {
  id: string;
  type: CosmeticType;
  skin: string;
  name: string;
  description: string;
  /** 0 si débloqué par niveau ou offert. */
  cost: number;
  /** Niveau requis ; null = achat en pièces uniquement. */
  unlockLevel: number | null;
  rarity: 'commun' | 'rare' | 'epique' | 'legendaire';
  swatch: [string, string, string];
}

export const COSMETICS: CosmeticDef[] = [
  {
    id: 'pion_classique',
    type: 'pion_skin',
    skin: 'classique',
    name: 'Résine classique',
    description: 'Le poli d’origine : résine colorée et reflets doux.',
    cost: 0,
    unlockLevel: 1,
    rarity: 'commun',
    swatch: ['#E5383B', '#2DBE60', '#FFC22E'],
  },
  {
    id: 'pion_nacre',
    type: 'pion_skin',
    skin: 'nacre',
    name: 'Nacre',
    description: 'Reflets irisés de coquillage, toucher satiné.',
    cost: 0,
    unlockLevel: 2,
    rarity: 'rare',
    swatch: ['#FFD6DC', '#CFF3DE', '#FFE9B8'],
  },
  {
    id: 'pion_glace',
    type: 'pion_skin',
    skin: 'glace',
    name: 'Cristal de glace',
    description: 'Pions translucides taillés dans le verre froid.',
    cost: 650,
    unlockLevel: null,
    rarity: 'epique',
    swatch: ['#BDEBFF', '#C9FFE5', '#FFF1BF'],
  },
  {
    id: 'pion_or_royal',
    type: 'pion_skin',
    skin: 'or_royal',
    name: 'Or royal',
    description: 'Une finition dorée éclatante pour les champions.',
    cost: 0,
    unlockLevel: 5,
    rarity: 'legendaire',
    swatch: ['#F5C451', '#FFE08A', '#B98A24'],
  },
  {
    id: 'pion_neon',
    type: 'pion_skin',
    skin: 'neon',
    name: 'Néon nocturne',
    description: 'Des pions luminescents qui brillent dans le noir.',
    cost: 750,
    unlockLevel: null,
    rarity: 'epique',
    swatch: ['#FF4D6D', '#3DFFA2', '#FFE14D'],
  },
  {
    id: 'dice_ivoire',
    type: 'dice_skin',
    skin: 'ivoire',
    name: 'Ivoire ivoire',
    description: 'Le dé classique, crème et points d’encre.',
    cost: 0,
    unlockLevel: 1,
    rarity: 'commun',
    swatch: ['#FFF6E5', '#0F1530', '#F5C451'],
  },
  {
    id: 'dice_rubis',
    type: 'dice_skin',
    skin: 'rubis',
    name: 'Dé rubis',
    description: 'Rouge profond, points dorés, très chic.',
    cost: 0,
    unlockLevel: 3,
    rarity: 'rare',
    swatch: ['#B71F2A', '#F5C451', '#FFD9DD'],
  },
  {
    id: 'dice_or',
    type: 'dice_skin',
    skin: 'or',
    name: 'Dé en or',
    description: 'Métal précieux poli, réservé aux habitués.',
    cost: 0,
    unlockLevel: 6,
    rarity: 'legendaire',
    swatch: ['#F5C451', '#FFF1BD', '#7A5310'],
  },
  {
    id: 'dice_cosmique',
    type: 'dice_skin',
    skin: 'cosmique',
    name: 'Dé cosmique',
    description: 'Bleu nuit constellé, comme tombé du ciel.',
    cost: 900,
    unlockLevel: null,
    rarity: 'epique',
    swatch: ['#2A1E66', '#8F7BFF', '#FFF6E5'],
  },
  {
    id: 'dice_menthe',
    type: 'dice_skin',
    skin: 'menthe',
    name: 'Dé menthe fraîche',
    description: 'Vert d’eau pétillant et points nacrés.',
    cost: 450,
    unlockLevel: null,
    rarity: 'rare',
    swatch: ['#9BE8C5', '#0F5132', '#FFF6E5'],
  },
  {
    id: 'board_bois',
    type: 'board_skin',
    skin: 'bois',
    name: 'Bois & ivoire',
    description: 'Le plateau en bois verni, chaleureux et intemporel.',
    cost: 0,
    unlockLevel: 1,
    rarity: 'commun',
    swatch: ['#7A4224', '#F6ECD8', '#D8A743'],
  },
  {
    id: 'board_nuit',
    type: 'board_skin',
    skin: 'nuit',
    name: 'Nuit étoilée',
    description: 'Bleu nuit profond, cases indigo et liserés d’or.',
    cost: 0,
    unlockLevel: 4,
    rarity: 'rare',
    swatch: ['#121938', '#3B467A', '#F5C451'],
  },
  {
    id: 'board_ivoire_or',
    type: 'board_skin',
    skin: 'ivoire_or',
    name: 'Ivoire & or',
    description: 'Un plateau clair de palace, doré à la feuille.',
    cost: 850,
    unlockLevel: null,
    rarity: 'epique',
    swatch: ['#EADFC7', '#FFFBF0', '#C9962E'],
  },
];

export const DEFAULT_EQUIPPED: Record<CosmeticType, string> = {
  pion_skin: 'pion_classique',
  dice_skin: 'dice_ivoire',
  board_skin: 'board_bois',
};

export const STARTER_COSMETIC_IDS: string[] = COSMETICS.filter(
  (item) => item.cost === 0 && item.unlockLevel !== null && item.unlockLevel <= 1,
).map((item) => item.id);

export const COSMETIC_TYPE_LABELS: Record<CosmeticType, string> = {
  pion_skin: 'Pions',
  dice_skin: 'Dés',
  board_skin: 'Plateaux',
};

export function getCosmetic(id: string): CosmeticDef | undefined {
  return COSMETICS.find((item) => item.id === id);
}

export function skinOf(equipped: Record<CosmeticType, string>, type: CosmeticType): string {
  return getCosmetic(equipped[type])?.skin ?? COSMETICS.find((c) => c.type === type)!.skin;
}

/* -------------------------------------------------------------------------- */
/*  Succès                                                                    */
/* -------------------------------------------------------------------------- */

export type AchievementId = 'first_win' | 'hunter' | 'untouchable' | 'social' | 'collector' | 'streak3';

export interface AchievementDef {
  id: AchievementId;
  name: string;
  description: string;
  icon: string;
  rewardCoins: number;
  target: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_win',
    name: 'Première victoire',
    description: 'Gagner une partie en ligne.',
    icon: '🏆',
    rewardCoins: 100,
    target: 1,
  },
  {
    id: 'hunter',
    name: 'Chasseur',
    description: 'Capturer 10 pions adverses en ligne.',
    icon: '🎯',
    rewardCoins: 120,
    target: 10,
  },
  {
    id: 'untouchable',
    name: 'Intouchable',
    description: 'Gagner une partie en ligne sans perdre un seul pion.',
    icon: '🛡️',
    rewardCoins: 150,
    target: 1,
  },
  {
    id: 'social',
    name: 'Habitué du salon',
    description: 'Terminer 5 parties en ligne.',
    icon: '🎲',
    rewardCoins: 100,
    target: 5,
  },
  {
    id: 'collector',
    name: 'Collectionneur',
    description: 'Posséder 3 cosmétiques différents.',
    icon: '💎',
    rewardCoins: 80,
    target: 3,
  },
  {
    id: 'streak3',
    name: 'Fidèle au poste',
    description: 'Atteindre une série de 3 récompenses quotidiennes.',
    icon: '🔥',
    rewardCoins: 100,
    target: 3,
  },
];

export function getAchievement(id: string): AchievementDef | undefined {
  return ACHIEVEMENTS.find((item) => item.id === id);
}

export function progressForAchievement(id: AchievementId, p: AchievementProgressInput): number {
  switch (id) {
    case 'first_win':
      return Math.min(1, p.onlineWins);
    case 'hunter':
      return Math.min(10, p.captures);
    case 'untouchable':
      return p.untouchableWins > 0 ? 1 : 0;
    case 'social':
      return Math.min(5, p.onlineGames);
    case 'collector':
      return Math.min(3, p.cosmeticsOwned);
    case 'streak3':
      return Math.min(3, p.bestStreak);
  }
}

export interface AchievementProgressInput {
  onlineWins: number;
  captures: number;
  untouchableWins: number;
  onlineGames: number;
  cosmeticsOwned: number;
  bestStreak: number;
}

/* -------------------------------------------------------------------------- */
/*  Types partagés client / serveur                                           */
/* -------------------------------------------------------------------------- */

export interface PlayerStatsData {
  xp: number;
  level: number;
  coins: number;
  gamesPlayed: number;
  onlineGames: number;
  wins: number;
  onlineWins: number;
  secondPlaces: number;
  captures: number;
  pawnsHome: number;
  untouchableWins: number;
  currentStreak: number;
  bestStreak: number;
  lastDailyDate: string | null;
}

export interface AchievementView extends AchievementDef {
  unlocked: boolean;
  unlockedAt: string | null;
  progress: number;
}

export interface ProfileData {
  user: { id: string; name: string; isGuest: boolean; email: string | null };
  stats: PlayerStatsData;
  progress: { level: number; xpInLevel: number; xpForNext: number; pct: number };
  daily: { canClaim: boolean; nextStreak: number; rewardCoins: number; claimedToday: boolean };
  cosmetics: CosmeticDef[];
  ownedCosmeticIds: string[];
  equipped: Record<CosmeticType, string>;
  achievements: AchievementView[];
}

export interface LevelUpInfo {
  level: number;
  coins: number;
  unlocks: string[];
}

export interface RewardSummary {
  color: Color;
  placement: number;
  xpEarned: number;
  xpBreakdown: Array<{ label: string; amount: number }>;
  previousXp: number;
  newXp: number;
  previousLevel: number;
  newLevel: number;
  levelUps: LevelUpInfo[];
  coinsEarned: number;
  achievementCoins: number;
  newCoins: number;
  newAchievements: AchievementId[];
  ranking: Color[];
  finishedAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  level: number;
  xp: number;
  onlineWins: number;
  onlineGames: number;
  isMe: boolean;
}

/** Règles d'un salon (les options ne concernent que le mode africain). */
export interface RoomRules {
  mode: RulesetId;
  captureToFinish: boolean;
  blockade: boolean;
}

export const CLASSIC_ROOM_RULES: RoomRules = { mode: 'classic', captureToFinish: false, blockade: false };
export const AFRICAN_ROOM_RULES: RoomRules = { mode: 'african', captureToFinish: false, blockade: false };

export function normalizeRoomRules(rules?: Partial<GameRules> | Partial<RoomRules> | null): RoomRules {
  if (rules?.mode === 'african') {
    return { mode: 'african', captureToFinish: Boolean(rules.captureToFinish), blockade: Boolean(rules.blockade) };
  }
  return { ...CLASSIC_ROOM_RULES };
}

export const RULESET_LABELS: Record<RulesetId, string> = {
  classic: 'Ludo classique',
  african: 'Règles africaines',
};

export interface RoomPlayerView {
  userId: string;
  name: string;
  slot: Color;
  /** Couleur principale (Base du joueur, caméra). */
  color: Color;
  /** Couleurs jouées par cette place (2 en règles africaines à 2 joueurs). */
  colors: Color[];
  isHost: boolean;
  connected: boolean;
  botControlled: boolean;
  missedTurns: number;
  isBot?: boolean;
  emoji: string | null;
  emojiAt: string | null;
}

export interface RoomView {
  id: string;
  code: string;
  hostId: string;
  status: 'waiting' | 'playing' | 'finished';
  maxPlayers: number;
  rules: RoomRules;
  gameId: string | null;
  createdAt: string;
  players: RoomPlayerView[];
  you: { userId: string; color: Color | null; isHost: boolean };
}

export interface GameSnapshot {
  room: RoomView;
  gameId: string;
  version: number;
  state: import('@/game/types').GameState;
  serverNow: number;
  turnDeadline: number | null;
  reward: RewardSummary | null;
}

export interface RoomPollResponse {
  room: RoomView;
  snapshot: GameSnapshot | null;
}

export const QUICK_EMOJIS = ['👋', '😂', '🔥', '😱', '👏', '🎲', '😎', '🤝'] as const;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export function isValidRoomCode(code: string): boolean {
  return new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`).test(code);
}

export const COLOR_ORDER: Color[] = [0, 1, 2, 3];
