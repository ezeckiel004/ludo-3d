import { betterAuth } from 'better-auth';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { ConfigError, getDb } from '@/db/client';
import * as schemaModule from '@/db/schema';

let authInstance: ReturnType<typeof createAuth> | null = null;

function withHttps(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/\/$/, '');
  if (!trimmed) return null;
  return trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
}

function trustedOrigins(baseURL: string): string[] {
  const origins = new Set<string>();
  origins.add(baseURL);
  for (const candidate of [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]) {
    const normalized = withHttps(candidate);
    if (normalized) origins.add(normalized);
  }
  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }
  return [...origins];
}

function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new ConfigError(
      'Comptes indisponibles : ajoute BETTER_AUTH_SECRET dans les variables d’environnement.',
      'AUTH_NOT_CONFIGURED',
    );
  }
  const baseURL =
    withHttps(process.env.BETTER_AUTH_URL) ??
    withHttps(process.env.NEXT_PUBLIC_APP_URL) ??
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000');

  return betterAuth({
    baseURL,
    secret,
    database: drizzleAdapter(getDb(), {
      provider: 'pg',
      schema: schemaModule,
      usePlural: true,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    trustedOrigins: trustedOrigins(baseURL),
    advanced: {
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
      },
    },
  });
}

export function getAuth() {
  if (!authInstance) authInstance = createAuth();
  return authInstance;
}
