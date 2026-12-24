import { getDb } from '@/db/client';
import { seedCatalogs } from '@/db/seed';

let seedPromise: Promise<void> | null = null;

/** Sème les catalogues une seule fois par instance serveur (idempotent, sûr en concurrence). */
export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedCatalogs(getDb()).catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  await seedPromise;
}
