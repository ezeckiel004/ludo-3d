import { getDb } from '@/db/client';
import { ensureSeeded } from '@/db/bootstrap';
import { jsonError, jsonOk } from '@/lib/server/errors';
import { requireIdentity } from '@/lib/server/identity';
import { enforceRateLimit } from '@/lib/server/rate-limit';
import { claimDailyReward } from '@/lib/server/progression';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    await ensureSeeded();
    const identity = await requireIdentity();
    const db = getDb();
    await enforceRateLimit(db, identity.userId, 'daily:claim', 10, 60);
    const result = await db.transaction((tx) => claimDailyReward(tx, identity.userId));
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
