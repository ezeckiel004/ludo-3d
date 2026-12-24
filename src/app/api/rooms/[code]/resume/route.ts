import { jsonError, jsonOk, parseBody } from '@/lib/server/errors';
import { requireIdentity } from '@/lib/server/identity';
import { resumePlayer } from '@/lib/server/game-service';
import { emptySchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    await parseBody(request, emptySchema);
    const identity = await requireIdentity();
    const { code } = await context.params;
    const result = await resumePlayer(code, identity);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
