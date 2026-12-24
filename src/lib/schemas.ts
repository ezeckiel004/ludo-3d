import { z } from 'zod';

export const guestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Choisis un pseudo.')
    .max(20, 'Le pseudo ne doit pas dépasser 20 caractères.')
    .optional(),
});

export const emptySchema = z.object({});

export const roomRulesSchema = z.object({
  mode: z.enum(['classic', 'african']),
  captureToFinish: z.boolean().optional(),
  blockade: z.boolean().optional(),
});

export const createRoomSchema = z.object({
  maxPlayers: z.number().int().min(2, '2 joueurs minimum.').max(4, '4 joueurs maximum.'),
  rules: roomRulesSchema.optional(),
});

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/, 'Code de salon invalide.');

export const actionSchema = z.object({
  expectedVersion: z.number().int().min(0),
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('roll') }),
    z.object({
      type: z.literal('move'),
      pawnId: z.number().int().min(0).max(3),
      moveId: z.string().min(1).max(64).optional(),
    }),
  ]),
});

export const emojiSchema = z.object({
  emoji: z.string().min(1).max(8),
});

export const cosmeticSchema = z.object({
  cosmeticId: z.string().min(1).max(64),
});
