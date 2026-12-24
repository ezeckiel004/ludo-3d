import { config } from 'dotenv';
config({ path: ['.env.local', '.env'], quiet: true });

import { getDb, getPool } from '../src/db/client';
import { seedCatalogs } from '../src/db/seed';

const db = getDb();
await seedCatalogs(db);
console.log('Catalogues semés : succès et cosmétiques.');
await getPool().end();
