import { headers } from 'next/headers';
import { getDb } from '@/db/client';
import { getAuth } from '@/lib/auth';
import { jsonError, jsonOk } from '@/lib/server/errors';
import { clearGuestCookie, getGuestIdentity, mergeGuestIntoAccount } from '@/lib/server/identity';
import { buildProfileData, type ServerIdentity } from '@/lib/server/progression';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const headerStore = await headers();
    const auth = getAuth();
    const session = await auth.api.getSession({ headers: headerStore });
    if (!session?.user) {
      return jsonOk({ error: 'Connecte-toi d’abord.', code: 'UNAUTHENTICATED' }, 401);
    }

    const account: ServerIdentity = {
      userId: session.user.id,
      name: session.user.name,
      email: session.user.email ?? null,
      isGuest: false,
    };

    const guest = await getGuestIdentity();
    let merged = false;
    if (guest && guest.userId !== account.userId) {
      await mergeGuestIntoAccount(guest.userId, account.userId);
      merged = true;
    }
    if (guest) await clearGuestCookie();

    const db = getDb();
    const profile = await db.transaction((tx) => buildProfileData(tx, account));
    return jsonOk({ ok: true, merged, profile });
  } catch (error) {
    return jsonError(error);
  }
}
