import { getDb } from '@/db/client';
import { ensureSeeded } from '@/db/bootstrap';
import { jsonError, jsonOk } from '@/lib/server/errors';
import { getOptionalIdentity } from '@/lib/server/identity';
import { enforceRateLimit } from '@/lib/server/rate-limit';
import { buildProfileData } from '@/lib/server/progression';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureSeeded();
    const identity = await getOptionalIdentity();
    if (!identity) return jsonOk({ profile: null, needsGuest: true });

    const db = getDb();
    await enforceRateLimit(db, identity.userId, 'profile:get', 120, 60);
    const profile = await db.transaction((tx) => buildProfileData(tx, identity));
    return jsonOk({ profile, needsGuest: false });
  } catch (error) {
    return jsonError(error);
  }
}
