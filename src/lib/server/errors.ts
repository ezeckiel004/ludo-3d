import { ZodError, type ZodType } from 'zod';
import { ConfigError } from '@/db/client';

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = 'ERROR') {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function jsonError(error: unknown): Response {
  if (error instanceof HttpError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  if (error instanceof ConfigError) {
    return Response.json({ error: error.message, code: error.code }, { status: 503 });
  }
  if (error instanceof ZodError) {
    const first = error.issues[0];
    const path = first?.path?.join('.');
    return Response.json(
      { error: path ? `Donnée invalide (${path}) : ${first?.message ?? 'valeur refusée'}` : 'Données invalides.', code: 'VALIDATION' },
      { status: 400 },
    );
  }
  console.error('[ludo-3d] erreur serveur inattendue', error);
  return Response.json({ error: 'Erreur interne du serveur. Réessaie dans un instant.', code: 'INTERNAL' }, { status: 500 });
}

export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new HttpError(400, 'Corps de requête JSON invalide.', 'BAD_JSON');
  }
  return schema.parse(raw);
}

export function jsonOk<T>(data: T, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function noContent(): Response {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
