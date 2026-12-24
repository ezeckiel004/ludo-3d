import { asc, desc, gt, eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { ensureSeeded } from '@/db/bootstrap';
import { playerStats, users } from '@/db/schema';
import { jsonError, jsonOk } from '@/lib/server/errors';
import { getOptionalIdentity } from '@/lib/server/identity';
import { enforceRateLimit } from '@/lib/server/rate-limit';
import type { LeaderboardEntry } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureSeeded();
    const identity = await getOptionalIdentity();
    const db = getDb();
    if (identity) await enforceRateLimit(db, identity.userId, 'leaderboard:get', 60, 60);

    const rows = await db
      .select({
        userId: users.id,
        name: users.name,
        level: playerStats.level,
        xp: playerStats.xp,
        onlineWins: playerStats.onlineWins,
        onlineGames: playerStats.onlineGames,
      })
      .from(playerStats)
      .innerJoin(users, eq(users.id, playerStats.userId))
      .where(gt(playerStats.onlineGames, 0))
      .orderBy(desc(playerStats.xp), desc(playerStats.onlineWins), asc(users.name))
      .limit(50);

    const entries: LeaderboardEntry[] = rows.map((row, index) => ({
      rank: index + 1,
      userId: row.userId,
      name: row.name,
      level: row.level,
      xp: row.xp,
      onlineWins: row.onlineWins,
      onlineGames: row.onlineGames,
      isMe: identity?.userId === row.userId,
    }));

    return jsonOk({ entries });
  } catch (error) {
    return jsonError(error);
  }
}
