import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { GameRules, GameState } from '@/game/types';
import type { AchievementId, CosmeticType, RewardSummary } from '@/lib/catalog';

/* -------------------------------------------------------------------------- */
/*  Utilisateurs et authentification Better Auth                              */
/* -------------------------------------------------------------------------- */

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  // Champs propres aux invités (un compte Better Auth a isGuest = false).
  isGuest: boolean('is_guest').notNull().default(false),
  guestTokenHash: text('guest_token_hash').unique(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('accounts_user_id_idx').on(table.userId)],
);

export const verifications = pgTable(
  'verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('verifications_identifier_idx').on(table.identifier)],
);

/* -------------------------------------------------------------------------- */
/*  Progression                                                               */
/* -------------------------------------------------------------------------- */

export const playerStats = pgTable(
  'player_stats',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    xp: integer('xp').notNull().default(0),
    level: integer('level').notNull().default(1),
    coins: integer('coins').notNull().default(0),
    gamesPlayed: integer('games_played').notNull().default(0),
    onlineGames: integer('online_games').notNull().default(0),
    wins: integer('wins').notNull().default(0),
    onlineWins: integer('online_wins').notNull().default(0),
    secondPlaces: integer('second_places').notNull().default(0),
    captures: integer('captures').notNull().default(0),
    pawnsHome: integer('pawns_home').notNull().default(0),
    untouchableWins: integer('untouchable_wins').notNull().default(0),
    currentStreak: integer('current_streak').notNull().default(0),
    bestStreak: integer('best_streak').notNull().default(0),
    lastDailyDate: text('last_daily_date'),
    equipped: jsonb('equipped')
      .$type<Record<CosmeticType, string>>()
      .notNull()
      .default({ pion_skin: 'pion_classique', dice_skin: 'dice_ivoire', board_skin: 'board_bois' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('player_stats_xp_idx').on(table.xp.desc()),
    index('player_stats_online_games_idx').on(table.onlineGames),
  ],
);

/* -------------------------------------------------------------------------- */
/*  Salons, parties et coups                                                  */
/* -------------------------------------------------------------------------- */

export const rooms = pgTable(
  'rooms',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    hostId: text('host_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').$type<'waiting' | 'playing' | 'finished'>().notNull().default('waiting'),
    maxPlayers: integer('max_players').notNull().default(4),
    rules: jsonb('rules')
      .$type<GameRules>()
      .notNull()
      .default({ mode: 'classic', captureToFinish: false, blockade: false }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
  },
  (table) => [index('rooms_status_idx').on(table.status)],
);

export const roomPlayers = pgTable(
  'room_players',
  {
    id: text('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    slot: integer('slot').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    connected: boolean('connected').notNull().default(false),
    missedTurns: integer('missed_turns').notNull().default(0),
    botControlled: boolean('bot_controlled').notNull().default(false),
    lastTimeoutTurn: integer('last_timeout_turn'),
    emoji: text('emoji'),
    emojiAt: timestamp('emoji_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('room_players_room_user_unique').on(table.roomId, table.userId),
    uniqueIndex('room_players_room_slot_unique').on(table.roomId, table.slot),
    index('room_players_user_idx').on(table.userId),
  ],
);

export const games = pgTable(
  'games',
  {
    id: text('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    state: jsonb('state').$type<GameState>().notNull(),
    version: integer('version').notNull().default(1),
    status: text('status').$type<'playing' | 'finished'>().notNull().default('playing'),
    rewards: jsonb('rewards').$type<Record<string, RewardSummary>>().notNull().default({}),
    turnDeadline: bigint('turn_deadline', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('games_room_created_idx').on(table.roomId, table.createdAt),
    index('games_status_idx').on(table.status),
  ],
);

export const moves = pgTable(
  'moves',
  {
    id: serial('id').primaryKey(),
    gameId: text('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    version: integer('version').notNull(),
    turnNumber: integer('turn_number').notNull(),
    action: text('action').notNull(),
    dice: integer('dice'),
    pawnId: integer('pawn_id'),
    fromPos: integer('from_pos'),
    toPos: integer('to_pos'),
    captured: jsonb('captured').$type<Array<{ color: number; pawnId: number }>>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('moves_game_version_unique').on(table.gameId, table.version),
    index('moves_game_created_idx').on(table.gameId, table.createdAt),
  ],
);

/* -------------------------------------------------------------------------- */
/*  Récompenses, succès, cosmétiques                                          */
/* -------------------------------------------------------------------------- */

export const xpEvents = pgTable(
  'xp_events',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    gameId: text('game_id').references(() => games.id, { onDelete: 'set null' }),
    kind: text('kind').$type<'game_completed' | 'victory' | 'second' | 'capture' | 'pawn_home' | 'achievement'>().notNull(),
    ref: text('ref').notNull().default(''),
    amount: integer('amount').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('xp_events_unique_award').on(table.userId, table.gameId, table.kind, table.ref),
    index('xp_events_user_idx').on(table.userId),
  ],
);

export const achievements = pgTable('achievements', {
  id: text('id').$type<AchievementId>().primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  icon: text('icon').notNull(),
  rewardCoins: integer('reward_coins').notNull(),
  target: integer('target').notNull(),
});

export const userAchievements = pgTable(
  'user_achievements',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    achievementId: text('achievement_id')
      .$type<AchievementId>()
      .notNull()
      .references(() => achievements.id, { onDelete: 'cascade' }),
    unlockedAt: timestamp('unlocked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.achievementId] }), index('user_achievements_user_idx').on(table.userId)],
);

export const cosmetics = pgTable('cosmetics', {
  id: text('id').primaryKey(),
  type: text('type').$type<CosmeticType>().notNull(),
  skin: text('skin').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  cost: integer('cost').notNull(),
  unlockLevel: integer('unlock_level'),
  rarity: text('rarity').notNull(),
  swatch: jsonb('swatch').$type<string[]>().notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const userCosmetics = pgTable(
  'user_cosmetics',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    cosmeticId: text('cosmetic_id')
      .notNull()
      .references(() => cosmetics.id, { onDelete: 'cascade' }),
    source: text('source').notNull().default('starter'),
    acquiredAt: timestamp('acquired_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.cosmeticId] }), index('user_cosmetics_user_idx').on(table.userId)],
);

export const dailyRewards = pgTable(
  'daily_rewards',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    claimDate: text('claim_date').notNull(),
    streak: integer('streak').notNull(),
    coins: integer('coins').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('daily_rewards_user_date_unique').on(table.userId, table.claimDate),
    index('daily_rewards_user_idx').on(table.userId),
  ],
);

/* -------------------------------------------------------------------------- */
/*  Limitation de débit (par utilisateur)                                     */
/* -------------------------------------------------------------------------- */

export const rateLimits = pgTable(
  'rate_limits',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bucket: text('bucket').notNull(),
    count: integer('count').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.bucket] }), index('rate_limits_expires_idx').on(table.expiresAt)],
);

export const schema = {
  users,
  sessions,
  accounts,
  verifications,
  playerStats,
  rooms,
  roomPlayers,
  games,
  moves,
  xpEvents,
  achievements,
  userAchievements,
  cosmetics,
  userCosmetics,
  dailyRewards,
  rateLimits,
};

export type Schema = typeof schema;
export type DbRow<T extends { $inferSelect: unknown }> = T['$inferSelect'];
export const nowSql = sql`now()`;
