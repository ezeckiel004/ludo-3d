import { jsonError, jsonOk, parseBody } from '@/lib/server/errors';
import { requireIdentity } from '@/lib/server/identity';
import { sendEmoji } from '@/lib/server/game-service';
import { emojiSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const body = await parseBody(request, emojiSchema);
    const identity = await requireIdentity();
    const { code } = await context.params;
    const result = await sendEmoji(code, identity, body.emoji);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
