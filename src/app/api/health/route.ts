import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { jsonError, jsonOk } from '@/lib/server/errors';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = getDb();
    await db.execute(sql`select 1`);
    return jsonOk({ ok: true, time: new Date().toISOString() });
  } catch (error) {
    return jsonError(error);
  }
}
