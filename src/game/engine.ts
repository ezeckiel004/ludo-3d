import {
  BASE_PATH_POSITION,
  COLORS,
  FINISH_POSITION,
  HOME_LANE_START,
  PAWNS_PER_PLAYER,
  SAFE_CELLS,
  START_OFFSETS,
  TRACK_LENGTH,
  type Color,
} from './constants';
import {
  CLASSIC_RULES,
  GameError,
  type CaptureRef,
  type GameEvent,
  type GameRules,
  type GameState,
  type LegalMove,
  type MoveKind,
  type MoveResult,
  type NewGameEvent,
  type PawnState,
  type PlayerConfig,
  type PlayerState,
} from './types';

const MAX_EVENTS = 80;

/* -------------------------------------------------------------------------- */
/*  Règles et équipes                                                         */
/* -------------------------------------------------------------------------- */

export function normalizeRules(rules?: GameRules | null): Required<GameRules> {
  const mode = rules?.mode === 'african' ? 'african' : 'classic';
  if (mode === 'classic') return { mode: 'classic', blockade: false };
  return {
    mode: 'african',
    blockade: Boolean(rules?.blockade),
  };
}

export function rulesOf(state: GameState): Required<GameRules> {
  return normalizeRules(state.rules);
}

export function isAfrican(state: GameState): boolean {
  return state.rules?.mode === 'african';
}

/**
 * Progression d'un pion sur son propre parcours pour une case située `k` cases derrière
 * sa case de départ. La piste étant circulaire, cette case correspond à la fin du
 * parcours (juste avant le couloir final) : 0..50, ou -1 pour la case juste avant le départ
 * (qui ne fait pas partie du parcours).
 */
export function progressBehindStart(k: number): number {
  const r = ((k % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  if (r === 0) return 0;
  if (r === 1) return -1;
  return TRACK_LENGTH - r;
}

/** Progression d'un pion sur son parcours : 0..50, 51..55 couloir, 56 arrivée, -1 base ou case avant le départ. */
export function pawnProgress(pawn: PawnState): number {
  if (pawn.behind != null && pawn.behind > 0) return progressBehindStart(pawn.behind);
  return pawn.pos;
}

/** Case de la piste commune pour une progression signée (négative = derrière le départ). */
export function globalCellAt(color: Color, progress: number): number {
  return (((START_OFFSETS[color] + progress) % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
}

/** Case de la piste commune où se trouve un pion (y compris derrière son départ), ou null. */
export function pawnTrackCell(color: Color, pawn: PawnState): number | null {
  if (pawn.lane != null) return null;
  if (pawn.behind != null && pawn.behind > 0) return globalCellAt(color, -pawn.behind);
  if (pawn.pos < 0 || pawn.pos > 50) return null;
  return globalCell(color, pawn.pos);
}

function isBlockadeEnabled(state: GameState): boolean {
  return isAfrican(state) && Boolean(state.rules?.blockade);
}

/** Équipe d'un joueur moteur. Sans équipe explicite, chaque couleur est seule. */
export function teamOf(player: PlayerState): number {
  return player.team ?? player.color;
}

function sameSide(a: PlayerState, b: PlayerState): boolean {
  return teamOf(a) === teamOf(b);
}

/** Place de salon d'une couleur moteur (mode africain à 2 joueurs : 2 couleurs par place). */
export function seatSlotOf(state: GameState, color: Color): number {
  return state.seats?.find((seat) => seat.color === color)?.slot ?? color;
}

/** Progression (pour la couleur `pawnColor`) de la case d'entrée du couloir `laneColor`. */
export function entryProgress(pawnColor: Color, laneColor: Color): number {
  return (START_OFFSETS[laneColor] + 50 - START_OFFSETS[pawnColor] + 52) % 52;
}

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

export function createInitialState(configs: PlayerConfig[], rules?: GameRules): GameState {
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
  const normalized = normalizeRules(rules);

  const players: PlayerState[] = configs.map((config, index) => ({
    color: config.color,
    name: config.name?.trim() || `Joueur ${index + 1}`,
    isBot: config.isBot ?? false,
    ...(config.botDifficulty ? { botDifficulty: config.botDifficulty } : {}),
    ...(config.team !== undefined ? { team: config.team } : {}),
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
    rules: normalized,
    diceValues: null,
    dicePair: null,
    lastPair: null,
  };
}

/* -------------------------------------------------------------------------- */
/*  Captures, barrages et protection                                          */
/* -------------------------------------------------------------------------- */

/** Vrai si la case de piste `cell` porte un barrage adverse (option africaine 12). */
function hasBarrage(state: GameState, mover: PlayerState, cell: number): boolean {
  if (!isBlockadeEnabled(state)) return false;
  const counts = new Map<Color, number>();
  for (const other of state.players) {
    if (sameSide(mover, other)) continue;
    for (const pawn of other.pawns) {
      if (pawnTrackCell(other.color, pawn) !== cell) continue;
      const count = (counts.get(other.color) ?? 0) + 1;
      counts.set(other.color, count);
      if (count >= 2) return true;
    }
  }
  return false;
}

/** Pions adverses capturables sur une case de la piste commune (règles africaines). */
function africanTrackCapturesAtCell(state: GameState, mover: PlayerState, cell: number): CaptureRef[] {
  const byColor = new Map<Color, CaptureRef[]>();
  for (const other of state.players) {
    if (sameSide(mover, other)) continue;
    for (const pawn of other.pawns) {
      if (pawnTrackCell(other.color, pawn) !== cell) continue;
      const list = byColor.get(other.color) ?? [];
      list.push({ color: other.color, pawnId: pawn.id });
      byColor.set(other.color, list);
    }
  }
  const captures: CaptureRef[] = [];
  for (const list of byColor.values()) {
    // Option barrage : un groupe de 2 pions adverses de même couleur n'est pas capturable.
    if (isBlockadeEnabled(state) && list.length >= 2) continue;
    captures.push(...list);
  }
  return captures;
}

/**
 * Pions adverses capturables si le pion du joueur `mover` s'arrête sur `to`.
 * `laneColor` précise le couloir quand `to` est dans un couloir (51..55).
 */
export function getCapturesAt(
  state: GameState,
  mover: PlayerState,
  to: number,
  moverColor: Color = mover.color,
  laneColor: Color | null = null,
): CaptureRef[] {
  if (!isAfrican(state)) {
    if (to < 0 || to > 50) return [];
    const cell = globalCell(moverColor, to);
    if (cell === null || isSafeCell(cell)) return [];

    const captures: CaptureRef[] = [];
    for (const other of state.players) {
      if (sameSide(mover, other)) continue;
      const onCell = other.pawns.filter((pawn) => pawnTrackCell(other.color, pawn) === cell);
      // Deux pions de même couleur (ou plus) sont protégés.
      if (onCell.length === 1) {
        captures.push({ color: other.color, pawnId: onCell[0]!.id });
      }
    }
    return captures;
  }

  // Règles africaines : capture partout, y compris sur les cases sûres.
  if (to < 0) {
    // Progression négative : case située derrière la case de départ (capture rapide).
    return africanTrackCapturesAtCell(state, mover, globalCellAt(moverColor, to));
  }

  if (to >= 51 && to <= 55) {
    const lane = laneColor ?? moverColor;
    if (lane === moverColor) {
      // Couloir propre : seuls les intrus bloqués peuvent être capturés, par le propriétaire.
      const captures: CaptureRef[] = [];
      for (const other of state.players) {
        if (sameSide(mover, other)) continue;
        for (const pawn of other.pawns) {
          if (pawn.lane === moverColor && pawn.pos === to) captures.push({ color: other.color, pawnId: pawn.id });
        }
      }
      return captures;
    }
    // Couloir adverse : seuls les pions du propriétaire du couloir y sont capturables.
    const owner = state.players.find((player) => player.color === lane);
    if (!owner) return [];
    return owner.pawns
      .filter((pawn) => pawn.lane == null && pawn.pos === to)
      .map((pawn) => ({ color: owner.color, pawnId: pawn.id }));
  }
  if (to > 50) return [];

  const cell = globalCell(moverColor, to);
  if (cell === null) return [];
  return africanTrackCapturesAtCell(state, mover, cell);
}

/* -------------------------------------------------------------------------- */
/*  Coups légaux — mode classique                                             */
/* -------------------------------------------------------------------------- */

function classicMoveId(pawnId: number, to: number): string {
  return `move:${pawnId}:1:f:x:${to}`;
}

function buildClassicMove(state: GameState, player: PlayerState, pawn: PawnState, dice: number): LegalMove | null {
  if (pawn.pos === FINISH_POSITION) return null;
  if (pawn.pos === -1) {
    if (dice !== 6) return null;
    return {
      id: classicMoveId(pawn.id, 0),
      color: player.color,
      pawnId: pawn.id,
      from: -1,
      to: 0,
      path: [BASE_PATH_POSITION, 0],
      captures: getCapturesAt(state, player, 0),
      finished: false,
      entered: true,
      diceMask: 1,
      kind: 'move',
      backward: false,
      laneTarget: null,
    };
  }
  const to = pawn.pos + dice;
  if (to > FINISH_POSITION) return null; // nombre exact obligatoire
  const path: number[] = [];
  for (let p = pawn.pos; p <= to; p += 1) path.push(p);
  return {
    id: classicMoveId(pawn.id, to),
    color: player.color,
    pawnId: pawn.id,
    from: pawn.pos,
    to,
    path,
    captures: getCapturesAt(state, player, to),
    finished: to === FINISH_POSITION,
    entered: false,
    diceMask: 1,
    kind: 'move',
    backward: false,
    laneTarget: null,
  };
}

/* -------------------------------------------------------------------------- */
/*  Coups légaux — règles africaines                                          */
/* -------------------------------------------------------------------------- */

interface DiceOption {
  values: number[];
  mask: number;
  total: number;
}

function africanDiceOptions(values: number[]): DiceOption[] {
  if (values.length === 0) return [];
  if (values.length === 1) {
    const value = values[0]!;
    return [{ values: [value], mask: 1, total: value }];
  }
  const a = values[0]!;
  const b = values[1]!;
  const options: DiceOption[] = [{ values: [a], mask: 1, total: a }];
  if (b !== a) options.push({ values: [b], mask: 2, total: b });
  options.push({ values: [a, b], mask: 3, total: a + b });
  return options;
}

function africanMoveId(kind: MoveKind, pawnId: number, diceMask: number, backward: boolean, laneTarget: Color | null, to: number): string {
  return `${kind}:${pawnId}:${diceMask}:${backward ? 'b' : 'f'}:${laneTarget ?? 'x'}:${to}`;
}

function africanMovesForPawn(state: GameState, player: PlayerState, pawn: PawnState, options: DiceOption[]): LegalMove[] {
  const moves: LegalMove[] = [];
  const color = player.color;
  if (pawn.pos === FINISH_POSITION) return moves;
  // Pion bloqué dans un couloir adverse : seule la libération par double 6 est possible.
  if (pawn.lane != null) return moves;
  // Un même pion ne joue pas les deux dés séparés : après un déplacement avec un seul dé,
  // il ne peut plus être choisi pour le dé restant (un autre pion doit jouer ce dé).
  if (state.singleDiePawn != null && pawn.id === state.singleDiePawn) return moves;

  const progress = pawnProgress(pawn);

  for (const opt of options) {
    const steps = opt.total;

    // 1) Base : sortie sur la piste, ou récupération d'un pion retenu chez l'adversaire.
    if (pawn.pos === -1) {
      if (opt.values.length !== 1 || opt.values[0] !== 6) continue;
      if (pawn.capturedBy != null) {
        // Règle 6 : un 6 sur un seul dé récupère le pion capturé. Il revient dans sa
        // propre base (pas sur la piste) ; il faudra un autre 6 pour sortir.
        moves.push({
          id: africanMoveId('move', pawn.id, opt.mask, false, null, -1),
          color,
          pawnId: pawn.id,
          from: -1,
          to: -1,
          path: [BASE_PATH_POSITION, BASE_PATH_POSITION],
          captures: [],
          finished: false,
          entered: false,
          diceMask: opt.mask,
          kind: 'move',
          backward: false,
          laneTarget: null,
          capturedFrom: pawn.capturedBy,
          recovered: true,
        });
        continue;
      }
      const to = 0;
      const cell = globalCell(color, 0);
      if (cell !== null && hasBarrage(state, player, cell)) continue;
      moves.push({
        id: africanMoveId('move', pawn.id, opt.mask, false, null, to),
        color,
        pawnId: pawn.id,
        from: -1,
        to,
        path: [BASE_PATH_POSITION, 0],
        captures: getCapturesAt(state, player, to, color, null),
        finished: false,
        entered: true,
        diceMask: opt.mask,
        kind: 'move',
        backward: false,
        laneTarget: null,
      });
      continue;
    }

    // 2) Pion dans son propre couloir final : avance exacte, jamais de recul.
    if (pawn.pos >= HOME_LANE_START && pawn.pos < FINISH_POSITION) {
      const to = pawn.pos + steps;
      if (to > FINISH_POSITION) continue;
      const path: number[] = [];
      for (let p = pawn.pos; p <= to; p += 1) path.push(p);
      const captures = to < FINISH_POSITION ? getCapturesAt(state, player, to, color, color) : [];
      moves.push({
        id: africanMoveId('move', pawn.id, opt.mask, false, null, to),
        color,
        pawnId: pawn.id,
        from: pawn.pos,
        to,
        path,
        captures,
        finished: to === FINISH_POSITION,
        entered: false,
        diceMask: opt.mask,
        kind: 'move',
        backward: false,
        laneTarget: null,
      });
      continue;
    }

    // 3) Pion sur la piste commune (0..50), y compris après une capture rapide derrière
    //    sa case de départ : la case de capture est alors une case de fin de parcours.
    const trackPathBlocked = (from: number, to: number): boolean => {
      for (let p = from; p <= to; p += 1) {
        if (hasBarrage(state, player, globalCellAt(color, p))) return true;
      }
      return false;
    };

    // 3a) Avance sur la piste, puis couloir propre et arrivée.
    const forwardTo = progress + steps;
    if (forwardTo <= FINISH_POSITION) {
      const lastTrack = Math.min(50, forwardTo);
      const blockedTrack = lastTrack > progress ? trackPathBlocked(progress + 1, lastTrack) : false;
      if (!blockedTrack) {
        const to = forwardTo;
        const finished = to === FINISH_POSITION;
        const captures = finished ? [] : getCapturesAt(state, player, to, color, to > 50 ? color : null);
        const path: number[] = [];
        for (let p = progress; p <= forwardTo; p += 1) path.push(p);
        moves.push({
          id: africanMoveId('move', pawn.id, opt.mask, false, null, to),
          color,
          pawnId: pawn.id,
          from: progress,
          to,
          path,
          captures,
          finished,
          entered: false,
          diceMask: opt.mask,
          kind: 'move',
          backward: false,
          laneTarget: null,
        });
      }
    }

    // 3b) Entrée dans un couloir adverse, uniquement pour capturer (règle 9).
    for (const laneColor of COLORS) {
      if (laneColor === color) continue;
      const entry = entryProgress(color, laneColor);
      if (entry > 50 || progress > entry) continue;
      const dist = entry - progress;
      if (steps <= dist) continue;
      const k = steps - dist;
      if (k < 1 || k > 5) continue;
      const lanePos = 50 + k;
      if (trackPathBlocked(progress + 1, entry)) continue;
      const captures = getCapturesAt(state, player, lanePos, color, laneColor);
      if (captures.length === 0) continue; // on n'entre que pour capturer
      const path: number[] = [];
      for (let p = progress; p <= entry; p += 1) path.push(p);
      for (let j = 1; j <= k; j += 1) path.push(50 + j);
      moves.push({
        id: africanMoveId('move', pawn.id, opt.mask, false, laneColor, lanePos),
        color,
        pawnId: pawn.id,
        from: progress,
        to: lanePos,
        path,
        captures,
        finished: false,
        entered: false,
        diceMask: opt.mask,
        kind: 'move',
        backward: false,
        laneTarget: laneColor,
      });
    }

    // 3c) Capture par derrière : recul d'une valeur de dé (ou de la somme), uniquement
    //     pour capturer un pion adverse placé exactement derrière. Possible depuis
    //     n'importe quelle case de la piste. Si le recul franchit la case de départ,
    //     le pion reste sur la case de capture : comme la piste est circulaire, cette
    //     case est proche de la fin de son parcours, et le pion rentre donc dans son
    //     couloir final dès que ses dés le lui permettent. La capture est facultative.
    const backTo = progress - steps;
    let blockedBack = false;
    for (let p = backTo; p < progress; p += 1) {
      if (hasBarrage(state, player, globalCellAt(color, p))) {
        blockedBack = true;
        break;
      }
    }
    if (!blockedBack) {
      const captures = getCapturesAt(state, player, backTo, color, null);
      if (captures.length > 0) {
        // Case d'arrivée : derrière le départ, c'est une case de fin de parcours (0..50),
        // sauf la case juste avant le départ qui reste hors parcours (-1).
        const to = backTo >= 0 ? backTo : progressBehindStart(-backTo);
        const path: number[] = [];
        for (let p = progress; p >= backTo; p -= 1) path.push(p);
        moves.push({
          id: africanMoveId('move', pawn.id, opt.mask, true, null, to),
          color,
          pawnId: pawn.id,
          from: progress,
          to,
          path,
          captures,
          finished: false,
          entered: false,
          diceMask: opt.mask,
          kind: 'move',
          backward: true,
          laneTarget: null,
          ...(backTo < 0 ? { quickCapture: true } : {}),
        });
      }
    }
  }
  return moves;
}

function buildAfricanMoves(state: GameState, player: PlayerState, values: number[]): LegalMove[] {
  const options = africanDiceOptions(values);
  const moves: LegalMove[] = [];
  for (const pawn of player.pawns) {
    moves.push(...africanMovesForPawn(state, player, pawn, options));
  }
  // Libération d'un pion bloqué : seulement avec un double 6 intact (deux 6 encore disponibles).
  const pair = state.dicePair ?? null;
  if (pair && pair[0] === 6 && pair[1] === 6 && values.length === 2 && values[0] === 6 && values[1] === 6) {
    for (const pawn of player.pawns) {
      if (pawn.lane == null) continue;
      const lane = pawn.lane;
      const exit = entryProgress(player.color, lane);
      moves.push({
        id: africanMoveId('free', pawn.id, 3, false, null, exit),
        color: player.color,
        pawnId: pawn.id,
        from: pawn.pos,
        to: exit,
        path: [pawn.pos, exit],
        captures: [],
        finished: false,
        entered: false,
        diceMask: 3,
        kind: 'free',
        backward: false,
        laneTarget: null,
      });
    }
  }
  if (values.length < 2) return moves;

  // Les deux dés doivent toujours être joués. Un coup qui n'en joue qu'un (dé seul,
  // capture avec un seul dé…) n'est proposé que si le dé restant peut ensuite être
  // joué : par un autre pion, ou par le pion qui vient de sortir de base avec un 6.
  // Sinon, seul le total des deux dés est proposé. Si aucun coup n'utilise les deux
  // dés (ex. arrivée exacte avec un seul dé), les dés séparés restent proposés.
  const hasBothDice = moves.some((move) => move.diceMask === 3);
  const playableSingles = new Set<LegalMove>();
  for (const move of moves) {
    if (move.diceMask !== 3 && hasRemainingDieContinuation(state, move)) playableSingles.add(move);
  }
  if (!hasBothDice && playableSingles.size === 0) return moves;
  return moves.filter((move) => move.diceMask === 3 || playableSingles.has(move));
}

/** Vrai si, après ce coup à un seul dé, le dé restant peut encore être joué. */
function hasRemainingDieContinuation(state: GameState, move: LegalMove): boolean {
  const after = applyAfricanMove(state, move).state;
  return after.turn === state.turn && after.phase === 'move' && (after.diceValues?.length ?? 0) > 0;
}

/* -------------------------------------------------------------------------- */
/*  Sélection des coups                                                       */
/* -------------------------------------------------------------------------- */

/** Coups légaux pour un joueur et une valeur de dé (mode classique) ou les dés restants (africain). */
export function getLegalMovesFor(state: GameState, color: Color, dice: number): LegalMove[] {
  if (state.phase === 'finished') return [];
  const player = state.players.find((p) => p.color === color);
  if (!player) return [];
  if (isAfrican(state)) {
    const values = state.diceValues ?? (dice !== null && dice !== undefined ? [dice] : []);
    return buildAfricanMoves(state, player, values);
  }
  const moves: LegalMove[] = [];
  for (const pawn of player.pawns) {
    const move = buildClassicMove(state, player, pawn, dice);
    if (move) moves.push(move);
  }
  return moves;
}

/** Coups légaux du joueur courant, uniquement en phase de déplacement. */
export function getLegalMoves(state: GameState): LegalMove[] {
  if (state.phase !== 'move') return [];
  if (isAfrican(state)) {
    if (!state.diceValues || state.diceValues.length === 0) return [];
    return getLegalMovesFor(state, currentPlayer(state).color, state.dice ?? 0);
  }
  if (state.dice === null) return [];
  return getLegalMovesFor(state, currentPlayer(state).color, state.dice);
}

/** Somme des dés restant à jouer (mode africain) ou valeur du dé (classique). */
export function activeDiceTotal(state: GameState): number {
  if (isAfrican(state)) {
    return (state.diceValues ?? []).reduce((sum, value) => sum + value, 0);
  }
  return state.dice ?? 0;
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
  state.diceValues = null;
  state.dicePair = null;
  state.singleDiePawn = null;
  state.exitedPawn = null;
  pushEvent(state, { type: 'game_over', ranking: [...state.rankOrder] });
}

function passTurn(state: GameState, reason: 'normal' | 'no_move' | 'triple_six' | 'timeout'): void {
  const from = currentPlayer(state);
  state.dice = null;
  state.autoMoveAt = null;
  state.sixStreak = 0;
  state.diceValues = null;
  state.dicePair = null;
  state.singleDiePawn = null;
  state.exitedPawn = null;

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

/* -------------------------------------------------------------------------- */
/*  Lancer de dés                                                             */
/* -------------------------------------------------------------------------- */

function applyAfricanRoll(previous: GameState, dice: number, secondDice?: number): GameState {
  if (secondDice === undefined || !Number.isInteger(secondDice) || secondDice < 1 || secondDice > 6) {
    throw new GameError('BAD_DICE', 'Deux dés sont nécessaires en règles africaines.');
  }

  const state = cloneState(previous);
  state.singleDiePawn = null;
  state.exitedPawn = null;
  const player = currentPlayer(state);
  const pair: [number, number] = [dice, secondDice];
  const total = dice + secondDice;
  const doubleSix = dice === 6 && secondDice === 6;
  state.lastRoll = total;
  state.lastPair = pair;
  state.dicePair = pair;
  state.diceValues = [dice, secondDice];
  state.dice = total;
  state.sixStreak = 0;
  state.autoMoveAt = null;

  pushEvent(state, { type: 'roll', color: player.color, dice, dice2: secondDice });

  const moves = getLegalMovesFor(state, player.color, total);
  if (moves.length === 0) {
    pushEvent(state, { type: 'no_move', color: player.color, dice, dice2: secondDice });
    state.dice = null;
    state.diceValues = null;
    state.dicePair = null;
    if (doubleSix) {
      // Règle 5 : un double 6 permet de rejouer (sans règle des trois 6).
      state.phase = 'roll';
      pushEvent(state, { type: 'bonus', color: player.color, reason: 'double_six' });
      return state;
    }
    passTurn(state, 'no_move');
    return state;
  }

  state.phase = 'move';
  return state;
}

/**
 * Applique un lancer de dé (1..6). Le dé est tiré par l'appelant, côté serveur en ligne.
 * En règles africaines, `secondDice` est obligatoire : deux dés sont lancés.
 */
export function applyRoll(previous: GameState, dice: number, secondDice?: number): GameState {
  if (previous.phase === 'finished') throw new GameError('GAME_OVER', 'La partie est terminée.');
  if (previous.phase !== 'roll') throw new GameError('BAD_PHASE', 'Un déplacement est déjà en cours.');
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) {
    throw new GameError('BAD_DICE', 'Valeur de dé invalide.');
  }
  if (isAfrican(previous)) return applyAfricanRoll(previous, dice, secondDice);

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

/* -------------------------------------------------------------------------- */
/*  Déplacement                                                               */
/* -------------------------------------------------------------------------- */

function applyAfricanMove(previous: GameState, move: LegalMove): MoveResult {
  const state = cloneState(previous);
  const mover = currentPlayer(state);
  const color = mover.color;
  const pawnId = move.pawnId;
  const pawn = mover.pawns[pawnId];
  if (!pawn) throw new GameError('ILLEGAL_MOVE', 'Pion introuvable.');

  // Libération d'un pion bloqué dans un couloir adverse par un double 6.
  if (move.kind === 'free') {
    const oldLane = pawn.lane ?? null;
    pawn.lane = null;
    pawn.behind = null;
    pawn.pos = move.to;
    state.dice = null;
    state.diceValues = null;
    state.dicePair = null;
    state.singleDiePawn = null;
    state.exitedPawn = null;
    state.autoMoveAt = null;
    state.turnDeadline = state.turnDeadline ?? null;
    pushEvent(state, {
      type: 'move',
      color,
      pawnId,
      from: move.from,
      to: move.to,
      path: [...move.path],
      captures: [],
      finished: false,
      entered: false,
      diceMask: 3,
      backward: false,
      lane: oldLane,
      kind: 'free',
    });
    state.phase = 'roll';
    pushEvent(state, { type: 'bonus', color, reason: 'double_six' });
    return { state, move };
  }

  pawn.lane = move.laneTarget ?? null;
  // Pion récupéré (6) ou sorti : il n'est plus retenu dans la base adverse.
  if (move.from === -1) pawn.capturedBy = null;
  if (move.recovered) {
    // Récupération : le pion reste dans sa propre base (pos -1).
    pawn.pos = -1;
    pawn.behind = null;
  } else if (move.to < 0) {
    // Case juste avant le départ (hors parcours) : le pion y reste (behind = 1) et
    // reprend son parcours normal depuis la case de départ.
    pawn.pos = 0;
    pawn.behind = -move.to;
  } else {
    pawn.pos = move.to;
    pawn.behind = null;
  }
  if (move.finished) mover.pawnsFinished += 1;

  for (const capture of move.captures) {
    const victim = state.players.find((candidate) => candidate.color === capture.color);
    const victimPawn = victim?.pawns[capture.pawnId];
    if (victim && victimPawn && victimPawn.pos !== -1) {
      victimPawn.pos = -1;
      victimPawn.lane = null;
      victimPawn.behind = null;
      // Règle 6 : le pion capturé est retenu dans la base du captureur.
      victimPawn.capturedBy = color;
      victim.pawnsLost += 1;
      mover.captures += 1;
    }
  }

  // Dés consommés.
  const values = state.diceValues ?? [];
  let remaining: number[] = [];
  if (move.diceMask === 1) remaining = values.slice(1);
  else if (move.diceMask === 2) remaining = [values[0]!];
  else remaining = [];
  // Un pion qui vient de sortir de base avec un 6 peut jouer le dé restant (règle 1).
  // Un pion déplacé avec un seul dé sans sortie ne joue pas l'autre dé (règle 4).
  state.singleDiePawn = remaining.length > 0 && move.diceMask !== 3 && !move.entered ? pawnId : null;
  state.exitedPawn = remaining.length > 0 && move.entered ? pawnId : null;
  state.autoMoveAt = null;

  pushEvent(state, {
    type: 'move',
    color,
    pawnId,
    from: move.from,
    to: move.to,
    path: [...move.path],
    captures: move.captures,
    finished: move.finished,
    entered: move.entered,
    diceMask: move.diceMask,
    backward: move.backward,
    lane: move.laneTarget ?? null,
    kind: 'move',
    capturedFrom: move.capturedFrom ?? null,
    ...(move.recovered ? { recovered: true } : {}),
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

  // Le joueur (ou son équipe) a-t-il rentré tous ses pions ?
  if (isFinished(mover)) {
    const teamMates = mover.team !== undefined ? state.players.filter((player) => player.team === mover.team) : [mover];
    if (teamMates.length > 1) {
      const teamComplete = teamMates.every((player) => isFinished(player));
      if (teamComplete) {
        const others = state.players.filter((player) => player.team !== mover.team).map((player) => player.color);
        state.rankOrder = [...teamMates.map((player) => player.color), ...others];
        state.phase = 'finished';
        state.dice = null;
        state.diceValues = null;
        state.dicePair = null;
        state.autoMoveAt = null;
        state.turnDeadline = null;
        pushEvent(state, { type: 'game_over', ranking: [...state.rankOrder] });
        return { state, move };
      }
      if (!state.rankOrder.includes(mover.color)) state.rankOrder.push(mover.color);
      state.dice = null;
      state.diceValues = null;
      state.dicePair = null;
      passTurn(state, 'normal');
      return { state, move };
    }

    if (!state.rankOrder.includes(mover.color)) {
      state.rankOrder.push(mover.color);
      if (state.rankOrder.length >= state.players.length - 1) {
        fullRanking(state, state.turn);
        return { state, move };
      }
      state.dice = null;
      state.diceValues = null;
      state.dicePair = null;
      passTurn(state, 'normal');
      return { state, move };
    }
  }

  // Reste-t-il un dé à jouer ?
  if (remaining.length > 0) {
    state.diceValues = remaining;
    state.dice = remaining.reduce((sum, value) => sum + value, 0);
    const nextMoves = getLegalMovesFor(state, color, state.dice);
    if (nextMoves.length > 0) {
      state.phase = 'move';
      return { state, move };
    }
  }

  state.dice = null;
  state.diceValues = null;
  state.singleDiePawn = null;
  state.exitedPawn = null;
  const doubleSix = state.dicePair != null && state.dicePair[0] === 6 && state.dicePair[1] === 6;
  state.dicePair = null;
  if (doubleSix) {
    // Règle 5 : un double 6 donne un nouveau lancer au même joueur.
    state.phase = 'roll';
    pushEvent(state, { type: 'bonus', color, reason: 'double_six' });
    return { state, move };
  }
  passTurn(state, 'normal');
  return { state, move };
}

/**
 * Applique le déplacement d'un pion du joueur courant.
 * `moveId` (optionnel) choisit précisément le coup quand plusieurs dés/directions sont possibles.
 */
export function applyMove(previous: GameState, color: Color, pawnId: number, moveId?: string): MoveResult {
  if (previous.phase === 'finished') throw new GameError('GAME_OVER', 'La partie est terminée.');
  if (previous.phase !== 'move') throw new GameError('BAD_PHASE', 'Il faut lancer le dé avant de déplacer.');
  const player = currentPlayer(previous);
  if (player.color !== color) throw new GameError('NOT_YOUR_TURN', "Ce n'est pas le tour de ce joueur.");
  if (!isAfrican(previous) && previous.dice === null) throw new GameError('BAD_PHASE', 'Aucun lancer actif.');

  const legal = isAfrican(previous)
    ? getLegalMovesFor(previous, color, previous.dice ?? 0)
    : getLegalMovesFor(previous, color, previous.dice!);
  const move = moveId ? legal.find((candidate) => candidate.id === moveId) : legal.find((candidate) => candidate.pawnId === pawnId);
  if (!move) throw new GameError('ILLEGAL_MOVE', 'Ce déplacement est impossible.');

  if (isAfrican(previous)) return applyAfricanMove(previous, move);

  const dice = previous.dice!;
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
      victimPawn.behind = null;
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

export { HOME_LANE_START, FINISH_POSITION, CLASSIC_RULES };
