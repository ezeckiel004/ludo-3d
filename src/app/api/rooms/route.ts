import { ensureSeeded } from '@/db/bootstrap';
import { jsonError, jsonOk, parseBody } from '@/lib/server/errors';
import { requireIdentity } from '@/lib/server/identity';
import { createRoom } from '@/lib/server/game-service';
import { createRoomSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    await ensureSeeded();
    const identity = await requireIdentity();
    const body = await parseBody(request, createRoomSchema);
    const result = await createRoom(identity, body.maxPlayers, body.rules);
    return jsonOk(result, 201);
  } catch (error) {
    return jsonError(error);
  }
}
