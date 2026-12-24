import { getDb } from '@/db/client';
import { ensureSeeded } from '@/db/bootstrap';
import { jsonError, jsonOk, parseBody } from '@/lib/server/errors';
import { requireIdentity } from '@/lib/server/identity';
import { enforceRateLimit } from '@/lib/server/rate-limit';
import { buyCosmetic } from '@/lib/server/progression';
import { cosmeticSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    await ensureSeeded();
    const identity = await requireIdentity();
    const body = await parseBody(request, cosmeticSchema);
    const db = getDb();
    await enforceRateLimit(db, identity.userId, 'shop:buy', 30, 60);
    const result = await db.transaction((tx) => buyCosmetic(tx, identity.userId, body.cosmeticId));
    return jsonOk({ ok: true, ...result });
  } catch (error) {
    return jsonError(error);
  }
}
