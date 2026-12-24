import { randomInt } from 'node:crypto';
import { ensureSeeded } from '@/db/bootstrap';
import { jsonError, jsonOk, parseBody } from '@/lib/server/errors';
import { createGuestIdentity } from '@/lib/server/identity';
import { guestSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    await ensureSeeded();
    const body = await parseBody(request, guestSchema);
    const fallback = `Joueur-${randomInt(1000, 10000)}`;
    const name = body.name?.trim() || fallback;
    const identity = await createGuestIdentity(name);
    return jsonOk({ ok: true, user: { id: identity.userId, name: identity.name, isGuest: true } }, 201);
  } catch (error) {
    return jsonError(error);
  }
}
