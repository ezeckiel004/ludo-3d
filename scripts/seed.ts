import { config } from 'dotenv';
config({ path: ['.env.local', '.env'], quiet: true });

import { getDb, getPool } from '../src/db/client';
import { seedCatalogs } from '../src/db/seed';

async function main() {
  const db = getDb();
  await seedCatalogs(db);
  console.log('Catalogues semés : succès et cosmétiques.');
  await getPool().end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
