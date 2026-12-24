import { eq } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import {
  dailyRewards,
  playerStats,
  roomPlayers,
  userAchievements,
  userCosmetics,
  xpEvents,
} from '@/db/schema';
import { seatSlotOf } from '@/game/engine';
import type { GameState, PlayerState } from '@/game/types';
import { HttpError } from '@/lib/server/errors';
import {
  ACHIEVEMENTS,
  COSMETICS,
  DEFAULT_EQUIPPED,
  STARTER_COSMETIC_IDS,
  WELCOME_COINS,
  coinsForLevel,
  dailyRewardCoins,
  getCosmetic,
  levelFromXp,
  levelProgress,
  progressForAchievement,
  xpForNextLevel,
  type AchievementId,
  type AchievementProgressInput,
  type AchievementView,
  type CosmeticType,
  type LevelUpInfo,
  type ProfileData,
  type RewardSummary,
} from '@/lib/catalog';
import { utcDateString } from '@/lib/format';

export interface ServerIdentity {
  userId: string;
  name: string;
  email: string | null;
  isGuest: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Progression de base                                                       */
/* -------------------------------------------------------------------------- */

/** Crée la fiche de progression si besoin et attribue les cosmétiques de départ/niveau. */
export async function ensureUserProgress(tx: Tx, userId: string) {
  await tx
    .insert(playerStats)
    .values({ userId, coins: WELCOME_COINS, equipped: { ...DEFAULT_EQUIPPED } })
    .onConflictDoNothing();

  const [stats] = await tx.select().from(playerStats).where(eq(playerStats.userId, userId)).for('update');
  if (!stats) throw new HttpError(500, 'Progression introuvable.', 'STATS_MISSING');

  const starter = STARTER_COSMETIC_IDS.map((cosmeticId) => ({ userId, cosmeticId, source: 'starter' }));
  const levelUnlocked = COSMETICS.filter((item) => item.unlockLevel !== null && item.unlockLevel <= stats.level).map((item) => ({
    userId,
    cosmeticId: item.id,
    source: 'level',
  }));
  const all = [...starter, ...levelUnlocked];
  if (all.length > 0) {
    await tx.insert(userCosmetics).values(all).onConflictDoNothing();
  }
  return stats;
}

export async function getOwnedCosmeticIds(tx: Tx, userId: string): Promise<string[]> {
  const rows = await tx.select({ id: userCosmetics.cosmeticId }).from(userCosmetics).where(eq(userCosmetics.userId, userId));
  return rows.map((row) => row.id);
}

/* -------------------------------------------------------------------------- */
/*  Succès                                                                    */
/* -------------------------------------------------------------------------- */

/** Vérifie et attribue les succès non encore débloqués. Les pièces sont ajoutées une seule fois. */
export async function awardAchievements(tx: Tx, userId: string): Promise<{ newAchievements: AchievementId[]; coins: number }> {
  const stats = await ensureUserProgress(tx, userId);
  const owned = await getOwnedCosmeticIds(tx, userId);
  const existingRows = await tx
    .select({ id: userAchievements.achievementId })
    .from(userAchievements)
    .where(eq(userAchievements.userId, userId));
  const existing = new Set(existingRows.map((row) => row.id));

  const input: AchievementProgressInput = {
    onlineWins: stats.onlineWins,
    captures: stats.captures,
    untouchableWins: stats.untouchableWins,
    onlineGames: stats.onlineGames,
    // Le collectionneur compte les cosmétiques obtenus en plus du lot de départ.
    cosmeticsOwned: owned.filter((id) => !STARTER_COSMETIC_IDS.includes(id)).length,
    bestStreak: stats.bestStreak,
  };

  const newAchievements: AchievementId[] = [];
  let coins = 0;

  for (const achievement of ACHIEVEMENTS) {
    if (existing.has(achievement.id)) continue;
    if (progressForAchievement(achievement.id, input) < achievement.target) continue;
    const inserted = await tx
      .insert(userAchievements)
      .values({ userId, achievementId: achievement.id })
      .onConflictDoNothing()
      .returning({ id: userAchievements.achievementId });
    if (inserted.length > 0) {
      newAchievements.push(achievement.id);
      coins += achievement.rewardCoins;
    }
  }

  if (coins > 0) {
    await tx
      .update(playerStats)
      .set({ coins: stats.coins + coins, updatedAt: new Date() })
      .where(eq(playerStats.userId, userId));
  }

  return { newAchievements, coins };
}

/* -------------------------------------------------------------------------- */
/*  Profil                                                                    */
/* -------------------------------------------------------------------------- */

export async function buildProfileData(tx: Tx, identity: ServerIdentity): Promise<ProfileData> {
  const stats = await ensureUserProgress(tx, identity.userId);
  const ownedIds = await getOwnedCosmeticIds(tx, identity.userId);
  const ownedSet = new Set(ownedIds);
  const unlockedRows = await tx
    .select({ id: userAchievements.achievementId, unlockedAt: userAchievements.unlockedAt })
    .from(userAchievements)
    .where(eq(userAchievements.userId, identity.userId));
  const unlockedMap = new Map(unlockedRows.map((row) => [row.id, row.unlockedAt]));

  const today = utcDateString(new Date());
  const yesterday = utcDateString(new Date(Date.now() - 86_400_000));
  const claimedToday = stats.lastDailyDate === today;
  const nextStreak = claimedToday
    ? Math.max(1, stats.currentStreak)
    : stats.lastDailyDate === yesterday
      ? stats.currentStreak + 1
      : 1;

  const achievementInput: AchievementProgressInput = {
    onlineWins: stats.onlineWins,
    captures: stats.captures,
    untouchableWins: stats.untouchableWins,
    onlineGames: stats.onlineGames,
    cosmeticsOwned: ownedIds.filter((id) => !STARTER_COSMETIC_IDS.includes(id)).length,
    bestStreak: stats.bestStreak,
  };

  const achievementsView: AchievementView[] = ACHIEVEMENTS.map((achievement) => {
    const unlockedAt = unlockedMap.get(achievement.id) ?? null;
    return {
      ...achievement,
      unlocked: unlockedAt !== null,
      unlockedAt: unlockedAt ? unlockedAt.toISOString() : null,
      progress: progressForAchievement(achievement.id, achievementInput),
    };
  });

  const equipped: Record<CosmeticType, string> = {
    ...DEFAULT_EQUIPPED,
    ...(stats.equipped ?? {}),
  };

  return {
    user: { id: identity.userId, name: identity.name, isGuest: identity.isGuest, email: identity.email },
    stats: {
      xp: stats.xp,
      level: stats.level,
      coins: stats.coins,
      gamesPlayed: stats.gamesPlayed,
      onlineGames: stats.onlineGames,
      wins: stats.wins,
      onlineWins: stats.onlineWins,
      secondPlaces: stats.secondPlaces,
      captures: stats.captures,
      pawnsHome: stats.pawnsHome,
      untouchableWins: stats.untouchableWins,
      currentStreak: stats.currentStreak,
      bestStreak: stats.bestStreak,
      lastDailyDate: stats.lastDailyDate,
    },
    progress: levelProgress(stats.xp),
    daily: {
      canClaim: !claimedToday,
      claimedToday,
      nextStreak,
      rewardCoins: dailyRewardCoins(nextStreak),
    },
    cosmetics: COSMETICS,
    ownedCosmeticIds: ownedIds,
    equipped,
    achievements: achievementsView,
  };
}

/* -------------------------------------------------------------------------- */
/*  Récompenses de fin de partie                                              */
/* -------------------------------------------------------------------------- */

export interface GameRewardParams {
  gameId: string;
  roomId: string;
  state: GameState;
  finishedAt?: Date;
}

/**
 * Calcule et enregistre les récompenses d'une partie en ligne terminée.
 * À appeler dans la même transaction que le passage de la partie à « finished ».
 * Renvoie un résumé par utilisateur (clé = userId).
 */
export async function awardGameRewards(tx: Tx, params: GameRewardParams): Promise<Record<string, RewardSummary>> {
  const { gameId, roomId, state } = params;
  const finishedAt = params.finishedAt ?? new Date();
  const finishedIso = finishedAt.toISOString();

  const seated = await tx
    .select({ userId: roomPlayers.userId, slot: roomPlayers.slot })
    .from(roomPlayers)
    .where(eq(roomPlayers.roomId, roomId));
  const userIdBySeat = new Map<number, string>();
  for (const row of seated) {
    if (row.slot >= 0 && row.slot <= 3) userIdBySeat.set(row.slot, row.userId);
  }
  // Correspondance couleur moteur → utilisateur (règles africaines à 2 joueurs : 2 couleurs par joueur).
  const userIdByColor = new Map<number, string>();
  for (const player of state.players) {
    const slot = seatSlotOf(state, player.color);
    const userId = userIdBySeat.get(slot) ?? userIdBySeat.get(player.color);
    if (userId) userIdByColor.set(player.color, userId);
  }

  const ranking = [...state.rankOrder];
  if (ranking.length < state.players.length) {
    for (const player of state.players) {
      if (!ranking.includes(player.color)) ranking.push(player.color);
    }
  }

  // Ordre de classement par utilisateur (équipes : les deux couleurs comptent pour le même joueur).
  const userOrder: string[] = [];
  for (const color of ranking) {
    const userId = userIdByColor.get(color);
    if (userId && !userOrder.includes(userId)) userOrder.push(userId);
  }
  const groups = new Map<string, PlayerState[]>();
  for (const player of state.players) {
    const userId = userIdByColor.get(player.color);
    if (!userId) continue;
    const list = groups.get(userId) ?? [];
    list.push(player);
    groups.set(userId, list);
  }

  const summaries: Record<string, RewardSummary> = {};

  for (const [userId, members] of groups) {
    const player = members[0]!;
    const captures = members.reduce((sum, member) => sum + member.captures, 0);
    const pawnsFinished = members.reduce((sum, member) => sum + member.pawnsFinished, 0);
    const pawnsLost = members.reduce((sum, member) => sum + member.pawnsLost, 0);

    const stats = await ensureUserProgress(tx, userId);
    const previousXp = stats.xp;
    const previousLevel = levelFromXp(previousXp);
    const placement = userOrder.indexOf(userId) + 1 || groups.size;

    const xpBreakdown: Array<{ label: string; amount: number }> = [
      { label: 'Partie terminée', amount: 50 },
    ];
    if (placement === 1) xpBreakdown.push({ label: 'Victoire', amount: 150 });
    if (placement === 2) xpBreakdown.push({ label: '2e place', amount: 75 });
    if (captures > 0) {
      xpBreakdown.push({ label: `${captures} capture${captures > 1 ? 's' : ''}`, amount: captures * 10 });
    }
    if (pawnsFinished > 0) {
      xpBreakdown.push({
        label: `${pawnsFinished} pion${pawnsFinished > 1 ? 's' : ''} arrivé${pawnsFinished > 1 ? 's' : ''}`,
        amount: pawnsFinished * 15,
      });
    }
    const xpEarned = xpBreakdown.reduce((sum, item) => sum + item.amount, 0);
    const newXp = previousXp + xpEarned;
    const newLevel = levelFromXp(newXp);

    const levelUps: LevelUpInfo[] = [];
    const unlockIds: string[] = [];
    let coinsFromLevels = 0;
    for (let level = previousLevel + 1; level <= newLevel; level += 1) {
      const coins = coinsForLevel(level);
      const unlocks = COSMETICS.filter((item) => item.unlockLevel === level);
      unlocks.forEach((item) => unlockIds.push(item.id));
      levelUps.push({ level, coins, unlocks: unlocks.map((item) => item.name) });
      coinsFromLevels += coins;
    }
    if (unlockIds.length > 0) {
      await tx
        .insert(userCosmetics)
        .values(unlockIds.map((cosmeticId) => ({ userId, cosmeticId, source: 'level' })))
        .onConflictDoNothing();
    }

    // Journal XP (idempotent grâce à l'index unique).
    const events: Array<{ kind: 'game_completed' | 'victory' | 'second' | 'capture' | 'pawn_home'; ref: string; amount: number }> = [
      { kind: 'game_completed', ref: 'game', amount: 50 },
    ];
    if (placement === 1) events.push({ kind: 'victory', ref: 'rank', amount: 150 });
    if (placement === 2) events.push({ kind: 'second', ref: 'rank', amount: 75 });
    if (captures > 0) events.push({ kind: 'capture', ref: 'captures', amount: captures * 10 });
    if (pawnsFinished > 0) events.push({ kind: 'pawn_home', ref: 'pawns', amount: pawnsFinished * 15 });
    await tx
      .insert(xpEvents)
      .values(events.map((event) => ({ userId, gameId, kind: event.kind, ref: event.ref, amount: event.amount })))
      .onConflictDoNothing();

    const isWinner = placement === 1;
    const untouchable = isWinner && pawnsLost === 0;

    await tx
      .update(playerStats)
      .set({
        xp: newXp,
        level: newLevel,
        coins: stats.coins + coinsFromLevels,
        gamesPlayed: stats.gamesPlayed + 1,
        onlineGames: stats.onlineGames + 1,
        wins: stats.wins + (isWinner ? 1 : 0),
        onlineWins: stats.onlineWins + (isWinner ? 1 : 0),
        secondPlaces: stats.secondPlaces + (placement === 2 ? 1 : 0),
        captures: stats.captures + captures,
        pawnsHome: stats.pawnsHome + pawnsFinished,
        untouchableWins: stats.untouchableWins + (untouchable ? 1 : 0),
        updatedAt: finishedAt,
      })
      .where(eq(playerStats.userId, userId));

    const achievementResult = await awardAchievements(tx, userId);
    const coinsEarned = coinsFromLevels + achievementResult.coins;
    const newCoins = stats.coins + coinsEarned;

    summaries[userId] = {
      color: player.color,
      placement,
      xpEarned,
      xpBreakdown,
      previousXp,
      newXp,
      previousLevel,
      newLevel,
      levelUps,
      coinsEarned,
      achievementCoins: achievementResult.coins,
      newCoins,
      newAchievements: achievementResult.newAchievements,
      ranking,
      finishedAt: finishedIso,
    };
  }

  return summaries;
}

/* -------------------------------------------------------------------------- */
/*  Récompense quotidienne                                                    */
/* -------------------------------------------------------------------------- */

export async function claimDailyReward(
  tx: Tx,
  userId: string,
): Promise<{ coins: number; streak: number; newAchievements: string[]; totalCoins: number }> {
  const stats = await ensureUserProgress(tx, userId);
  const now = new Date();
  const today = utcDateString(now);
  const yesterday = utcDateString(new Date(now.getTime() - 86_400_000));

  if (stats.lastDailyDate === today) {
    throw new HttpError(409, 'Récompense déjà réclamée aujourd’hui. Reviens demain !', 'DAILY_ALREADY_CLAIMED');
  }

  const streak = stats.lastDailyDate === yesterday ? stats.currentStreak + 1 : 1;
  const coins = dailyRewardCoins(streak);

  const inserted = await tx
    .insert(dailyRewards)
    .values({ userId, claimDate: today, streak, coins })
    .onConflictDoNothing()
    .returning({ id: dailyRewards.id });
  if (inserted.length === 0) {
    throw new HttpError(409, 'Récompense déjà réclamée aujourd’hui. Reviens demain !', 'DAILY_ALREADY_CLAIMED');
  }

  await tx
    .update(playerStats)
    .set({
      currentStreak: streak,
      bestStreak: Math.max(stats.bestStreak, streak),
      lastDailyDate: today,
      coins: stats.coins + coins,
      updatedAt: now,
    })
    .where(eq(playerStats.userId, userId));

  const achievementResult = await awardAchievements(tx, userId);
  return {
    coins,
    streak,
    newAchievements: achievementResult.newAchievements,
    totalCoins: stats.coins + coins + achievementResult.coins,
  };
}

/* -------------------------------------------------------------------------- */
/*  Boutique (pièces virtuelles uniquement)                                   */
/* -------------------------------------------------------------------------- */

export async function buyCosmetic(
  tx: Tx,
  userId: string,
  cosmeticId: string,
): Promise<{ coins: number; newAchievements: string[] }> {
  const item = getCosmetic(cosmeticId);
  if (!item) throw new HttpError(404, 'Cosmétique introuvable.', 'COSMETIC_NOT_FOUND');

  const stats = await ensureUserProgress(tx, userId);
  const owned = await getOwnedCosmeticIds(tx, userId);
  if (owned.includes(cosmeticId)) {
    throw new HttpError(409, 'Tu possèdes déjà ce cosmétique.', 'ALREADY_OWNED');
  }
  if (item.unlockLevel !== null) {
    throw new HttpError(409, `Ce cosmétique se débloque gratuitement au niveau ${item.unlockLevel}.`, 'LEVEL_LOCKED');
  }
  if (stats.coins < item.cost) {
    throw new HttpError(400, `Il te manque ${item.cost - stats.coins} pièce${item.cost - stats.coins > 1 ? 's' : ''} pour cet achat.`, 'INSUFFICIENT_COINS');
  }

  await tx.insert(userCosmetics).values({ userId, cosmeticId, source: 'purchase' });
  const equipped: Record<CosmeticType, string> = { ...DEFAULT_EQUIPPED, ...(stats.equipped ?? {}) };
  equipped[item.type] = item.id;

  await tx
    .update(playerStats)
    .set({ coins: stats.coins - item.cost, equipped, updatedAt: new Date() })
    .where(eq(playerStats.userId, userId));

  const achievementResult = await awardAchievements(tx, userId);
  return {
    coins: stats.coins - item.cost + achievementResult.coins,
    newAchievements: achievementResult.newAchievements,
  };
}

export async function equipCosmetic(tx: Tx, userId: string, cosmeticId: string): Promise<void> {
  const item = getCosmetic(cosmeticId);
  if (!item) throw new HttpError(404, 'Cosmétique introuvable.', 'COSMETIC_NOT_FOUND');
  const stats = await ensureUserProgress(tx, userId);
  const owned = await getOwnedCosmeticIds(tx, userId);
  if (!owned.includes(cosmeticId)) {
    throw new HttpError(403, 'Tu ne possèdes pas ce cosmétique.', 'NOT_OWNED');
  }
  const equipped: Record<CosmeticType, string> = { ...DEFAULT_EQUIPPED, ...(stats.equipped ?? {}) };
  equipped[item.type] = item.id;
  await tx.update(playerStats).set({ equipped, updatedAt: new Date() }).where(eq(playerStats.userId, userId));
}

/** Utilitaire de calcul du palier suivant (exposé pour les tests et l'UI). */
export function xpToNext(xp: number): number {
  return xpForNextLevel(levelFromXp(xp));
}
