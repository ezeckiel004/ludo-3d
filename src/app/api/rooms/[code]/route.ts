import { jsonError, jsonOk, noContent } from '@/lib/server/errors';
import { requireIdentity } from '@/lib/server/identity';
import { syncRoom } from '@/lib/server/game-service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const identity = await requireIdentity();
    const { code } = await context.params;
    const url = new URL(request.url);
    const sinceRaw = url.searchParams.get('since');
    const gameIdRaw = url.searchParams.get('gameId');
    const sinceVersion = sinceRaw !== null && /^\d+$/.test(sinceRaw) ? Number(sinceRaw) : null;
    const sinceGameId = gameIdRaw && gameIdRaw.length > 0 ? gameIdRaw : null;

    const result = await syncRoom(code, identity, sinceVersion, sinceGameId);
    if (result.status === 204) return noContent();
    return jsonOk(result.body);
  } catch (error) {
    return jsonError(error);
  }
}
