import { randomInt, randomUUID } from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import { getDb, type Tx } from '@/db/client';
import { ensureSeeded } from '@/db/bootstrap';
import { games, moves, roomPlayers, rooms, users } from '@/db/schema';
import { applyMove, applyRoll, createInitialState, currentPlayer, getLegalMoves, isAfrican, seatSlotOf } from '@/game/engine';
import { chooseBotMove } from '@/game/bots';
import { AUTO_MOVE_DELAY_MS, ONLINE_MISSED_TURNS_FOR_BOT, ONLINE_TURN_MS, type Color } from '@/game/constants';
import type { GameState, PlayerConfig, SeatRef } from '@/game/types';
import {
  QUICK_EMOJIS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isValidRoomCode,
  normalizeRoomRules,
  type GameSnapshot,
  type RoomPollResponse,
  type RoomPlayerView,
  type RoomRules,
  type RoomView,
} from '@/lib/catalog';
import { HttpError } from '@/lib/server/errors';
import { enforceRateLimit } from '@/lib/server/rate-limit';
import { awardGameRewards, ensureUserProgress, type ServerIdentity } from '@/lib/server/progression';

type RoomRow = typeof rooms.$inferSelect;
type GameRow = typeof games.$inferSelect;

const PRESENCE_GRACE_MS = 5_500;
const RECONNECT_RESTORE_MS = 8_000;

interface PlayerRow {
  id: string;
  roomId: string;
  userId: string;
  slot: number;
  joinedAt: Date;
  lastSeenAt: Date;
  connected: boolean;
  missedTurns: number;
  botControlled: boolean;
  lastTimeoutTurn: number | null;
  emoji: string | null;
  emojiAt: Date | null;
  name: string;
}

interface StepLog {
  action: string;
  dice?: number | null;
  pawnId?: number | null;
  fromPos?: number | null;
  toPos?: number | null;
  captured?: Array<{ color: number; pawnId: number }>;
}

/* -------------------------------------------------------------------------- */
/*  Lectures et vues                                                          */
/* -------------------------------------------------------------------------- */

async function loadPlayers(tx: Tx, roomId: string): Promise<PlayerRow[]> {
  return tx
    .select({
      id: roomPlayers.id,
      roomId: roomPlayers.roomId,
      userId: roomPlayers.userId,
      slot: roomPlayers.slot,
      joinedAt: roomPlayers.joinedAt,
      lastSeenAt: roomPlayers.lastSeenAt,
      connected: roomPlayers.connected,
      missedTurns: roomPlayers.missedTurns,
      botControlled: roomPlayers.botControlled,
      lastTimeoutTurn: roomPlayers.lastTimeoutTurn,
      emoji: roomPlayers.emoji,
      emojiAt: roomPlayers.emojiAt,
      name: users.name,
    })
    .from(roomPlayers)
    .innerJoin(users, eq(users.id, roomPlayers.userId))
    .where(eq(roomPlayers.roomId, roomId))
    .orderBy(asc(roomPlayers.slot));
}

async function loadLatestGame(tx: Tx, roomId: string, lock = false): Promise<GameRow | null> {
  if (lock) {
    const [row] = await tx
      .select()
      .from(games)
      .where(eq(games.roomId, roomId))
      .orderBy(desc(games.createdAt), desc(games.id))
      .limit(1)
      .for('update');
    return row ?? null;
  }
  const [row] = await tx
    .select()
    .from(games)
    .where(eq(games.roomId, roomId))
    .orderBy(desc(games.createdAt), desc(games.id))
    .limit(1);
  return row ?? null;
}

function toRoomView(
  room: RoomRow,
  rows: PlayerRow[],
  userId: string,
  gameId: string | null,
  now = Date.now(),
  seats?: SeatRef[],
): RoomView {
  const seatColors = (slot: number): Color[] => {
    if (seats) {
      const colors = seats
        .filter((seat) => seat.slot === slot)
        .map((seat) => seat.color)
        .sort((a, b) => a - b);
      if (colors.length > 0) return colors as Color[];
    }
    return [slot as Color];
  };
  const players: RoomPlayerView[] = rows.map((row) => {
    const colors = seatColors(row.slot);
    return {
      userId: row.userId,
      name: row.name,
      slot: row.slot as Color,
      color: colors[0]!,
      colors,
      isHost: row.userId === room.hostId,
      connected: row.userId === userId ? true : Math.abs(now - row.lastSeenAt.getTime()) < PRESENCE_GRACE_MS,
      botControlled: row.botControlled,
      missedTurns: row.missedTurns,
      emoji: row.emoji,
      emojiAt: row.emojiAt ? row.emojiAt.toISOString() : null,
    };
  });
  const mine = rows.find((row) => row.userId === userId);
  const mineColors = mine ? seatColors(mine.slot) : [];
  return {
    id: room.id,
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    maxPlayers: room.maxPlayers,
    rules: normalizeRoomRules(room.rules),
    gameId,
    createdAt: room.createdAt.toISOString(),
    players,
    you: {
      userId,
      color: mine ? mineColors[0]! : null,
      isHost: room.hostId === userId,
    },
  };
}

function makeSnapshot(room: RoomRow, rows: PlayerRow[], game: GameRow, userId: string, now: number): GameSnapshot {
  return {
    room: toRoomView(room, rows, userId, game.id, now, game.state.seats),
    gameId: game.id,
    version: game.version,
    state: game.state,
    serverNow: now,
    turnDeadline: game.state.turnDeadline ?? game.turnDeadline ?? null,
    reward: game.rewards?.[userId] ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/*  Création et salon                                                         */
/* -------------------------------------------------------------------------- */

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } };
  return err?.code === '23505' || err?.cause?.code === '23505';
}

export async function createRoom(identity: ServerIdentity, maxPlayers: number, rulesInput?: Partial<RoomRules> | null): Promise<{ code: string }> {
  await ensureSeeded();
  const db = getDb();
  await enforceRateLimit(db, identity.userId, 'rooms:create', 12, 60);
  const rules = normalizeRoomRules(rulesInput);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = generateRoomCode();
    try {
      await db.transaction(async (tx) => {
        await ensureUserProgress(tx, identity.userId);
        const now = new Date();
        const roomId = randomUUID();
        await tx.insert(rooms).values({
          id: roomId,
          code,
          hostId: identity.userId,
          status: 'waiting',
          maxPlayers,
          rules,
          createdAt: now,
          updatedAt: now,
        });
        await tx.insert(roomPlayers).values({
          id: randomUUID(),
          roomId,
          userId: identity.userId,
          slot: 0,
          joinedAt: now,
          lastSeenAt: now,
          connected: true,
        });
      });
      return { code };
    } catch (error) {
      if (isUniqueViolation(error)) continue;
      throw error;
    }
  }
  throw new HttpError(503, 'Impossible de créer un salon pour le moment. Réessaie.', 'ROOM_CREATE_FAILED');
}

function normalizeCode(code: string): string {
  const clean = code.trim().toUpperCase();
  if (!isValidRoomCode(clean)) {
    throw new HttpError(400, 'Code de salon invalide (6 caractères).', 'BAD_ROOM_CODE');
  }
  return clean;
}

export async function joinRoom(codeInput: string, identity: ServerIdentity): Promise<{ room: RoomView }> {
  await ensureSeeded();
  const code = normalizeCode(codeInput);
  const db = getDb();
  await enforceRateLimit(db, identity.userId, 'rooms:join', 30, 60);

  return db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update');
    if (!room) throw new HttpError(404, 'Salon introuvable. Vérifie le code.', 'ROOM_NOT_FOUND');

    const now = new Date();
    let rows = await loadPlayers(tx, room.id);
    const mine = rows.find((row) => row.userId === identity.userId);

    if (mine) {
      await tx
        .update(roomPlayers)
        .set({ lastSeenAt: now, connected: true })
        .where(eq(roomPlayers.id, mine.id));
      rows = await loadPlayers(tx, room.id);
      const game = await loadLatestGame(tx, room.id);
      return { room: toRoomView(room, rows, identity.userId, game?.id ?? null, now.getTime()) };
    }

    if (room.status !== 'waiting') {
      throw new HttpError(409, 'La partie a déjà commencé dans ce salon.', 'ROOM_ALREADY_STARTED');
    }
    if (rows.length >= room.maxPlayers) {
      throw new HttpError(409, 'Le salon est complet.', 'ROOM_FULL');
    }

    const used = new Set(rows.map((row) => row.slot));
    let slot = 0;
    while (used.has(slot) || slot >= room.maxPlayers) slot += 1;
    if (slot >= room.maxPlayers || slot > 3) {
      throw new HttpError(409, 'Le salon est complet.', 'ROOM_FULL');
    }

    await ensureUserProgress(tx, identity.userId);
    await tx.insert(roomPlayers).values({
      id: randomUUID(),
      roomId: room.id,
      userId: identity.userId,
      slot,
      joinedAt: now,
      lastSeenAt: now,
      connected: true,
    });
    await tx.update(rooms).set({ updatedAt: now }).where(eq(rooms.id, room.id));
    rows = await loadPlayers(tx, room.id);
    return { room: toRoomView(room, rows, identity.userId, null, now.getTime()) };
  });
}

/* -------------------------------------------------------------------------- */
/*  Démarrage, revanche et préparation des parties                            */
/* -------------------------------------------------------------------------- */

function prepareInitialState(room: RoomRow, rows: PlayerRow[], now: number): { state: GameState; rules: ReturnType<typeof normalizeRoomRules> } {
  const rules = normalizeRoomRules(room.rules);
  const sorted = [...rows].sort((a, b) => a.slot - b.slot);
  let configs: PlayerConfig[];
  let seats: SeatRef[] | undefined;
  if (rules.mode === 'african' && sorted.length === 2) {
    // Règle 1 : à 2 joueurs, chacun contrôle 2 couleurs opposées (8 pions).
    // Rouge (0) + jaune (2) contre vert (1) + bleu (3), dans l'ordre du tour autour du plateau.
    const first = sorted[0]!;
    const second = sorted[1]!;
    configs = [
      { color: 0, name: first.name, isBot: false, team: 0 },
      { color: 1, name: second.name, isBot: false, team: 1 },
      { color: 2, name: first.name, isBot: false, team: 0 },
      { color: 3, name: second.name, isBot: false, team: 1 },
    ];
    seats = [
      { slot: first.slot, color: 0 },
      { slot: first.slot, color: 2 },
      { slot: second.slot, color: 1 },
      { slot: second.slot, color: 3 },
    ];
  } else {
    configs = sorted.map((row) => ({ color: row.slot as Color, name: row.name, isBot: false }));
  }
  const state = createInitialState(configs, {
    mode: rules.mode,
    captureToFinish: rules.captureToFinish,
    blockade: rules.blockade,
  });
  if (seats) state.seats = seats;
  state.turnDeadline = now + ONLINE_TURN_MS;
  state.autoMoveAt = null;
  return { state, rules };
}

async function createGameForRunningRoom(
  tx: Tx,
  room: RoomRow,
  rows: PlayerRow[],
  nowMs: number,
): Promise<{ room: RoomRow; rows: PlayerRow[]; game: GameRow }> {
  const now = new Date(nowMs);
  const { state } = prepareInitialState(room, rows, nowMs);
  const gameId = randomUUID();
  const [insertedGame] = await tx
    .insert(games)
    .values({
      id: gameId,
      roomId: room.id,
      state,
      version: 1,
      status: 'playing',
      rewards: {},
      turnDeadline: state.turnDeadline ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const [updatedRoom] = await tx
    .update(rooms)
    .set({ status: 'playing', startedAt: now, updatedAt: now })
    .where(eq(rooms.id, room.id))
    .returning();

  for (const row of rows) {
    await tx
      .update(roomPlayers)
      .set({
        missedTurns: 0,
        botControlled: false,
        lastTimeoutTurn: null,
        connected: false,
        emoji: null,
        emojiAt: null,
        lastSeenAt: now,
      })
      .where(eq(roomPlayers.id, row.id));
  }

  const freshRows = await loadPlayers(tx, room.id);
  return { room: updatedRoom ?? room, rows: freshRows, game: insertedGame! };
}

export async function startRoom(codeInput: string, identity: ServerIdentity): Promise<{ snapshot: GameSnapshot }> {
  await ensureSeeded();
  const code = normalizeCode(codeInput);
  const db = getDb();
  await enforceRateLimit(db, identity.userId, 'rooms:start', 20, 60);

  return db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update');
    if (!room) throw new HttpError(404, 'Salon introuvable.', 'ROOM_NOT_FOUND');
    if (room.hostId !== identity.userId) {
      throw new HttpError(403, 'Seul l’hôte peut lancer la partie.', 'NOT_HOST');
    }
    if (room.status !== 'waiting') {
      throw new HttpError(409, 'La partie est déjà lancée.', 'ROOM_ALREADY_STARTED');
    }
    const rows = await loadPlayers(tx, room.id);
    if (rows.length < 2) {
      throw new HttpError(409, 'Il faut au moins 2 joueurs pour lancer la partie.', 'NOT_ENOUGH_PLAYERS');
    }
    const nowMs = Date.now();
    const created = await createGameForRunningRoom(tx, room, rows, nowMs);
    return { snapshot: makeSnapshot(created.room, created.rows, created.game, identity.userId, nowMs) };
  });
}

export async function rematchRoom(codeInput: string, identity: ServerIdentity): Promise<{ snapshot: GameSnapshot }> {
  await ensureSeeded();
  const code = normalizeCode(codeInput);
  const db = getDb();
  await enforceRateLimit(db, identity.userId, 'rooms:rematch', 20, 60);

  return db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update');
    if (!room) throw new HttpError(404, 'Salon introuvable.', 'ROOM_NOT_FOUND');
    if (room.hostId !== identity.userId) {
      throw new HttpError(403, 'Seul l’hôte peut lancer une revanche.', 'NOT_HOST');
    }
    if (room.status !== 'finished') {
      throw new HttpError(409, 'La partie en cours n’est pas terminée.', 'ROOM_NOT_FINISHED');
    }
    const rows = await loadPlayers(tx, room.id);
    if (rows.length < 2) {
      throw new HttpError(409, 'Il faut au moins 2 joueurs pour une revanche.', 'NOT_ENOUGH_PLAYERS');
    }
    const nowMs = Date.now();
    const created = await createGameForRunningRoom(tx, room, rows, nowMs);
    return { snapshot: makeSnapshot(created.room, created.rows, created.game, identity.userId, nowMs) };
  });
}

/* -------------------------------------------------------------------------- */
/*  Passage de tour automatique et persistance atomique                       */
/* -------------------------------------------------------------------------- */

function decorateNextState(nextState: GameState, previousState: GameState, previousColor: Color, nowMs: number): void {
  if (nextState.phase === 'finished') {
    nextState.turnDeadline = null;
    nextState.autoMoveAt = null;
    return;
  }
  const nextColor = currentPlayer(nextState).color;
  if (nextColor !== previousColor || nextState.turnDeadline == null) {
    nextState.turnDeadline = nowMs + ONLINE_TURN_MS;
  }
  // Sinon (lancer bonus, 6, capture, arrivée) : le chrono du tour continue.
  if (nextState.phase === 'move' && getLegalMoves(nextState).length === 1) {
    nextState.autoMoveAt = nowMs + AUTO_MOVE_DELAY_MS;
  } else {
    nextState.autoMoveAt = null;
  }
  void previousState;
}

async function commitGameStep(
  tx: Tx,
  params: {
    room: RoomRow;
    game: GameRow;
    previousState: GameState;
    nextState: GameState;
    previousColor: Color;
    actorUserId: string;
    log: StepLog;
    nowMs: number;
  },
): Promise<{ game: GameRow; room: RoomRow }> {
  const { room, game, previousState, nextState, previousColor, actorUserId, log, nowMs } = params;
  const now = new Date(nowMs);
  decorateNextState(nextState, previousState, previousColor, nowMs);
  const newVersion = game.version + 1;
  const finished = nextState.phase === 'finished';

  let rewards = game.rewards ?? {};
  if (finished) {
    rewards = await awardGameRewards(tx, { gameId: game.id, roomId: room.id, state: nextState, finishedAt: now });
  }

  const [updatedGame] = await tx
    .update(games)
    .set({
      state: nextState,
      version: newVersion,
      status: finished ? 'finished' : 'playing',
      rewards,
      turnDeadline: nextState.turnDeadline ?? null,
      updatedAt: now,
      ...(finished ? { finishedAt: now } : {}),
    })
    .where(eq(games.id, game.id))
    .returning();

  let updatedRoom = room;
  if (finished) {
    const [r] = await tx.update(rooms).set({ status: 'finished', updatedAt: now }).where(eq(rooms.id, room.id)).returning();
    if (r) updatedRoom = r;
  } else {
    const [r] = await tx.update(rooms).set({ updatedAt: now }).where(eq(rooms.id, room.id)).returning();
    if (r) updatedRoom = r;
  }

  await tx.insert(moves).values({
    gameId: game.id,
    userId: actorUserId,
    version: newVersion,
    turnNumber: nextState.turnNumber,
    action: log.action,
    dice: log.dice ?? null,
    pawnId: log.pawnId ?? null,
    fromPos: log.fromPos ?? null,
    toPos: log.toPos ?? null,
    captured: log.captured ?? [],
    createdAt: now,
  });

  return { game: updatedGame ?? game, room: updatedRoom };
}

/**
 * Joue au plus une action automatique : coup unique, bot remplaçant, ou temps écoulé.
 * Retourne changed = false si le tour humain attend normalement sa décision.
 */
async function advanceGame(
  tx: Tx,
  room: RoomRow,
  game: GameRow,
  rows: PlayerRow[],
  nowMs: number,
): Promise<{ room: RoomRow; game: GameRow; rows: PlayerRow[]; changed: boolean }> {
  if (game.status !== 'playing') return { room, game, rows, changed: false };
  const state = game.state;
  if (state.phase === 'finished') return { room, game, rows, changed: false };

  const current = currentPlayer(state);
  const row = rows.find((candidate) => candidate.slot === seatSlotOf(state, current.color));
  if (!row) return { room, game, rows, changed: false };

  const legal = state.phase === 'move' ? getLegalMoves(state) : [];
  const deadlinePassed = state.turnDeadline != null && nowMs > state.turnDeadline;
  const autoSingleDue = state.phase === 'move' && legal.length === 1 && state.autoMoveAt != null && nowMs >= state.autoMoveAt;

  let action: string | null = null;
  let missedUpdate: { missedTurns: number; botControlled: boolean } | null = null;

  if (autoSingleDue) {
    action = 'auto_move';
  } else if (row.botControlled) {
    action = state.phase === 'roll' ? 'bot_roll' : legal.length > 0 ? 'bot_move' : null;
  } else if (deadlinePassed) {
    if (row.lastTimeoutTurn !== state.turnNumber) {
      const missedTurns = row.missedTurns + 1;
      missedUpdate = {
        missedTurns,
        botControlled: row.botControlled || missedTurns >= ONLINE_MISSED_TURNS_FOR_BOT,
      };
    }
    action = state.phase === 'roll' ? 'timeout_roll' : legal.length > 0 ? 'timeout_move' : null;
  }

  if (missedUpdate) {
    await tx
      .update(roomPlayers)
      .set({
        missedTurns: missedUpdate.missedTurns,
        botControlled: missedUpdate.botControlled,
        lastTimeoutTurn: state.turnNumber,
      })
      .where(eq(roomPlayers.id, row.id));
  }

  if (!action) {
    if (missedUpdate) {
      return { room, game, rows: await loadPlayers(tx, room.id), changed: false };
    }
    return { room, game, rows, changed: false };
  }

  let nextState: GameState;
  let log: StepLog;

  if (action === 'bot_roll' || action === 'timeout_roll') {
    const d1 = randomInt(1, 7);
    if (isAfrican(state)) {
      const d2 = randomInt(1, 7);
      nextState = applyRoll(state, d1, d2);
      log = { action, dice: d1 + d2 };
    } else {
      nextState = applyRoll(state, d1);
      log = { action, dice: d1 };
    }
  } else {
    const move = chooseBotMove(state, 'hard') ?? legal[0];
    if (!move) {
      return { room, game, rows: await loadPlayers(tx, room.id), changed: Boolean(missedUpdate) };
    }
    const result = applyMove(state, move.color, move.pawnId, move.id);
    nextState = result.state;
    log = {
      action,
      dice: state.dice,
      pawnId: move.pawnId,
      fromPos: move.from,
      toPos: move.to,
      captured: move.captures.map((c) => ({ color: c.color, pawnId: c.pawnId })),
    };
  }

  const committed = await commitGameStep(tx, {
    room,
    game,
    previousState: state,
    nextState,
    previousColor: current.color,
    actorUserId: row.userId,
    log,
    nowMs,
  });
  const freshRows = await loadPlayers(tx, committed.room.id);
  return { room: committed.room, game: committed.game, rows: freshRows, changed: true };
}

/* -------------------------------------------------------------------------- */
/*  Synchronisation (temps réel par interrogation)                            */
/* -------------------------------------------------------------------------- */

export async function syncRoom(
  codeInput: string,
  identity: ServerIdentity,
  sinceVersion: number | null,
  sinceGameId: string | null,
): Promise<{ status: 204 } | { status: 200; body: RoomPollResponse }> {
  await ensureSeeded();
  const code = normalizeCode(codeInput);
  const db = getDb();
  await enforceRateLimit(db, identity.userId, 'game:sync', 180, 60);

  return db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update');
    if (!room) throw new HttpError(404, 'Salon introuvable. Vérifie le code.', 'ROOM_NOT_FOUND');

    const nowMs = Date.now();
    const now = new Date(nowMs);
    let rows = await loadPlayers(tx, room.id);
    const mine = rows.find((row) => row.userId === identity.userId);

    if (!mine) {
      if (room.status === 'waiting') {
        return { status: 200 as const, body: { room: toRoomView(room, rows, identity.userId, null, nowMs), snapshot: null } };
      }
      throw new HttpError(403, 'Tu n’es pas membre de ce salon.', 'NOT_IN_ROOM');
    }

    if (room.status === 'waiting') {
      const wasAway = nowMs - mine.lastSeenAt.getTime();
      await tx
        .update(roomPlayers)
        .set({ lastSeenAt: now, connected: true })
        .where(eq(roomPlayers.id, mine.id));
      const updatedRows = rows.map((row) =>
        row.id === mine.id ? { ...row, lastSeenAt: now, connected: true } : row,
      );
      return { status: 200 as const, body: { room: toRoomView(room, updatedRows, identity.userId, null, nowMs), snapshot: null } };
    }

    const game = await loadLatestGame(tx, room.id, true);
    if (!game) throw new HttpError(500, 'Partie introuvable pour ce salon.', 'GAME_MISSING');

    // Présence : le joueur revient après plus de 8 s d'absence → le bot lui rend sa place.
    const wasAway = nowMs - mine.lastSeenAt.getTime();
    let restored = false;
    const presencePatch: { lastSeenAt: Date; connected: boolean; botControlled?: boolean; missedTurns?: number; lastTimeoutTurn?: null } = {
      lastSeenAt: now,
      connected: true,
    };
    if (game.status === 'playing' && mine.botControlled && wasAway > RECONNECT_RESTORE_MS) {
      presencePatch.botControlled = false;
      presencePatch.missedTurns = 0;
      presencePatch.lastTimeoutTurn = null;
      restored = true;
    }
    await tx.update(roomPlayers).set(presencePatch).where(eq(roomPlayers.id, mine.id));
    rows = rows.map((row) => (row.id === mine.id ? { ...row, ...presencePatch } : row));

    let currentRoom = room;
    let currentGame = game;

    if (currentGame.status === 'playing') {
      const advanced = await advanceGame(tx, currentRoom, currentGame, rows, nowMs);
      currentRoom = advanced.room;
      currentGame = advanced.game;
      rows = advanced.rows;
      if (advanced.changed) restored = false; // la version a déjà été incrémentée
    }

    if (restored && currentGame.status === 'playing') {
      const [bumped] = await tx
        .update(games)
        .set({ version: currentGame.version + 1, updatedAt: now })
        .where(eq(games.id, currentGame.id))
        .returning();
      if (bumped) currentGame = bumped;
    }

    const unchanged =
      sinceGameId !== null &&
      sinceVersion !== null &&
      sinceGameId === currentGame.id &&
      sinceVersion === currentGame.version;

    if (unchanged) return { status: 204 as const };

    // Recharge le salon s'il a changé de statut pendant l'étape automatique.
    if (currentRoom.status !== room.status) {
      const [refreshedRoom] = await tx.select().from(rooms).where(eq(rooms.id, room.id));
      if (refreshedRoom) currentRoom = refreshedRoom;
    }

    const snapshot = makeSnapshot(currentRoom, rows, currentGame, identity.userId, nowMs);
    return { status: 200 as const, body: { room: snapshot.room, snapshot } };
  });
}

/* -------------------------------------------------------------------------- */
/*  Actions du joueur                                                         */
/* -------------------------------------------------------------------------- */

export type PlayerAction = { type: 'roll' } | { type: 'move'; pawnId: number; moveId?: string };

export async function performAction(
  codeInput: string,
  identity: ServerIdentity,
  expectedVersion: number,
  action: PlayerAction,
): Promise<{ snapshot: GameSnapshot }> {
  await ensureSeeded();
  const code = normalizeCode(codeInput);
  const db = getDb();
  await enforceRateLimit(db, identity.userId, 'game:action', 120, 60);

  return db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update');
    if (!room) throw new HttpError(404, 'Salon introuvable.', 'ROOM_NOT_FOUND');
    if (room.status !== 'playing') {
      throw new HttpError(409, room.status === 'finished' ? 'La partie est terminée.' : 'La partie n’a pas encore commencé.', 'ROOM_NOT_PLAYING');
    }
    const rows = await loadPlayers(tx, room.id);
    const mine = rows.find((row) => row.userId === identity.userId);
    if (!mine) throw new HttpError(403, 'Tu n’es pas membre de ce salon.', 'NOT_IN_ROOM');
    if (mine.botControlled) {
      throw new HttpError(409, 'Un bot joue à ta place. Reprends la main pour rejouer.', 'BOT_CONTROLLED');
    }

    const game = await loadLatestGame(tx, room.id, true);
    if (!game) throw new HttpError(500, 'Partie introuvable.', 'GAME_MISSING');
    if (game.status === 'finished' || game.state.phase === 'finished') {
      throw new HttpError(409, 'La partie est terminée.', 'GAME_OVER');
    }
    if (expectedVersion !== game.version) {
      throw new HttpError(409, 'La partie a avancé. Synchronisation en cours…', 'VERSION_CONFLICT');
    }

    const nowMs = Date.now();
    const state = game.state;
    const current = currentPlayer(state);

    if (seatSlotOf(state, current.color) !== mine.slot) {
      throw new HttpError(403, 'Ce n’est pas ton tour.', 'NOT_YOUR_TURN');
    }
    if (state.turnDeadline != null && nowMs > state.turnDeadline) {
      throw new HttpError(409, 'Temps écoulé pour ce tour. Le coup automatique prend le relais.', 'TIMEOUT');
    }

    let nextState: GameState;
    let log: StepLog;

    if (action.type === 'roll') {
      if (state.phase !== 'roll') {
        throw new HttpError(409, 'Le dé a déjà été lancé : choisis un pion.', 'BAD_PHASE');
      }
      if (isAfrican(state)) {
        const d1 = randomInt(1, 7);
        const d2 = randomInt(1, 7);
        nextState = applyRoll(state, d1, d2);
        log = { action: 'roll', dice: d1 + d2 };
      } else {
        const dice = randomInt(1, 7);
        nextState = applyRoll(state, dice);
        log = { action: 'roll', dice };
      }
    } else {
      if (state.phase !== 'move') {
        throw new HttpError(409, 'Il faut d’abord lancer le dé.', 'BAD_PHASE');
      }
      const legal = getLegalMoves(state);
      const move = action.moveId
        ? legal.find((candidate) => candidate.id === action.moveId)
        : legal.find((candidate) => candidate.pawnId === action.pawnId);
      if (!move) throw new HttpError(409, 'Ce déplacement est impossible.', 'ILLEGAL_MOVE');
      const result = applyMove(state, move.color, move.pawnId, move.id);
      nextState = result.state;
      log = {
        action: 'move',
        dice: state.dice,
        pawnId: move.pawnId,
        fromPos: move.from,
        toPos: move.to,
        captured: move.captures.map((c) => ({ color: c.color, pawnId: c.pawnId })),
      };
    }

    await tx.update(roomPlayers).set({ lastSeenAt: new Date(nowMs), connected: true }).where(eq(roomPlayers.id, mine.id));

    const committed = await commitGameStep(tx, {
      room,
      game,
      previousState: state,
      nextState,
      previousColor: current.color,
      actorUserId: identity.userId,
      log,
      nowMs,
    });

    const freshRows = await loadPlayers(tx, room.id);
    // Recharge le salon pour refléter un éventuel passage en « finished ».
    const [freshRoom] = await tx.select().from(rooms).where(eq(rooms.id, room.id));
    const snapshot = makeSnapshot(freshRoom ?? committed.room, freshRows, committed.game, identity.userId, nowMs);
    return { snapshot };
  });
}

/* -------------------------------------------------------------------------- */
/*  Reprise de main et emojis                                                 */
/* -------------------------------------------------------------------------- */

export async function resumePlayer(codeInput: string, identity: ServerIdentity): Promise<{ snapshot: GameSnapshot }> {
  await ensureSeeded();
  const code = normalizeCode(codeInput);
  const db = getDb();
  await enforceRateLimit(db, identity.userId, 'game:resume', 30, 60);

  return db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update');
    if (!room) throw new HttpError(404, 'Salon introuvable.', 'ROOM_NOT_FOUND');
    const rows = await loadPlayers(tx, room.id);
    const mine = rows.find((row) => row.userId === identity.userId);
    if (!mine) throw new HttpError(403, 'Tu n’es pas membre de ce salon.', 'NOT_IN_ROOM');

    const nowMs = Date.now();
    const now = new Date(nowMs);
    await tx
      .update(roomPlayers)
      .set({ botControlled: false, missedTurns: 0, lastTimeoutTurn: null, lastSeenAt: now, connected: true })
      .where(eq(roomPlayers.id, mine.id));

    const game = await loadLatestGame(tx, room.id, true);
    if (!game) throw new HttpError(500, 'Partie introuvable.', 'GAME_MISSING');
    let currentGame = game;
    if (game.status === 'playing') {
      const [bumped] = await tx
        .update(games)
        .set({ version: game.version + 1, updatedAt: now })
        .where(eq(games.id, game.id))
        .returning();
      if (bumped) currentGame = bumped;
    }
    const freshRows = await loadPlayers(tx, room.id);
    return { snapshot: makeSnapshot(room, freshRows, currentGame, identity.userId, nowMs) };
  });
}

export async function sendEmoji(codeInput: string, identity: ServerIdentity, emoji: string): Promise<{ room: RoomView }> {
  if (!QUICK_EMOJIS.includes(emoji as (typeof QUICK_EMOJIS)[number])) {
    throw new HttpError(400, 'Emoji non autorisé.', 'BAD_EMOJI');
  }
  const code = normalizeCode(codeInput);
  const db = getDb();
  await enforceRateLimit(db, identity.userId, 'game:emoji', 60, 60);

  return db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update');
    if (!room) throw new HttpError(404, 'Salon introuvable.', 'ROOM_NOT_FOUND');
    const rows = await loadPlayers(tx, room.id);
    const mine = rows.find((row) => row.userId === identity.userId);
    if (!mine) throw new HttpError(403, 'Tu n’es pas membre de ce salon.', 'NOT_IN_ROOM');

    const nowMs = Date.now();
    const now = new Date(nowMs);
    await tx
      .update(roomPlayers)
      .set({ emoji, emojiAt: now, lastSeenAt: now, connected: true })
      .where(eq(roomPlayers.id, mine.id));

    const latest = await loadLatestGame(tx, room.id, true);
    if (latest) {
      if (latest.status === 'playing') {
        await tx.update(games).set({ version: latest.version + 1, updatedAt: now }).where(eq(games.id, latest.id));
      }
    } else {
      await tx.update(rooms).set({ updatedAt: now }).where(eq(rooms.id, room.id));
    }
    const freshRows = await loadPlayers(tx, room.id);
    return { room: toRoomView(room, freshRows, identity.userId, latest?.id ?? null, nowMs) };
  });
}

/* -------------------------------------------------------------------------- */
/*  Sortie volontaire d'un salon                                             */
/* -------------------------------------------------------------------------- */

/**
 * Quitte un salon. En attente : libère la place (ou supprime le salon si l'hôte part).
 * En jeu : le joueur est immédiatement confié à un bot, mais peut revenir via le lien tant que la partie dure.
 */
export async function leaveRoom(codeInput: string, identity: ServerIdentity): Promise<{ ok: true }> {
  const code = normalizeCode(codeInput);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [room] = await tx.select().from(rooms).where(eq(rooms.code, code)).for('update');
    if (!room) return { ok: true as const };
    const rows = await loadPlayers(tx, room.id);
    const mine = rows.find((row) => row.userId === identity.userId);
    if (!mine) return { ok: true as const };

    const nowMs = Date.now();
    const now = new Date(nowMs);

    if (room.status === 'waiting') {
      if (room.hostId === identity.userId) {
        await tx.delete(roomPlayers).where(eq(roomPlayers.roomId, room.id));
        await tx.delete(rooms).where(eq(rooms.id, room.id));
      } else {
        await tx.delete(roomPlayers).where(eq(roomPlayers.id, mine.id));
        await tx.update(rooms).set({ updatedAt: now }).where(eq(rooms.id, room.id));
      }
      return { ok: true as const };
    }

    await tx
      .update(roomPlayers)
      .set({
        connected: false,
        lastSeenAt: new Date(0),
        ...(room.status === 'playing' && !mine.botControlled
          ? { botControlled: true, missedTurns: Math.max(mine.missedTurns, ONLINE_MISSED_TURNS_FOR_BOT) }
          : {}),
      })
      .where(eq(roomPlayers.id, mine.id));

    if (room.status === 'playing') {
      const latest = await loadLatestGame(tx, room.id, true);
      if (latest && latest.status === 'playing') {
        await tx.update(games).set({ version: latest.version + 1, updatedAt: now }).where(eq(games.id, latest.id));
      }
    }
    return { ok: true as const };
  });
}
