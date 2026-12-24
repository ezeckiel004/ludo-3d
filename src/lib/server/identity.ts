import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { eq } from 'drizzle-orm';
import { getAuth } from '@/lib/auth';
import { ConfigError, getDb } from '@/db/client';
import { dailyRewards, playerStats, userAchievements, userCosmetics, users } from '@/db/schema';
import { HttpError } from '@/lib/server/errors';
import { ensureUserProgress, type ServerIdentity } from '@/lib/server/progression';
import { COSMETICS, coinsForLevel, levelFromXp } from '@/lib/catalog';

export const GUEST_COOKIE = 'ludo_guest';
const GUEST_COOKIE_MAX_AGE = 60 * 60 * 24 * 90;

export function hashGuestToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

async function getAuthSessionIdentity(): Promise<ServerIdentity | null> {
  const headerStore = await headers();
  const cookieHeader = headerStore.get('cookie') ?? '';
  // Sans cookie de session Better Auth, inutile d'interroger la base.
  if (!cookieHeader.includes('better-auth')) return null;
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({ headers: headerStore });
    if (!session?.user) return null;
    return {
      userId: session.user.id,
      name: session.user.name,
      email: session.user.email ?? null,
      isGuest: false,
    };
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    console.warn('[ludo-3d] session Better Auth illisible', error);
    return null;
  }
}

/** Identité invité à partir du cookie httpOnly, sans consulter la session de compte. */
export async function getGuestIdentity(): Promise<ServerIdentity | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(GUEST_COOKIE)?.value;
  if (!token) return null;
  const db = getDb();
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.guestTokenHash, hashGuestToken(token)))
    .limit(1);
  if (!user || !user.isGuest) return null;
  return { userId: user.id, name: user.name, email: null, isGuest: true };
}

/** Compte connecté d'abord, sinon invité. */
export async function getOptionalIdentity(): Promise<ServerIdentity | null> {
  const account = await getAuthSessionIdentity();
  if (account) return account;
  return getGuestIdentity();
}

export async function requireIdentity(): Promise<ServerIdentity> {
  const identity = await getOptionalIdentity();
  if (!identity) {
    throw new HttpError(401, 'Session requise. Entre en invité ou connecte-toi.', 'UNAUTHENTICATED');
  }
  return identity;
}

/** Crée un utilisateur invité et pose le cookie httpOnly. */
export async function createGuestIdentity(rawName: string): Promise<ServerIdentity> {
  const name = rawName.trim().slice(0, 20);
  const id = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashGuestToken(token);
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.insert(users).values({
      id,
      name,
      isGuest: true,
      guestTokenHash: tokenHash,
    });
    await ensureUserProgress(tx, id);
  });
  const cookieStore = await cookies();
  cookieStore.set(GUEST_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: GUEST_COOKIE_MAX_AGE,
  });
  return { userId: id, name, email: null, isGuest: true };
}

export async function clearGuestCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(GUEST_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

/**
 * Fusionne la progression de l'invité dans le compte connecté (XP, pièces, cosmétiques, succès, quotidien).
 * L'invité n'est pas supprimé (il peut rester référencé par d'anciennes parties), mais son cookie est invalidé.
 */
export async function mergeGuestIntoAccount(guestId: string, targetId: string): Promise<void> {
  if (guestId === targetId) return;
  const db = getDb();
  await db.transaction(async (tx) => {
    // Verrouille les deux fiches dans un ordre stable pour éviter tout interblocage.
    const [firstId, secondId] = [guestId, targetId].sort();
    for (const id of [firstId!, secondId!]) {
      await ensureUserProgress(tx, id);
    }
    const [guestStats] = await tx.select().from(playerStats).where(eq(playerStats.userId, guestId)).for('update');
    const [targetStats] = await tx.select().from(playerStats).where(eq(playerStats.userId, targetId)).for('update');
    if (!guestStats || !targetStats) return;

    const newXp = targetStats.xp + guestStats.xp;
    const previousLevel = levelFromXp(targetStats.xp);
    const exactLevel = levelFromXp(newXp);
    let bonusLevelCoins = 0;
    const bonusUnlockIds: string[] = [];
    for (let level = previousLevel + 1; level <= exactLevel; level += 1) {
      bonusLevelCoins += coinsForLevel(level);
      COSMETICS.filter((item) => item.unlockLevel === level).forEach((item) => bonusUnlockIds.push(item.id));
    }

    const combined = {
      xp: newXp,
      level: exactLevel,
      coins: targetStats.coins + guestStats.coins + bonusLevelCoins,
      gamesPlayed: targetStats.gamesPlayed + guestStats.gamesPlayed,
      onlineGames: targetStats.onlineGames + guestStats.onlineGames,
      wins: targetStats.wins + guestStats.wins,
      onlineWins: targetStats.onlineWins + guestStats.onlineWins,
      secondPlaces: targetStats.secondPlaces + guestStats.secondPlaces,
      captures: targetStats.captures + guestStats.captures,
      pawnsHome: targetStats.pawnsHome + guestStats.pawnsHome,
      untouchableWins: targetStats.untouchableWins + guestStats.untouchableWins,
      currentStreak: Math.max(targetStats.currentStreak, guestStats.currentStreak),
      bestStreak: Math.max(targetStats.bestStreak, guestStats.bestStreak),
      lastDailyDate:
        [targetStats.lastDailyDate, guestStats.lastDailyDate].filter((d): d is string => Boolean(d)).sort().at(-1) ?? null,
      updatedAt: new Date(),
    };

    const targetCosmetics = await tx.select({ id: userCosmetics.cosmeticId }).from(userCosmetics).where(eq(userCosmetics.userId, guestId));
    const mergedCosmeticRows = [
      ...targetCosmetics.map((row) => ({ userId: targetId, cosmeticId: row.id, source: 'merge' })),
      ...bonusUnlockIds.map((cosmeticId) => ({ userId: targetId, cosmeticId, source: 'level' })),
    ];
    if (mergedCosmeticRows.length > 0) {
      await tx.insert(userCosmetics).values(mergedCosmeticRows).onConflictDoNothing();
    }
    const targetAchievements = await tx
      .select({ id: userAchievements.achievementId, unlockedAt: userAchievements.unlockedAt })
      .from(userAchievements)
      .where(eq(userAchievements.userId, guestId));
    if (targetAchievements.length > 0) {
      await tx
        .insert(userAchievements)
        .values(targetAchievements.map((row) => ({ userId: targetId, achievementId: row.id, unlockedAt: row.unlockedAt })))
        .onConflictDoNothing();
    }
    const targetDaily = await tx.select().from(dailyRewards).where(eq(dailyRewards.userId, guestId));
    if (targetDaily.length > 0) {
      await tx
        .insert(dailyRewards)
        .values(targetDaily.map((row) => ({ userId: targetId, claimDate: row.claimDate, streak: row.streak, coins: row.coins, createdAt: row.createdAt })))
        .onConflictDoNothing();
    }

    await tx.update(playerStats).set(combined).where(eq(playerStats.userId, targetId));

    // Nettoie les données de progression de l'invité pour qu'il ne réapparaisse pas au classement.
    await tx.delete(userCosmetics).where(eq(userCosmetics.userId, guestId));
    await tx.delete(userAchievements).where(eq(userAchievements.userId, guestId));
    await tx.delete(dailyRewards).where(eq(dailyRewards.userId, guestId));
    await tx.delete(playerStats).where(eq(playerStats.userId, guestId));
    await tx.update(users).set({ guestTokenHash: null }).where(eq(users.id, guestId));
  });
}
