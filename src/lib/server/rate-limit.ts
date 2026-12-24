import { sql } from 'drizzle-orm';
import type { DbLike } from '@/db/client';
import { rateLimits } from '@/db/schema';
import { HttpError } from '@/lib/server/errors';

/**
 * Limiteur à fenêtre fixe stocké dans Neon (fonctionne entre instances serverless).
 * Chaque utilisateur a un quota par tranche de `windowSec` secondes et par type d'action.
 */
export async function enforceRateLimit(
  db: DbLike,
  userId: string,
  action: string,
  limit: number,
  windowSec = 60,
): Promise<void> {
  const now = Date.now();
  const windowMs = windowSec * 1000;
  const slice = Math.floor(now / windowMs);
  const bucket = `${action}:${slice}`;
  const expiresAt = new Date((slice + 2) * windowMs);

  const [row] = await db
    .insert(rateLimits)
    .values({ userId, bucket, count: 1, expiresAt })
    .onConflictDoUpdate({
      target: [rateLimits.userId, rateLimits.bucket],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });

  if ((row?.count ?? 1) > limit) {
    throw new HttpError(429, 'Trop de requêtes. Patiente quelques secondes avant de réessayer.', 'RATE_LIMITED');
  }
}
