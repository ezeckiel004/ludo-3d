import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

// Drizzle Kit lit .env.local (Next.js) puis .env ; jamais .env.example.
config({ path: ['.env.local', '.env'], quiet: true });

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    // Les migrations utilisent la connexion DIRECTE (sans -pooler).
    url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '',
  },
  strict: true,
  verbose: false,
});
