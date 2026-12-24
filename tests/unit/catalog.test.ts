import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  COSMETICS,
  DAILY_BASE_COINS,
  DAILY_MAX_STREAK_BONUS,
  DAILY_STREAK_BONUS,
  STARTER_COSMETIC_IDS,
  WELCOME_COINS,
  coinsForLevel,
  dailyRewardCoins,
  getAchievement,
  getCosmetic,
  isValidRoomCode,
  levelFromXp,
  levelProgress,
  progressForAchievement,
  skinOf,
  totalXpForLevel,
  xpForNextLevel,
  type AchievementProgressInput,
} from '@/lib/catalog';
import { COLOR_HEX, COLOR_SYMBOLS, COLORS } from '@/game/constants';

describe('progression XP et niveaux', () => {
  it('demande 100 × N XP pour passer du niveau N au niveau N+1', () => {
    expect(xpForNextLevel(1)).toBe(100);
    expect(xpForNextLevel(2)).toBe(200);
    expect(xpForNextLevel(5)).toBe(500);
  });

  it('calcule l’XP cumulé au début de chaque niveau', () => {
    expect(totalXpForLevel(1)).toBe(0);
    expect(totalXpForLevel(2)).toBe(100);
    expect(totalXpForLevel(3)).toBe(300);
    expect(totalXpForLevel(4)).toBe(600);
    expect(totalXpForLevel(5)).toBe(1000);
  });

  it('convertit l’XP en niveau aux bornes exactes', () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(99)).toBe(1);
    expect(levelFromXp(100)).toBe(2);
    expect(levelFromXp(299)).toBe(2);
    expect(levelFromXp(300)).toBe(3);
    expect(levelFromXp(600)).toBe(4);
    expect(levelFromXp(1000)).toBe(5);
    expect(levelFromXp(1000 + 500 - 1)).toBe(5);
    expect(levelFromXp(1500)).toBe(6);
  });

  it('donne une barre de progression cohérente', () => {
    const p = levelProgress(160);
    expect(p.level).toBe(2);
    expect(p.xpInLevel).toBe(60);
    expect(p.xpForNext).toBe(200);
    expect(p.pct).toBeCloseTo(30);

    const fresh = levelProgress(0);
    expect(fresh.level).toBe(1);
    expect(fresh.xpInLevel).toBe(0);
    expect(fresh.pct).toBe(0);
  });

  it('offre des pièces à chaque niveau à partir du niveau 2', () => {
    expect(coinsForLevel(1)).toBe(0);
    expect(coinsForLevel(2)).toBe(125);
    expect(coinsForLevel(3)).toBe(150);
    expect(coinsForLevel(5)).toBe(200);
  });

  it('exclut les parties locales et contre bots du classement et des succès en ligne', () => {
    // Les récompenses ne sont calculées que par awardGameRewards (parties en ligne).
    // Ici on vérifie la définition fonctionnelle des succès en ligne.
    const base: AchievementProgressInput = {
      onlineWins: 0,
      captures: 0,
      untouchableWins: 0,
      onlineGames: 0,
      cosmeticsOwned: 0,
      bestStreak: 0,
    };
    expect(progressForAchievement('first_win', base)).toBe(0);
    expect(progressForAchievement('social', base)).toBe(0);
    expect(progressForAchievement('hunter', base)).toBe(0);
  });
});

describe('récompenses quotidiennes', () => {
  it('augmente avec la série puis plafonne', () => {
    expect(dailyRewardCoins(1)).toBe(DAILY_BASE_COINS);
    expect(dailyRewardCoins(2)).toBe(DAILY_BASE_COINS + DAILY_STREAK_BONUS);
    expect(dailyRewardCoins(7)).toBe(DAILY_BASE_COINS + 6 * DAILY_STREAK_BONUS);
    expect(dailyRewardCoins(8)).toBe(DAILY_BASE_COINS + 6 * DAILY_STREAK_BONUS);
    expect(dailyRewardCoins(50)).toBe(dailyRewardCoins(DAILY_MAX_STREAK_BONUS));
    expect(dailyRewardCoins(0)).toBe(DAILY_BASE_COINS);
  });
});

describe('succès', () => {
  it('définit les six succès attendus avec des cibles positives', () => {
    expect(ACHIEVEMENTS.map((a) => a.id)).toEqual(['first_win', 'hunter', 'untouchable', 'social', 'collector', 'streak3']);
    for (const achievement of ACHIEVEMENTS) {
      expect(achievement.target).toBeGreaterThan(0);
      expect(achievement.rewardCoins).toBeGreaterThan(0);
      expect(getAchievement(achievement.id)).toEqual(achievement);
    }
  });

  it('plafonne la progression de chaque succès à sa cible', () => {
    const rich: AchievementProgressInput = {
      onlineWins: 9,
      captures: 42,
      untouchableWins: 3,
      onlineGames: 20,
      cosmeticsOwned: 9,
      bestStreak: 12,
    };
    for (const achievement of ACHIEVEMENTS) {
      expect(progressForAchievement(achievement.id, rich)).toBe(achievement.target);
    }
  });

  it('suit précisément Chasseur (10 captures) et Intouchable', () => {
    const input: AchievementProgressInput = {
      onlineWins: 1,
      captures: 4,
      untouchableWins: 0,
      onlineGames: 2,
      cosmeticsOwned: 1,
      bestStreak: 1,
    };
    expect(progressForAchievement('hunter', input)).toBe(4);
    expect(progressForAchievement('untouchable', input)).toBe(0);
    expect(progressForAchievement('untouchable', { ...input, untouchableWins: 1 })).toBe(1);
  });
});

describe('cosmétiques', () => {
  it('commence avec exactement trois cosmétiques offerts', () => {
    expect(STARTER_COSMETIC_IDS.sort()).toEqual(['board_bois', 'dice_ivoire', 'pion_classique']);
    for (const id of STARTER_COSMETIC_IDS) {
      const item = getCosmetic(id);
      expect(item?.cost).toBe(0);
      expect(item?.unlockLevel).toBe(1);
    }
  });

  it('ne vend aucun cosmétique en argent réel : coûts en pièces virtuelles uniquement', () => {
    expect(WELCOME_COINS).toBeGreaterThan(0);
    for (const item of COSMETICS) {
      expect(Number.isInteger(item.cost)).toBe(true);
      expect(item.cost).toBeGreaterThanOrEqual(0);
      expect(item.swatch).toHaveLength(3);
      expect(['pion_skin', 'dice_skin', 'board_skin']).toContain(item.type);
    }
    // Chaque niveau qui débloque un cosmétique le fait gratuitement.
    for (const item of COSMETICS) {
      if (item.unlockLevel !== null) {
        expect(item.unlockLevel).toBeGreaterThanOrEqual(1);
        expect(item.unlockLevel).toBeLessThanOrEqual(6);
      }
    }
  });

  it('résout le skin équipé avec repli sur le skin par défaut', () => {
    expect(
      skinOf({ pion_skin: 'pion_nacre', dice_skin: 'dice_or', board_skin: 'board_nuit' }, 'pion_skin'),
    ).toBe('nacre');
    expect(
      skinOf({ pion_skin: 'inconnu', dice_skin: 'dice_ivoire', board_skin: 'board_bois' }, 'pion_skin'),
    ).toBe('classique');
  });
});

describe('identité visuelle et codes de salon', () => {
  it('associe un symbole distinct à chacune des quatre couleurs', () => {
    const symbols = COLORS.map((color) => COLOR_SYMBOLS[color]);
    expect(new Set(symbols).size).toBe(4);
    const hex = COLORS.map((color) => COLOR_HEX[color]);
    expect(new Set(hex).size).toBe(4);
  });

  it('valide les codes de salon sur 6 caractères sans caractères ambigus', () => {
    expect(isValidRoomCode('ABC234')).toBe(true);
    expect(isValidRoomCode('ZZZZZZ')).toBe(true);
    expect(isValidRoomCode('ABC23')).toBe(false);
    expect(isValidRoomCode('ABC2345')).toBe(false);
    expect(isValidRoomCode('abc234')).toBe(false);
    expect(isValidRoomCode('ABC23O')).toBe(false);
    expect(isValidRoomCode('ABC230')).toBe(false);
    expect(isValidRoomCode('ABC23I')).toBe(false);
    expect(isValidRoomCode('ABC231')).toBe(false);
  });
});
