import {
  FINISH_POSITION,
  HOME_LANE_START,
  PAWNS_PER_PLAYER,
  SAFE_CELLS,
  START_OFFSETS,
  TRACK_LENGTH,
  type Color,
} from './constants';
import {
  GameError,
  type CaptureRef,
  type GameEvent,
  type GameState,
  type LegalMove,
  type MoveResult,
  type NewGameEvent,
  type PawnState,
  type PlayerConfig,
  type PlayerState,
} from './types';

const MAX_EVENTS = 80;

/** Case de la piste commune (0..51) pour une progression 0..50. */
export function globalCell(color: Color, progress: number): number | null {
  if (progress < 0 || progress > 50) return null;
  return (START_OFFSETS[color] + progress) % TRACK_LENGTH;
}

export function isSafeCell(cell: number): boolean {
  return SAFE_CELLS.includes(cell);
}

export function isFinished(player: PlayerState): boolean {
  return player.pawns.every((pawn) => pawn.pos === FINISH_POSITION);
}

export function activePlayers(state: GameState): PlayerState[] {
  return state.players.filter((player) => !state.rankOrder.includes(player.color));
}

export function currentPlayer(state: GameState): PlayerState {
  const player = state.players[state.turn];
  if (!player) throw new GameError('BAD_CONFIG', 'Joueur courant introuvable.');
  return player;
}

function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

function pushEvent(state: GameState, event: NewGameEvent): void {
  const full = { ...event, seq: state.nextEventSeq } as GameEvent;
  state.nextEventSeq += 1;
  state.events.push(full);
  if (state.events.length > MAX_EVENTS) {
    state.events.splice(0, state.events.length - MAX_EVENTS);
  }
}

export function createInitialState(configs: PlayerConfig[]): GameState {
  if (configs.length < 2 || configs.length > 4) {
    throw new GameError('BAD_CONFIG', 'Il faut entre 2 et 4 joueurs.');
  }
  const seen = new Set<Color>();
  for (const config of configs) {
    if (seen.has(config.color)) {
      throw new GameError('BAD_CONFIG', 'Deux joueurs ne peuvent pas avoir la même couleur.');
    }
    seen.add(config.color);
  }

  const players: PlayerState[] = configs.map((config, index) => ({
    color: config.color,
    name: config.name?.trim() || `Joueur ${index + 1}`,
    isBot: config.isBot ?? false,
    ...(config.botDifficulty ? { botDifficulty: config.botDifficulty } : {}),
    pawns: Array.from({ length: PAWNS_PER_PLAYER }, (_, id) => ({ id, pos: -1 })),
    captures: 0,
    pawnsFinished: 0,
    pawnsLost: 0,
  }));

  return {
    players,
    turn: 0,
    phase: 'roll',
    dice: null,
    lastRoll: null,
    sixStreak: 0,
    rankOrder: [],
    turnNumber: 1,
    nextEventSeq: 1,
    events: [],
    autoMoveAt: null,
  };
}

/** Pions adverses capturables si le pion s'arrête sur `to`. */
export function getCapturesAt(state: GameState, mover: PlayerState, to: number): CaptureRef[] {
  if (to < 0 || to > 50) return [];
  const cell = globalCell(mover.color, to);
  if (cell === null || isSafeCell(cell)) return [];

  const captures: CaptureRef[] = [];
  for (const other of state.players) {
    if (other.color === mover.color) continue;
    const onCell = other.pawns.filter((pawn) => {
      if (pawn.pos < 0 || pawn.pos > 50) return false;
      return globalCell(other.color, pawn.pos) === cell;
    });
    // Deux pions de même couleur (ou plus) sont protégés.
    if (onCell.length === 1) {
      captures.push({ color: other.color, pawnId: onCell[0]!.id });
    }
  }
  return captures;
}

function buildMove(state: GameState, player: PlayerState, pawn: PawnState, dice: number): LegalMove | null {
  if (pawn.pos === FINISH_POSITION) return null;
  if (pawn.pos === -1) {
    if (dice !== 6) return null;
    return {
      color: player.color,
      pawnId: pawn.id,
      from: -1,
      to: 0,
      path: [-1, 0],
      captures: getCapturesAt(state, player, 0),
      finished: false,
      entered: true,
    };
  }
  const to = pawn.pos + dice;
  if (to > FINISH_POSITION) return null; // nombre exact obligatoire
  const path: number[] = [];
  for (let p = pawn.pos; p <= to; p += 1) path.push(p);
  return {
    color: player.color,
    pawnId: pawn.id,
    from: pawn.pos,
    to,
    path,
    captures: getCapturesAt(state, player, to),
    finished: to === FINISH_POSITION,
    entered: false,
  };
}

/** Coups légaux pour un joueur et une valeur de dé. */
export function getLegalMovesFor(state: GameState, color: Color, dice: number): LegalMove[] {
  if (state.phase === 'finished') return [];
  const player = state.players.find((p) => p.color === color);
  if (!player) return [];
  const moves: LegalMove[] = [];
  for (const pawn of player.pawns) {
    const move = buildMove(state, player, pawn, dice);
    if (move) moves.push(move);
  }
  return moves;
}

/** Coups légaux du joueur courant, uniquement en phase de déplacement. */
export function getLegalMoves(state: GameState): LegalMove[] {
  if (state.phase !== 'move' || state.dice === null) return [];
  return getLegalMovesFor(state, currentPlayer(state).color, state.dice);
}

function nextActiveIndex(state: GameState, fromIndex: number): number | null {
  const count = state.players.length;
  for (let step = 1; step <= count; step += 1) {
    const index = (fromIndex + step) % count;
    const player = state.players[index];
    if (player && !state.rankOrder.includes(player.color)) return index;
  }
  return null;
}

function fullRanking(state: GameState, fromIndex: number): void {
  if (state.phase === 'finished') return;
  // Si un seul joueur reste, il est dernier. On complète dans l'ordre du tour.
  const count = state.players.length;
  for (let step = 1; step <= count && state.rankOrder.length < count; step += 1) {
    const player = state.players[(fromIndex + step) % count];
    if (player && !state.rankOrder.includes(player.color)) {
      state.rankOrder.push(player.color);
    }
  }
  state.phase = 'finished';
  state.dice = null;
  state.autoMoveAt = null;
  pushEvent(state, { type: 'game_over', ranking: [...state.rankOrder] });
}

function passTurn(state: GameState, reason: 'normal' | 'no_move' | 'triple_six' | 'timeout'): void {
  const from = currentPlayer(state);
  state.dice = null;
  state.autoMoveAt = null;
  state.sixStreak = 0;

  if (state.rankOrder.length >= state.players.length - 1) {
    pushEvent(state, { type: 'pass', fromColor: from.color, toColor: null, reason });
    fullRanking(state, state.turn);
    return;
  }

  const nextIndex = nextActiveIndex(state, state.turn);
  if (nextIndex === null) {
    pushEvent(state, { type: 'pass', fromColor: from.color, toColor: null, reason });
    fullRanking(state, state.turn);
    return;
  }
  state.turn = nextIndex;
  state.turnNumber += 1;
  state.phase = 'roll';
  pushEvent(state, {
    type: 'pass',
    fromColor: from.color,
    toColor: state.players[nextIndex]!.color,
    reason,
  });
}

/**
 * Applique un lancer de dé (1..6). Le dé est tiré par l'appelant, côté serveur en ligne.
 */
export function applyRoll(previous: GameState, dice: number): GameState {
  if (previous.phase === 'finished') throw new GameError('GAME_OVER', 'La partie est terminée.');
  if (previous.phase !== 'roll') throw new GameError('BAD_PHASE', 'Un déplacement est déjà en cours.');
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) {
    throw new GameError('BAD_DICE', 'Valeur de dé invalide.');
  }

  const state = cloneState(previous);
  const player = currentPlayer(state);
  state.lastRoll = dice;
  state.autoMoveAt = null;

  if (dice === 6 && state.sixStreak >= 2) {
    // Troisième 6 consécutif : annulé, le tour passe.
    pushEvent(state, { type: 'roll', color: player.color, dice, cancelled: true });
    pushEvent(state, { type: 'triple_six', color: player.color });
    state.sixStreak = 0;
    state.dice = null;
    passTurn(state, 'triple_six');
    return state;
  }

  state.sixStreak = dice === 6 ? state.sixStreak + 1 : 0;
  state.dice = dice;

  const moves = getLegalMovesFor(state, player.color, dice);

  pushEvent(state, { type: 'roll', color: player.color, dice });

  if (moves.length === 0) {
    pushEvent(state, { type: 'no_move', color: player.color, dice });
    state.dice = null;
    passTurn(state, 'no_move');
    return state;
  }

  state.phase = 'move';
  return state;
}

/** Applique le déplacement d'un pion du joueur courant. */
export function applyMove(previous: GameState, color: Color, pawnId: number): MoveResult {
  if (previous.phase === 'finished') throw new GameError('GAME_OVER', 'La partie est terminée.');
  if (previous.phase !== 'move') throw new GameError('BAD_PHASE', 'Il faut lancer le dé avant de déplacer.');
  const player = currentPlayer(previous);
  if (player.color !== color) throw new GameError('NOT_YOUR_TURN', "Ce n'est pas le tour de ce joueur.");
  const dice = previous.dice;
  if (dice === null) throw new GameError('BAD_PHASE', 'Aucun lancer actif.');

  const legal = getLegalMovesFor(previous, color, dice);
  const move = legal.find((candidate) => candidate.pawnId === pawnId);
  if (!move) throw new GameError('ILLEGAL_MOVE', 'Ce déplacement est impossible.');

  const state = cloneState(previous);
  const mover = currentPlayer(state);
  const pawn = mover.pawns[pawnId];
  if (!pawn) throw new GameError('ILLEGAL_MOVE', 'Pion introuvable.');

  pawn.pos = move.to;
  if (move.finished) mover.pawnsFinished += 1;

  for (const capture of move.captures) {
    const victim = state.players.find((candidate) => candidate.color === capture.color);
    const victimPawn = victim?.pawns[capture.pawnId];
    if (victim && victimPawn && victimPawn.pos !== -1) {
      victimPawn.pos = -1;
      victim.pawnsLost += 1;
      mover.captures += 1;
    }
  }

  state.dice = null;
  state.autoMoveAt = null;

  pushEvent(state, {
    type: 'move',
    color,
    pawnId,
    from: move.from,
    to: move.to,
    path: move.path,
    captures: move.captures,
    finished: move.finished,
    entered: move.entered,
  });
  for (const capture of move.captures) {
    pushEvent(state, {
      type: 'capture',
      color: capture.color,
      pawnId: capture.pawnId,
      byColor: color,
      byPawnId: pawnId,
    });
  }
  if (move.finished) {
    pushEvent(state, { type: 'finish', color, pawnId });
  }

  // Le joueur vient-il de terminer ses 4 pions ?
  const completedAllPawns = isFinished(mover);
  if (completedAllPawns && !state.rankOrder.includes(mover.color)) {
    state.rankOrder.push(mover.color);
    if (state.rankOrder.length >= state.players.length - 1) {
      fullRanking(state, state.turn);
      return { state, move };
    }
    // Un joueur qui a rentré tous ses pions ne relance pas, même après un 6.
    passTurn(state, 'normal');
    return { state, move };
  }

  const bonusSix = dice === 6;
  const bonusCapture = move.captures.length > 0;
  const bonusFinish = move.finished;

  if (bonusSix || bonusCapture || bonusFinish) {
    state.phase = 'roll';
    state.dice = null;
    const reason = bonusSix ? 'six' : bonusCapture ? 'capture' : 'finish';
    pushEvent(state, { type: 'bonus', color, reason });
    return { state, move };
  }

  passTurn(state, 'normal');
  return { state, move };
}

/** Passe le tour immédiatement (utilisé par les tests et les bots). */
export function skipTurn(previous: GameState): GameState {
  if (previous.phase === 'finished') return previous;
  const state = cloneState(previous);
  passTurn(state, 'timeout');
  return state;
}

/** Vrai si le joueur peut jouer son tour (pas classé et pas en attente). */
export function canPlay(state: GameState): boolean {
  return state.phase !== 'finished' && !state.rankOrder.includes(currentPlayer(state).color);
}

export { HOME_LANE_START, FINISH_POSITION };
