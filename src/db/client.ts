import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import ws from 'ws';
import * as schemaModule from './schema';

// Node 22+ fournit WebSocket nativement ; les versions antérieures utilisent ws.
if (typeof WebSocket === 'undefined') {
  neonConfig.webSocketConstructor = ws;
}

export class ConfigError extends Error {
  code: string;
  constructor(message: string, code = 'CONFIG') {
    super(message);
    this.name = 'ConfigError';
    this.code = code;
  }
}

type PoolLike = InstanceType<typeof Pool>;

declare global {
  // eslint-disable-next-line no-var
  var __ludoPool: PoolLike | undefined;
  // eslint-disable-next-line no-var
  var __ludoDb: ReturnType<typeof createDb> | undefined;
}

function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new ConfigError(
      'Base de données non configurée. Ajoute DATABASE_URL (connexion Neon groupée) dans les variables d’environnement.',
      'DB_NOT_CONFIGURED',
    );
  }
  return url;
}

function createDb() {
  const pool = new Pool({
    connectionString: requireDatabaseUrl(),
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 12_000,
  });
  globalThis.__ludoPool = pool;
  return drizzle(pool, { schema: schemaModule });
}

export function getDb() {
  if (!globalThis.__ludoDb) {
    globalThis.__ludoDb = createDb();
  }
  return globalThis.__ludoDb;
}

export function getPool(): PoolLike {
  if (!globalThis.__ludoPool) getDb();
  return globalThis.__ludoPool!;
}

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbLike = Db | Tx;
