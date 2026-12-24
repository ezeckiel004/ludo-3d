import { jsonError, jsonOk, parseBody } from '@/lib/server/errors';
import { requireIdentity } from '@/lib/server/identity';
import { performAction } from '@/lib/server/game-service';
import { actionSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const body = await parseBody(request, actionSchema);
    const identity = await requireIdentity();
    const { code } = await context.params;
    const result = await performAction(code, identity, body.expectedVersion, body.action);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
