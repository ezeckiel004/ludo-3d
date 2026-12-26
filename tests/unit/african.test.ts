import { describe, expect, it } from 'vitest';
import {
  applyMove,
  applyRoll,
  createInitialState,
  currentPlayer,
  entryProgress,
  getCapturesAt,
  getLegalMoves,
  getLegalMovesFor,
  globalCell,
  isAfrican,
  rulesOf,
  seatSlotOf,
} from '@/game/engine';
import { chooseBotMove, seededRng } from '@/game/bots';
import { COLORS, FINISH_POSITION, type Color } from '@/game/constants';
import { GameError, type GameRules, type GameState } from '@/game/types';

function AFR(over: Partial<GameRules> = {}): GameRules {
  return { mode: 'african', blockade: false, ...over };
}

function game(colors: Color[] = [0, 1], rules: GameRules = AFR()): GameState {
  return createInitialState(
    colors.map((color, index) => ({ color, name: `J${index + 1}` })),
    rules,
  );
}

/** Règles africaines à 2 joueurs : équipe A = rouge (0) + jaune (2), équipe B = vert (1) + bleu (3). */
function teamGame(rules: GameRules = AFR()): GameState {
  return createInitialState(
    [
      { color: 0, name: 'Équipe A', team: 0 },
      { color: 1, name: 'Équipe B', team: 1 },
      { color: 2, name: 'Équipe A', team: 0 },
      { color: 3, name: 'Équipe B', team: 1 },
    ],
    rules,
  );
}

function place(state: GameState, color: Color, positions: number[], lanes?: Array<Color | null>): GameState {
  const next = structuredClone(state);
  const player = next.players.find((p) => p.color === color)!;
  positions.forEach((pos, i) => {
    const pawn = player.pawns[i]!;
    pawn.pos = pos;
    pawn.lane = lanes?.[i] ?? null;
    pawn.capturedBy = null;
  });
  player.pawnsFinished = player.pawns.filter((p) => p.pos === FINISH_POSITION && p.lane == null).length;
  return next;
}

/** Force le tour d'une couleur (index dans players), en phase de lancer. */
function withTurn(state: GameState, color: Color): GameState {
  const next = structuredClone(state);
  const index = next.players.findIndex((p) => p.color === color);
  next.turn = index;
  next.phase = 'roll';
  next.dice = null;
  next.diceValues = null;
  next.dicePair = null;
  return next;
}

function roll(state: GameState, a: number, b: number): GameState {
  return applyRoll(state, a, b);
}

function findMove(state: GameState, pawnId: number, predicate: (move: ReturnType<typeof getLegalMoves>[number]) => boolean) {
  return getLegalMoves(state).find((move) => move.pawnId === pawnId && predicate(move));
}

/* -------------------------------------------------------------------------- */

describe('règle 1 — joueurs, couleurs et pions', () => {
  it('à 2 joueurs, chaque joueur contrôle 2 couleurs opposées en diagonale (8 pions)', () => {
    const state = teamGame();
    expect(state.players).toHaveLength(4);
    const teamA = state.players.filter((p) => p.team === 0);
    const teamB = state.players.filter((p) => p.team === 1);
    expect(teamA.map((p) => p.color)).toEqual([0, 2]); // rouge + jaune
    expect(teamB.map((p) => p.color)).toEqual([1, 3]); // vert + bleu
    for (const player of state.players) {
      expect(player.pawns).toHaveLength(4);
      expect(player.pawns.every((pawn) => pawn.pos === -1)).toBe(true);
    }
    // Les couleurs d'une même équipe sont bien opposées en diagonale (2 cases d'écart).
    expect((2 - 0) % 4).toBe(2);
    expect((3 - 1) % 4).toBe(2);
  });

  it('de 3 à 4 joueurs, chacun joue une couleur avec 4 pions, et les bornes restent 2 à 4', () => {
    expect(game([0, 1, 2]).players).toHaveLength(3);
    expect(game([0, 1, 2, 3]).players).toHaveLength(4);
    expect(() => createInitialState([{ color: 0 }], AFR())).toThrow(GameError);
    expect(() =>
      createInitialState([{ color: 0 }, { color: 1 }, { color: 2 }, { color: 3 }, { color: 0 }], AFR()),
    ).toThrow(GameError);
  });

  it('associe chaque couleur moteur à la place du salon en mode équipe', () => {
    const state = teamGame();
    state.seats = [
      { slot: 0, color: 0 },
      { slot: 0, color: 2 },
      { slot: 1, color: 1 },
      { slot: 1, color: 3 },
    ];
    expect(seatSlotOf(state, 0)).toBe(0);
    expect(seatSlotOf(state, 2)).toBe(0);
    expect(seatSlotOf(state, 1)).toBe(1);
    expect(seatSlotOf(state, 3)).toBe(1);
  });
});

describe('règle 2 — deux dés tirés', () => {
  it('exige deux dés et mémorise la paire', () => {
    const state = game();
    expect(() => applyRoll(state, 4)).toThrow(GameError);
    const noMove = applyRoll(state, 4, 2);
    expect(noMove.lastPair).toEqual([4, 2]);
    // Avec un pion jouable, la paire reste active pendant le choix du coup.
    const rolled = roll(place(state, 0, [10, -1, -1, -1]), 4, 2);
    expect(rolled.diceValues).toEqual([4, 2]);
    expect(rolled.dicePair).toEqual([4, 2]);
    expect(rolled.lastPair).toEqual([4, 2]);
    expect(rolled.dice).toBe(6);
    const last = rolled.events.at(-1)!;
    expect(last.type).toBe('roll');
    if (last.type === 'roll') {
      expect(last.dice).toBe(4);
      expect(last.dice2).toBe(2);
    }
  });

  it('refuse un second dé hors bornes ou non entier', () => {
    const state = game();
    expect(() => applyRoll(state, 3, 0)).toThrow(GameError);
    expect(() => applyRoll(state, 3, 7)).toThrow(GameError);
    expect(() => applyRoll(state, 3, 2.5)).toThrow(GameError);
  });
});

describe('règle 3 — un 6 sur un dé pour sortir', () => {
  it('aucune sortie sans 6, même avec la somme des deux dés', () => {
    const state = game();
    let rolled = roll(state, 5, 1); // somme 6 mais aucun dé à 6
    expect(rolled.phase).toBe('roll');
    expect(rolled.turn).toBe(1);
    expect(rolled.events.some((e) => e.type === 'no_move')).toBe(true);

    rolled = roll(state, 6, 2);
    expect(rolled.phase).toBe('move');
    const exits = getLegalMoves(rolled);
    expect(exits).toHaveLength(4);
    expect(exits.every((m) => m.entered && m.to === 0 && m.diceMask === 1)).toBe(true);

    // Le 6 peut être le second dé.
    const reversed = roll(state, 2, 6);
    expect(getLegalMoves(reversed).every((m) => m.entered && m.diceMask === 2)).toBe(true);
  });

  it('un pion ne sort pas avec la somme 6+6 (la sortie consomme un seul 6)', () => {
    const rolled = roll(game(), 6, 6);
    const exits = getLegalMoves(rolled);
    expect(exits.every((m) => m.entered && m.diceMask === 1)).toBe(true);
    expect(exits.some((m) => m.entered && m.diceMask === 3)).toBe(false);
  });

  it('le dé restant se joue après la sortie : le pion sorti ou un autre pion', () => {
    let state = place(game(), 0, [-1, 10, -1, -1]);
    state = roll(state, 6, 2);
    const exit = getLegalMoves(state).find((m) => m.pawnId === 0 && m.entered)!;
    state = applyMove(state, 0, 0, exit.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(0);
    expect(state.phase).toBe('move');
    expect(state.diceValues).toEqual([2]);
    const remaining = getLegalMoves(state);
    // Le pion sorti peut avancer avec le dé restant, et l'autre pion aussi.
    expect(remaining.map((m) => `${m.pawnId}:${m.to}`).sort()).toEqual(['0:2', '1:12']);
    const other = remaining.find((m) => m.pawnId === 1)!;
    state = applyMove(state, 0, 1, other.id).state;
    expect(state.players[0]!.pawns[1]!.pos).toBe(12);
    expect(state.turn).toBe(1);
  });
});

describe('règle 1 — sortie puis déplacement du dé restant', () => {
  it('tous les pions à la base avec 6 + 4 : un pion sort, puis avance de 4 tout seul', () => {
    let state = roll(game(), 6, 4);
    const exits = getLegalMoves(state);
    expect(exits).toHaveLength(4);
    expect(exits.every((m) => m.entered && m.to === 0)).toBe(true);
    state = applyMove(state, 0, 0, exits[0]!.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(0);
    expect(state.phase).toBe('move');
    expect(state.diceValues).toEqual([4]);
    const remaining = getLegalMoves(state);
    // Seul le pion sorti peut jouer le 4 : un seul coup, joué automatiquement.
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.pawnId).toBe(0);
    expect(remaining[0]!.to).toBe(4);
    expect(remaining[0]!.diceMask).toBe(1);
    state = applyMove(state, 0, 0, remaining[0]!.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(4);
    expect(state.turn).toBe(1);
    expect(state.phase).toBe('roll');
  });

  it('l’ordre des dés ne compte pas : 4 + 6 = sortie puis 4 cases', () => {
    let state = roll(game(), 4, 6);
    const exits = getLegalMoves(state);
    expect(exits).toHaveLength(4);
    expect(exits.every((m) => m.entered && m.to === 0 && m.diceMask === 2)).toBe(true);
    state = applyMove(state, 0, 0, exits[0]!.id).state;
    expect(state.diceValues).toEqual([4]);
    const remaining = getLegalMoves(state);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.to).toBe(4);
    state = applyMove(state, 0, 0, remaining[0]!.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(4);
    expect(state.turn).toBe(1);
  });

  it('si un autre pion est en jeu, on choisit le pion qui joue le dé restant', () => {
    let state = place(game(), 0, [-1, 10, -1, -1]);
    state = roll(state, 6, 4);
    const exit = getLegalMoves(state).find((m) => m.pawnId === 0 && m.entered)!;
    state = applyMove(state, 0, 0, exit.id).state;
    expect(state.diceValues).toEqual([4]);
    const remaining = getLegalMoves(state);
    expect(remaining.map((m) => `${m.pawnId}:${m.to}`).sort()).toEqual(['0:4', '1:14']);
    // Utiliser le 4 sur l'autre pion laisse le pion sorti sur sa case de départ.
    const other = remaining.find((m) => m.pawnId === 1)!;
    state = applyMove(state, 0, 1, other.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(0);
    expect(state.players[0]!.pawns[1]!.pos).toBe(14);
    expect(state.turn).toBe(1);
  });

  it('double 6 : sortir deux pions', () => {
    let state = place(game(), 0, [-1, -1, 56, 56]);
    state = roll(state, 6, 6);
    const exits = getLegalMoves(state);
    expect(exits.filter((m) => m.entered)).toHaveLength(2);
    state = applyMove(state, 0, 0, exits.find((m) => m.pawnId === 0 && m.entered)!.id).state;
    expect(state.phase).toBe('move');
    expect(state.diceValues).toEqual([6]);
    const second = getLegalMoves(state).find((m) => m.pawnId === 1 && m.entered)!;
    expect(second).toBeTruthy();
    state = applyMove(state, 0, 1, second.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(0);
    expect(state.players[0]!.pawns[1]!.pos).toBe(0);
    expect(state.phase).toBe('roll');
    expect(state.turn).toBe(0);
    expect(state.events.some((e) => e.type === 'bonus' && e.reason === 'double_six')).toBe(true);
  });

  it('double 6 : sortir un pion et l’avancer de 6', () => {
    let state = place(game(), 0, [-1, 10, 56, 56]);
    state = roll(state, 6, 6);
    const exit = getLegalMoves(state).find((m) => m.pawnId === 0 && m.entered)!;
    state = applyMove(state, 0, 0, exit.id).state;
    expect(state.diceValues).toEqual([6]);
    const forward = getLegalMoves(state).find((m) => m.pawnId === 0 && !m.entered && m.to === 6)!;
    expect(forward).toBeTruthy();
    state = applyMove(state, 0, 0, forward.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(6);
    expect(state.phase).toBe('roll');
    expect(state.turn).toBe(0);
  });
});

describe('capture rapide par derrière depuis la sortie', () => {
  // Vert : progression 35 = case 48, soit 4 cases derrière le départ rouge (case 0).
  function quickSetup(first: number, second: number) {
    let state = place(game([0, 1]), 0, [-1, -1, 56, 56]);
    state = place(state, 1, [35, -1, -1, -1]);
    state = roll(state, first, second);
    const exit = getLegalMoves(state).find((m) => m.pawnId === 0 && m.entered)!;
    return applyMove(state, 0, 0, exit.id).state;
  }

  it('après 6 + 4, propose d’avancer de 4 ou de reculer de 4 pour capturer (sans quitter la case)', () => {
    const state = quickSetup(6, 4);
    expect(state.diceValues).toEqual([4]);
    const moves = getLegalMoves(state);
    expect(moves).toHaveLength(2);
    const advance = moves.find((m) => !m.backward)!;
    expect(advance.to).toBe(4);
    expect(advance.finished).toBe(false);
    const quick = moves.find((m) => m.quickCapture)!;
    expect(quick).toBeTruthy();
    expect(quick.backward).toBe(true);
    expect(quick.from).toBe(0);
    expect(quick.to).toBe(48); // case 48 = fin du parcours rouge (4 cases avant le couloir)
    expect(quick.finished).toBe(false);
    expect(quick.captures).toEqual([{ color: 1, pawnId: 0 }]);
    expect(quick.path).toEqual([0, -1, -2, -3, -4]);
  });

  it('la capture rapide laisse le pion sur la case de capture et renvoie l’adversaire à sa base', () => {
    let state = quickSetup(6, 4);
    const quick = getLegalMoves(state).find((m) => m.quickCapture)!;
    state = applyMove(state, 0, 0, quick.id).state;
    const capturer = state.players[0]!.pawns[0]!;
    expect(capturer.pos).toBe(48);
    expect(capturer.behind).toBeNull();
    // Deux pions rouges étaient déjà à l'arrivée : le troisième n'y va pas.
    expect(state.players[0]!.pawnsFinished).toBe(2);
    expect(state.players[0]!.captures).toBe(1);
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(state.players[1]!.pawnsLost).toBe(1);
    expect(state.events.some((e) => e.type === 'capture')).toBe(true);
    expect(state.events.some((e) => e.type === 'finish')).toBe(false);
    expect(state.turn).toBe(1);
    expect(state.phase).toBe('roll');
  });

  it('depuis la case de capture, le pion rentre dans son couloir final au lieu de refaire un tour', () => {
    let state = quickSetup(6, 4);
    state = applyMove(state, 0, 0, getLegalMoves(state).find((m) => m.quickCapture)!.id).state;
    state = withTurn(state, 0);
    state = roll(state, 3, 2); // seul pion jouable : la somme 5 s'applique
    const moves = getLegalMoves(state);
    expect(moves).toHaveLength(1);
    // 48 + 5 = 53 : la case 48 est la fin du parcours, le pion entre dans le couloir (51..55).
    expect(moves[0]!.to).toBe(53);
    expect(moves[0]!.path).toEqual([48, 49, 50, 51, 52, 53]);
    state = applyMove(state, 0, 0, moves[0]!.id).state;
    const pawn = state.players[0]!.pawns[0]!;
    expect(pawn.pos).toBe(53);
    expect(pawn.behind).toBeNull();
    expect(state.players[0]!.pawnsFinished).toBe(2);
  });

  it('le pion peut aussi s’arrêter sur la case juste avant son couloir final', () => {
    let state = quickSetup(6, 4);
    state = applyMove(state, 0, 0, getLegalMoves(state).find((m) => m.quickCapture)!.id).state;
    state = withTurn(state, 0);
    state = roll(state, 1, 1); // somme 2 : 48 + 2 = 50
    const moves = getLegalMoves(state);
    expect(moves).toHaveLength(1);
    expect(moves[0]!.to).toBe(50);
    state = applyMove(state, 0, 0, moves[0]!.id).state;
    const pawn = state.players[0]!.pawns[0]!;
    expect(pawn.pos).toBe(50);
    expect(pawn.behind).toBeNull();
  });

  it('la capture est facultative : on peut avancer à la place', () => {
    let state = quickSetup(6, 4);
    const advance = getLegalMoves(state).find((m) => !m.backward)!;
    state = applyMove(state, 0, 0, advance.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(4);
    expect(state.players[0]!.pawnsFinished).toBe(2);
    expect(state.players[0]!.captures).toBe(0);
    expect(state.players[1]!.pawns[0]!.pos).toBe(35);
    expect(state.turn).toBe(1);
  });

  it('l’ordre 4 + 6 donne la même capture rapide', () => {
    const state = quickSetup(4, 6);
    expect(state.diceValues).toEqual([4]);
    const quick = getLegalMoves(state).find((m) => m.quickCapture)!;
    expect(quick).toBeTruthy();
    expect(quick.to).toBe(48);
    expect(quick.finished).toBe(false);
    expect(quick.captures).toEqual([{ color: 1, pawnId: 0 }]);
  });

  it('vaut pour les autres valeurs de 1 à 6 (exemple avec 3 : vert en case 49)', () => {
    let state = place(game([0, 1]), 0, [-1, -1, 56, 56]);
    state = place(state, 1, [36, -1, -1, -1]); // (13 + 36) % 52 = 49 = 3 cases derrière le départ rouge
    state = roll(state, 6, 3);
    state = applyMove(state, 0, 0, getLegalMoves(state).find((m) => m.pawnId === 0 && m.entered)!.id).state;
    expect(state.diceValues).toEqual([3]);
    const quick = getLegalMoves(state).find((m) => m.quickCapture)!;
    expect(quick).toBeTruthy();
    expect(quick.to).toBe(49);
    expect(quick.path).toEqual([0, -1, -2, -3]);
    state = applyMove(state, 0, 0, quick.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(49);
    expect(state.players[0]!.pawns[0]!.behind).toBeNull();
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
  });

  it('un pion déjà posé sur sa case de départ peut aussi faire la capture rapide', () => {
    // Rouge : pion 0 sur la case de départ (pos 0), un autre pion en jeu (pos 10).
    // Vert : pion 0 en case 48, soit 4 cases derrière le départ rouge.
    let state = place(game([0, 1]), 0, [0, 10, 56, 56]);
    state = place(state, 1, [35, -1, -1, -1]);
    state = roll(state, 6, 4);
    const quick = findMove(state, 0, (m) => m.quickCapture === true && m.diceMask === 2)!;
    expect(quick).toBeTruthy();
    expect(quick.from).toBe(0);
    expect(quick.to).toBe(48);
    expect(quick.captures).toEqual([{ color: 1, pawnId: 0 }]);
    // Avancer reste possible : la capture est facultative.
    expect(findMove(state, 0, (m) => !m.backward && m.to === 4)).toBeTruthy();
    state = applyMove(state, 0, 0, quick.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(48);
    expect(state.players[0]!.pawns[0]!.behind).toBeNull();
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    // Le 6 restant se joue avec l'autre pion (10 -> 16), jamais avec celui qui a capturé.
    expect(state.diceValues).toEqual([6]);
    expect(getLegalMoves(state).some((m) => m.pawnId === 0)).toBe(false);
    state = applyMove(
      state,
      0,
      1,
      findMove(state, 1, (m) => m.diceMask === 1 && m.to === 16)!.id,
    ).state;
    expect(state.players[0]!.pawns[1]!.pos).toBe(16);
    expect(state.turn).toBe(1);
  });

  it('un pion placé derrière son départ peut être capturé sur cette case', () => {
    let state = game();
    state = place(state, 0, [0, 56, 56, 56]);
    state = place(state, 1, [36, 20, -1, -1]);
    state.players[0]!.pawns[0]!.behind = 2; // rouge en case 50 (2 cases derrière son départ)
    state = withTurn(state, 1);
    state = roll(state, 1, 5);
    const capture = findMove(state, 0, (m) => m.to === 37)!;
    expect(capture.captures).toEqual([{ color: 0, pawnId: 0 }]);
    state = applyMove(state, 1, 0, capture.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(-1);
    expect(state.players[0]!.pawns[0]!.behind).toBeNull();
  });

  it('la capture par derrière accepte aussi la somme des deux dés', () => {
    // Vert en case 47, soit 5 cases derrière le départ rouge ; dés 2 + 3 (somme 5).
    let state = place(game([0, 1]), 0, [0, -1, 56, 56]);
    state = place(state, 1, [34, -1, -1, -1]); // (13 + 34) % 52 = 47
    state = roll(state, 2, 3);
    const quick = getLegalMoves(state).find((m) => m.quickCapture)!;
    expect(quick).toBeTruthy();
    expect(quick.diceMask).toBe(3);
    expect(quick.to).toBe(47);
    expect(quick.captures).toEqual([{ color: 1, pawnId: 0 }]);
  });

  it('aucune capture rapide si aucun adversaire n’est exactement derrière le départ', () => {
    let state = place(game([0, 1]), 0, [-1, -1, 56, 56]);
    state = place(state, 1, [35, -1, -1, -1]); // case 48 : 4 cases derrière, pas 2
    state = roll(state, 6, 2);
    state = applyMove(state, 0, 0, getLegalMoves(state).find((m) => m.pawnId === 0 && m.entered)!.id).state;
    const moves = getLegalMoves(state);
    expect(moves.some((m) => m.quickCapture || m.backward)).toBe(false);
    expect(moves).toHaveLength(1);
    expect(moves[0]!.to).toBe(2);
  });
});

describe('règle 4 — deux valeurs sur deux pions ou additionnées sur un seul', () => {
  it('propose les dés séparés et la somme sur chaque pion', () => {
    let state = place(game(), 0, [10, 20, 56, 56], undefined);
    state = place(state, 1, [5, 5, 5, 5]);
    state = roll(state, 3, 4);
    const moves = getLegalMoves(state);
    const pawn0 = moves.filter((m) => m.pawnId === 0).map((m) => m.to).sort((a, b) => a - b);
    expect(pawn0).toEqual([13, 14, 17]); // +3, +4, +7
    const pawn1 = moves.filter((m) => m.pawnId === 1).map((m) => m.to).sort((a, b) => a - b);
    expect(pawn1).toEqual([23, 24, 27]);
  });

  it('répartit les deux dés sur deux pions différents', () => {
    let state = game();
    state = place(state, 0, [10, 20, 56, 56]);
    state = place(state, 1, [-1, -1, -1, -1]);
    state = roll(state, 3, 4);
    const first = findMove(state, 0, (m) => !m.backward && m.diceMask === 1 && m.to === 13)!;
    state = applyMove(state, 0, 0, first.id).state;
    expect(state.phase).toBe('move');
    expect(state.turn).toBe(0);
    const second = findMove(state, 1, (m) => !m.backward && m.to === 24)!;
    state = applyMove(state, 0, 1, second.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(13);
    expect(state.players[0]!.pawns[1]!.pos).toBe(24);
    expect(state.turn).toBe(1);
    expect(state.phase).toBe('roll');
  });

  it('additionne les deux dés sur un seul pion et termine le tour', () => {
    let state = game();
    state = place(state, 0, [10, 20, 56, 56]);
    state = roll(state, 3, 4);
    const sum = findMove(state, 0, (m) => !m.backward && m.diceMask === 3 && m.to === 17)!;
    state = applyMove(state, 0, 0, sum.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(17);
    expect(state.players[0]!.pawns[1]!.pos).toBe(20);
    expect(state.turn).toBe(1);
  });

  it('un seul pion jouable : 4 + 2 ne propose que la somme 6, jamais un dé seul', () => {
    let state = game();
    state = place(state, 0, [10, -1, -1, -1]);
    state = roll(state, 4, 2);
    const moves = getLegalMoves(state);
    expect(moves).toHaveLength(1);
    expect(moves[0]!.diceMask).toBe(3);
    expect(moves[0]!.to).toBe(16);
  });

  it('un même pion ne joue pas les deux dés séparés : il joue la somme', () => {
    let state = game();
    state = place(state, 0, [10, 20, -1, -1]);
    state = roll(state, 4, 3);
    const pawn0 = getLegalMoves(state).filter((m) => m.pawnId === 0).map((m) => m.to).sort((a, b) => a - b);
    expect(pawn0).toEqual([13, 14, 17]); // un dé seul (4 ou 3) ou la somme 7
    const first = findMove(state, 0, (m) => m.diceMask === 1 && m.to === 14)!;
    state = applyMove(state, 0, 0, first.id).state;
    // Le 3 restant se joue avec l'autre pion (20 -> 23).
    expect(state.diceValues).toEqual([3]);
    expect(getLegalMoves(state).some((m) => m.pawnId === 0)).toBe(false);
    state = applyMove(state, 0, 1, findMove(state, 1, (m) => m.to === 23)!.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(14);
    expect(state.players[0]!.pawns[1]!.pos).toBe(23);
    expect(state.turn).toBe(1);
  });

  it('un pion qui capture avec un dé ne peut pas avancer avec l’autre : un autre pion joue le dé restant', () => {
    let state = game();
    state = place(state, 0, [10, 20, -1, -1]);
    state = place(state, 1, [1, -1, -1, -1]); // case 14
    state = roll(state, 4, 3);
    const capture = findMove(state, 0, (m) => m.diceMask === 1 && m.to === 14 && m.captures.length === 1)!;
    expect(capture).toBeTruthy();
    state = applyMove(state, 0, 0, capture.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(14);
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(state.phase).toBe('move');
    expect(state.diceValues).toEqual([3]);
    const remaining = getLegalMoves(state);
    // Le pion qui a capturé ne joue pas le 3 restant : seul l’autre pion peut le faire.
    expect(remaining.some((m) => m.pawnId === 0)).toBe(false);
    expect(remaining.every((m) => m.pawnId === 1)).toBe(true);
    const next = remaining.find((m) => m.to === 23)!;
    expect(next).toBeTruthy();
    state = applyMove(state, 0, 1, next.id).state;
    expect(state.players[0]!.pawns[1]!.pos).toBe(23);
    expect(state.turn).toBe(1);
  });

  it('sans autre pion, une capture avec un seul dé n’est pas proposée : on joue la somme', () => {
    let state = game();
    state = place(state, 0, [10, -1, -1, -1]);
    state = place(state, 1, [1, -1, -1, -1]); // case 14
    state = roll(state, 4, 2);
    const moves = getLegalMoves(state);
    // Le 4 seul capturerait en 14, mais le 2 restant ne pourrait pas être joué.
    expect(moves.some((m) => m.diceMask !== 3)).toBe(false);
    expect(moves).toHaveLength(1);
    expect(moves[0]!.diceMask).toBe(3);
    expect(moves[0]!.to).toBe(16);

    // Avec un autre pion : capture avec 4, puis le 2 pour l'autre pion.
    let two = game();
    two = place(two, 0, [10, 20, -1, -1]);
    two = place(two, 1, [1, -1, -1, -1]);
    two = roll(two, 4, 2);
    const capture = findMove(two, 0, (m) => m.diceMask === 1 && m.to === 14 && m.captures.length === 1)!;
    expect(capture).toBeTruthy();
    let after = applyMove(two, 0, 0, capture.id).state;
    expect(after.players[0]!.pawns[0]!.pos).toBe(14);
    expect(after.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(after.diceValues).toEqual([2]);
    // Le même pion ne rejoue pas : seul l'autre pion peut jouer le 2.
    expect(getLegalMoves(after).every((m) => m.pawnId === 1)).toBe(true);
    after = applyMove(after, 0, 1, findMove(after, 1, (m) => m.to === 22)!.id).state;
    expect(after.players[0]!.pawns[1]!.pos).toBe(22);
    expect(after.turn).toBe(1);
    expect(after.phase).toBe('roll');
  });

  it('avec un double non-6, un seul dé par pion (pas de doublon de coup)', () => {
    let state = game();
    state = place(state, 0, [10, 20, 56, 56]);
    state = roll(state, 4, 4);
    const pawn0 = getLegalMoves(state).filter((m) => m.pawnId === 0);
    expect(pawn0.filter((m) => m.to === 14)).toHaveLength(1);
    expect(pawn0.filter((m) => m.to === 18)).toHaveLength(1);
    expect(pawn0.some((m) => m.diceMask === 2)).toBe(false);
  });
});

describe('règle 5 — double 6 pour rejouer, sans règle des trois 6', () => {
  it('un double 6 donne un nouveau lancer au même joueur', () => {
    let state = game();
    state = place(state, 0, [10, 20, 56, 56]);
    state = roll(state, 6, 6);
    const sum = findMove(state, 0, (m) => !m.backward && m.diceMask === 3 && m.to === 22)!;
    state = applyMove(state, 0, 0, sum.id).state;
    expect(state.phase).toBe('roll');
    expect(state.turn).toBe(0);
    expect(state.dice).toBeNull();
    expect(state.events.some((e) => e.type === 'bonus' && e.reason === 'double_six')).toBe(true);
  });

  it('la règle des trois 6 ne s’applique pas : trois doubles 6 de suite restent au même joueur', () => {
    let state = game();
    state = place(state, 0, [10, 20, 56, 56]);
    state = place(state, 1, [5, 5, 5, 5]);

    // Double 6 n°1 : somme 12 (10 -> 22).
    state = roll(state, 6, 6);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.diceMask === 3 && m.to === 22)!.id).state;
    expect(state.turn).toBe(0);
    expect(state.phase).toBe('roll');

    // Double 6 n°2 : 22 -> 34 avec la somme 12 (un même pion ne joue pas les deux 6 séparés).
    state = roll(state, 6, 6);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.diceMask === 3 && m.to === 34)!.id).state;
    expect(state.turn).toBe(0);
    expect(state.phase).toBe('roll');

    // Double 6 n°3 : 34 -> 46. Aucun événement triple_six, aucun tour perdu.
    state = roll(state, 6, 6);
    expect(state.phase).toBe('move');
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.diceMask === 3 && m.to === 46)!.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(46);
    expect(state.turn).toBe(0);
    expect(state.phase).toBe('roll');
    expect(state.events.some((e) => e.type === 'triple_six')).toBe(false);
  });

  it('un 6 simple ne donne pas de relance : seul le double 6 rejoue', () => {
    let state = game();
    state = place(state, 0, [10, 20, 56, 56]);
    state = place(state, 1, [5, 5, 5, 5]);
    state = roll(state, 6, 2);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.diceMask === 1 && m.to === 16)!.id).state;
    expect(state.phase).toBe('move');
    state = applyMove(state, 0, 1, findMove(state, 1, (m) => m.to === 22)!.id).state;
    expect(state.players[0]!.pawns[1]!.pos).toBe(22);
    expect(state.turn).toBe(1);
    expect(state.phase).toBe('roll');
  });
});

describe('règle 6 — un pion capturé est retenu dans la base du captureur', () => {
  it('capture sur la piste : la victime est retenue dans la base du captureur et le tour passe', () => {
    let state = game();
    state = place(state, 0, [10, 56, 56, 56]);
    state = place(state, 1, [5, -1, -1, -1]); // vert progression 5 = case 18
    state = roll(state, 5, 3); // somme 8 : 10 -> 18
    const captureMove = findMove(state, 0, (m) => !m.backward && m.to === 18)!;
    expect(captureMove.captures).toEqual([{ color: 1, pawnId: 0 }]);
    state = applyMove(state, 0, 0, captureMove.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(18);
    const victim = state.players[1]!.pawns[0]!;
    expect(victim.pos).toBe(-1);
    expect(victim.capturedBy).toBe(0); // retenu chez le rouge, pas dans sa propre base
    expect(victim.lane).toBeNull();
    expect(victim.behind).toBeNull();
    expect(state.players[0]!.captures).toBe(1);
    expect(state.players[1]!.pawnsLost).toBe(1);
    expect(state.events.some((e) => e.type === 'capture')).toBe(true);
    expect(state.turn).toBe(1); // pas de bonus de capture en règles africaines
  });

  /** Rouge capture le pion vert : le pion vert est retenu dans la base rouge, au tour du vert. */
  function capturedGreen(): GameState {
    let state = game();
    state = place(state, 0, [10, 56, 56, 56]);
    state = place(state, 1, [5, 20, -1, -1]);
    state = roll(state, 5, 3);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => !m.backward && m.to === 18)!.id).state;
    return withTurn(state, 1);
  }

  it('sans 6, le pion retenu ne peut pas être récupéré ; avec un 6 il revient dans sa base, pas sur la piste', () => {
    let state = capturedGreen();

    // Lancer sans 6 : le pion retenu ne bouge pas.
    const noSix = roll(state, 3, 2);
    expect(getLegalMoves(noSix).some((m) => m.pawnId === 0)).toBe(false);
    expect(noSix.players[1]!.pawns[0]!.pos).toBe(-1);

    // Lancer avec un 6 : le pion revient dans sa propre base (pos -1), pas sur la case de départ.
    let withSix = roll(state, 6, 2);
    const release = getLegalMoves(withSix).find((m) => m.pawnId === 0);
    expect(release).toBeTruthy();
    expect(release!.recovered).toBe(true);
    expect(release!.entered).toBe(false);
    expect(release!.capturedFrom).toBe(0);
    expect(release!.to).toBe(-1);
    expect(release!.captures).toEqual([]);
    withSix = applyMove(withSix, 1, 0, release!.id).state;
    const freed = withSix.players[1]!.pawns[0]!;
    expect(freed.pos).toBe(-1);
    expect(freed.capturedBy).toBeNull();
    expect(freed.lane).toBeNull();
    expect(freed.behind).toBeNull();
    expect(withSix.players[1]!.pawnsFinished).toBe(0);
    // Le pion récupéré ne joue pas le dé restant (2) : seul le pion déjà sur la piste le joue.
    expect(getLegalMoves(withSix).some((m) => m.pawnId === 0)).toBe(false);
    expect(getLegalMoves(withSix).some((m) => m.pawnId === 1)).toBe(true);
  });

  it('après récupération, un autre 6 est nécessaire pour sortir de sa base sur la piste', () => {
    let state = capturedGreen();
    state = roll(state, 6, 6);
    const release = getLegalMoves(state).find((m) => m.pawnId === 0 && m.recovered)!;
    expect(release).toBeTruthy();
    state = applyMove(state, 1, 0, release.id).state;
    const freed = state.players[1]!.pawns[0]!;
    expect(freed.pos).toBe(-1);
    expect(freed.capturedBy).toBeNull();
    // Le second 6 du lancer ne sert pas au pion tout juste récupéré (règle 4).
    expect(getLegalMoves(state).some((m) => m.pawnId === 0)).toBe(false);
  });

  it('la somme 6 sans dé à 6 ne récupère pas un pion retenu', () => {
    let state = game();
    state = place(state, 0, [10, 56, 56, 56]);
    state = place(state, 1, [5, -1, -1, -1]);
    state = roll(state, 5, 3);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => !m.backward && m.to === 18)!.id).state;
    state = withTurn(state, 1);
    const sumSix = roll(state, 4, 2);
    expect(getLegalMoves(sumSix).some((m) => m.pawnId === 0)).toBe(false);
  });
});

describe('règle 7 — capture partout, y compris sur les cases sûres', () => {
  it('capture un pion adverse posé sur une étoile (case 8)', () => {
    let state = game();
    // Case 8 : couleur 1 progression 47 -> (13+47)%52 = 8.
    state = place(state, 0, [4, 56, 56, 56]);
    state = place(state, 1, [47, -1, -1, -1]);
    state = roll(state, 2, 2);
    const move = findMove(state, 0, (m) => !m.backward && m.to === 8)!;
    expect(move.captures).toEqual([{ color: 1, pawnId: 0 }]);
    state = applyMove(state, 0, 0, move.id).state;
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(state.players[0]!.pawns[0]!.pos).toBe(8);
  });

  it('capture un pion adverse sur une case de départ (case 13)', () => {
    let state = game();
    state = place(state, 0, [11, 56, 56, 56]);
    state = place(state, 1, [0, -1, -1, -1]); // départ vert = case 13
    state = roll(state, 1, 1);
    const move = findMove(state, 0, (m) => !m.backward && m.to === 13)!;
    expect(move.captures).toEqual([{ color: 1, pawnId: 0 }]);
    state = applyMove(state, 0, 0, move.id).state;
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
  });

  it('capture plusieurs pions adverses sur la même case et getCapturesAt ignore les cases sûres', () => {
    let state = game([0, 1, 2]);
    state = place(state, 0, [10, 56, 56, 56]);
    state = place(state, 1, [5, -1, -1, -1]); // case 18
    state = place(state, 2, [44, -1, -1, -1]); // (26+44)%52 = 18
    const mover = state.players.find((p) => p.color === 0)!;
    expect(getCapturesAt(state, mover, 8)).toEqual([]);
    // Case 8 (étoile) : on place un adversaire dessus et on vérifie qu'il est capturable.
    const withVictim = place(state, 1, [47, -1, -1, -1]);
    expect(getCapturesAt(withVictim, withVictim.players[0]!, 8, 0, null)).toEqual([{ color: 1, pawnId: 0 }]);
    state = roll(state, 5, 3);
    const move = findMove(state, 0, (m) => !m.backward && m.to === 18)!;
    expect(move.captures).toHaveLength(2);
    state = applyMove(state, 0, 0, move.id).state;
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(state.players[2]!.pawns[0]!.pos).toBe(-1);
  });
});

describe('règle 8 — capture par derrière, partout sur la piste', () => {
  it('recul d’une valeur de dé uniquement pour capturer', () => {
    let state = game();
    state = place(state, 0, [10, 20, 56, 56]);
    state = place(state, 1, [46, -1, -1, -1]); // (13+46)%52 = 7
    state = roll(state, 3, 4);
    const back = findMove(state, 0, (m) => m.backward)!;
    expect(back.to).toBe(7);
    expect(back.diceMask).toBe(1);
    expect(back.captures).toEqual([{ color: 1, pawnId: 0 }]);
    // Aucun autre recul : les cases 6 et 3 sont vides.
    expect(getLegalMoves(state).filter((m) => m.backward && m.pawnId === 0)).toHaveLength(1);
    state = applyMove(state, 0, 0, back.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(7);
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
  });

  it('sans autre pion, pas de recul avec un seul dé : la somme avance', () => {
    let state = game();
    state = place(state, 0, [10, 56, 56, 56]);
    state = place(state, 1, [46, -1, -1, -1]); // case 7
    state = roll(state, 3, 4);
    const moves = getLegalMoves(state);
    expect(moves).toHaveLength(1);
    expect(moves[0]!.backward).toBe(false);
    expect(moves[0]!.to).toBe(17);
  });

  it('recul de la somme des deux dés pour capturer', () => {
    let state = game();
    state = place(state, 0, [20, 56, 56, 56]);
    state = place(state, 1, [0, -1, -1, -1]); // case 13
    state = roll(state, 4, 3);
    const back = getLegalMoves(state).find((m) => m.backward && m.to === 13)!;
    expect(back.diceMask).toBe(3);
    expect(back.captures).toEqual([{ color: 1, pawnId: 0 }]);
    state = applyMove(state, 0, 0, back.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(13);
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
  });

  it('aucun recul sans capture à l’arrivée', () => {
    let state = game();
    state = place(state, 0, [10, 56, 56, 56]);
    state = place(state, 1, [40, 40, 40, 40]);
    state = roll(state, 3, 4);
    expect(getLegalMoves(state).some((m) => m.backward)).toBe(false);
  });

  it('capture par derrière possible depuis n’importe quelle case, même en passant derrière son départ', () => {
    // Rouge en progression 2 (case 2). Vert en progression 37 (case 50), soit 2 cases derrière
    // le départ rouge. Un recul de 4 franchit le départ et laisse le rouge sur la case 50,
    // qui est une case de fin de parcours rouge (juste avant son couloir final).
    let state = game();
    state = place(state, 0, [2, 20, 56, 56]);
    state = place(state, 1, [37, -1, -1, -1]); // case 50
    state = roll(state, 1, 3); // recul possible avec le 4 (somme) ; le 1 et le 3 ne donnent rien
    const back = findMove(state, 0, (m) => m.backward && m.diceMask === 3)!;
    expect(back).toBeTruthy();
    expect(back.to).toBe(50);
    expect(back.quickCapture).toBe(true);
    expect(back.captures).toEqual([{ color: 1, pawnId: 0 }]);
    expect(back.path).toEqual([2, 1, 0, -1, -2]);
    state = applyMove(state, 0, 0, back.id).state;
    const capturer = state.players[0]!.pawns[0]!;
    expect(capturer.pos).toBe(50);
    expect(capturer.behind).toBeNull();
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(state.players[1]!.pawns[0]!.capturedBy).toBe(0);
  });

  it('après une capture rapide derrière son départ, le pion entre dans son couloir au lieu de refaire un tour', () => {
    let state = game();
    state = place(state, 0, [2, 56, 56, 56]);
    state = place(state, 1, [37, -1, -1, -1]); // case 50
    state = roll(state, 1, 3);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.backward && m.diceMask === 3)!.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(50);
    state = withTurn(state, 0);
    state = roll(state, 1, 1);
    const moves = getLegalMoves(state);
    expect(moves).toHaveLength(1);
    expect(moves[0]!.to).toBe(52); // 50 + 2 : dans le couloir rouge (51..55)
    expect(moves[0]!.path).toEqual([50, 51, 52]);
    state = applyMove(state, 0, 0, moves[0]!.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(52);
    expect(state.players[0]!.pawns[0]!.behind).toBeNull();
  });

  it('un recul d’une seule case derrière le départ laisse le pion sur la case juste avant son départ', () => {
    // Rouge en case de départ (progression 0). Vert en case 51 (1 case derrière le départ rouge).
    let state = game();
    state = place(state, 0, [0, 10, 56, 56]);
    state = place(state, 1, [38, -1, -1, -1]); // (13 + 38) % 52 = 51
    state = roll(state, 1, 2);
    const quick = findMove(state, 0, (m) => m.quickCapture === true && m.diceMask === 1)!;
    expect(quick).toBeTruthy();
    expect(quick.to).toBe(-1);
    expect(quick.captures).toEqual([{ color: 1, pawnId: 0 }]);
    state = applyMove(state, 0, 0, quick.id).state;
    const capturer = state.players[0]!.pawns[0]!;
    expect(capturer.pos).toBe(0);
    expect(capturer.behind).toBe(1);
    // Depuis cette case hors parcours, le pion repart par sa case de départ.
    state = withTurn(state, 0);
    state = roll(state, 2, 2);
    const forward = findMove(state, 0, (m) => !m.backward && m.diceMask === 3)!;
    expect(forward).toBeTruthy();
    expect(forward.to).toBe(3);
    expect(forward.path).toEqual([-1, 0, 1, 2, 3]);
    state = applyMove(state, 0, 0, forward.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(3);
    expect(state.players[0]!.pawns[0]!.behind).toBeNull();
  });

  it('un pion en fin de parcours peut encore reculer pour capturer', () => {
    let state = game();
    state = place(state, 0, [0, 20, 56, 56]);
    state.players[0]!.pawns[0]!.behind = 3; // rouge en case 49 (fin de parcours)
    state = place(state, 1, [35, -1, -1, -1]); // vert en case 48, une case derrière le rouge (49)
    state = roll(state, 2, 1); // recul de 1 (un dé) ; le 2 mène en case 47 (vide)
    const back = findMove(state, 0, (m) => m.backward && m.diceMask === 2)!;
    expect(back).toBeTruthy();
    expect(back.to).toBe(48);
    expect(back.captures).toEqual([{ color: 1, pawnId: 0 }]);
    state = applyMove(state, 0, 0, back.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(48);
    expect(state.players[0]!.pawns[0]!.behind).toBeNull();
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(state.players[1]!.pawns[0]!.capturedBy).toBe(0);
  });

  it('un pion dans son propre couloir final ne recule pas, même pour capturer un intrus', () => {
    let state = game();
    // Pion rouge dans son couloir (53), intrus vert bloqué juste derrière (52).
    state = place(state, 0, [53, 56, 56, 56]);
    state = place(state, 1, [52, -1, -1, -1], [0, null, null, null]);
    state = roll(state, 2, 1);
    const moves = getLegalMoves(state);
    expect(moves.some((m) => m.backward)).toBe(false);
    expect(moves.every((m) => m.pawnId === 0 ? m.to > 53 : true)).toBe(true);
  });
});

describe('règle 9 — capture dans un couloir final adverse', () => {
  /** Couloir vert (1) : entrée à la case 11 ; le rouge y arrive à la progression 11. */
  function laneSetup(lanePos: number): GameState {
    let state = game();
    state = place(state, 0, [11, 20, 56, 56]);
    state = place(state, 1, [lanePos, -1, -1, -1]); // vert dans son couloir
    return state;
  }

  it('entre dans le couloir adverse en comptant les cases exactes et capture', () => {
    let state = laneSetup(51);
    expect(entryProgress(0, 1)).toBe(11);
    expect(globalCell(0, 11)).toBe(11);
    state = roll(state, 1, 3);
    const entry = findMove(state, 0, (m) => m.laneTarget === 1)!;
    expect(entry.to).toBe(51);
    expect(entry.diceMask).toBe(1);
    expect(entry.captures).toEqual([{ color: 1, pawnId: 0 }]);
    expect(entry.path).toEqual([11, 51]);
    state = applyMove(state, 0, 0, entry.id).state;
    const invader = state.players[0]!.pawns[0]!;
    expect(invader.pos).toBe(51);
    expect(invader.lane).toBe(1);
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    // Le dé restant (3) se joue avec l'autre pion, puis le tour passe.
    expect(state.diceValues).toEqual([3]);
    state = applyMove(state, 0, 1, findMove(state, 1, (m) => m.to === 23)!.id).state;
    expect(state.turn).toBe(1);

    // Deuxième case du couloir : 2 pas depuis l'entrée.
    let deep = laneSetup(52);
    deep = roll(deep, 2, 5);
    const entry2 = findMove(deep, 0, (m) => m.laneTarget === 1 && m.to === 52)!;
    expect(entry2.diceMask).toBe(1);
    expect(entry2.captures).toEqual([{ color: 1, pawnId: 0 }]);
  });

  it('n’entre pas dans un couloir adverse sans capture à faire', () => {
    let state = laneSetup(53);
    state = place(state, 1, [51, -1, -1, -1]); // pion vert en 51, on vise 51 avec 1 pas : pas de pion en 51 ? si.
    const empty = game();
    let s = place(empty, 0, [11, 56, 56, 56]);
    s = place(s, 1, [52, -1, -1, -1]); // pion en 52 seulement
    s = roll(s, 1, 3);
    expect(getLegalMoves(s).some((m) => m.laneTarget === 1)).toBe(false);
  });

  it('le pion bloqué ne bouge plus, sauf libération par un double 6 en un seul lancer', () => {
    let state = laneSetup(51);
    state = roll(state, 1, 3);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.laneTarget === 1)!.id).state;
    state = place(state, 0, [51, 10, 56, 56], [1, null, null, null]);
    state = withTurn(state, 0);

    // Lancer normal : le pion bloqué n'est pas jouable.
    let normal = roll(state, 4, 2);
    expect(getLegalMoves(normal).some((m) => m.pawnId === 0)).toBe(false);
    expect(getLegalMoves(normal).some((m) => m.pawnId === 1)).toBe(true);

    // Double 6 : le pion bloqué peut ressortir à l'entrée du couloir, puis nouveau lancer.
    let double = roll(state, 6, 6);
    const free = getLegalMoves(double).find((m) => m.kind === 'free' && m.pawnId === 0)!;
    expect(free).toBeTruthy();
    expect(free.to).toBe(entryProgress(0, 1));
    double = applyMove(double, 0, 0, free.id).state;
    const freed = double.players[0]!.pawns[0]!;
    expect(freed.lane).toBeNull();
    expect(freed.pos).toBe(11);
    expect(double.phase).toBe('roll');
    expect(double.turn).toBe(0);
    expect(double.events.some((e) => e.type === 'bonus' && e.reason === 'double_six')).toBe(true);
    // Nouveau lancer possible immédiatement.
    const next = roll(double, 2, 3);
    expect(next.phase).toBe('move');
  });

  it('la libération exige un double 6 intact : un 6 simple ou un 6 déjà utilisé ne suffit pas', () => {
    let state = laneSetup(51);
    state = roll(state, 1, 3);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.laneTarget === 1)!.id).state;
    state = place(state, 0, [51, 10, 56, 56], [1, null, null, null]);
    state = withTurn(state, 0);

    const notDouble = roll(state, 6, 3);
    expect(getLegalMoves(notDouble).some((m) => m.kind === 'free')).toBe(false);

    let double = roll(state, 6, 6);
    // Jouer les deux 6 sur l'autre pion consomme le double 6 : plus de libération.
    double = applyMove(double, 0, 1, findMove(double, 1, (m) => m.diceMask === 3 && m.to === 22)!.id).state;
    expect(double.phase).toBe('roll');
    expect(double.diceValues).toBeNull();
    expect(getLegalMoves(double).some((m) => m.kind === 'free')).toBe(false);
    // Le pion bloqué n'a pas été libéré par ce 6 déjà utilisé.
    expect(double.players[0]!.pawns[0]!.lane).toBe(1);
  });

  it('un pion bloqué ne peut être capturé que par le propriétaire du couloir', () => {
    // Intrus rouge bloqué dans le couloir vert (case 51) ; un bleu tente d'y entrer.
    let state = game([0, 1, 2, 3]);
    state = place(state, 0, [51, 56, 56, 56], [1, null, null, null]);
    state = place(state, 1, [-1, -1, -1, -1]);
    state = place(state, 2, [37, 56, 56, 56]); // bleu : case 11 à la progression 37
    state = withTurn(state, 2);
    let s = roll(state, 1, 2);
    expect(getLegalMoves(s).some((m) => m.laneTarget === 1)).toBe(false); // intrus non capturable par un tiers

    // Le propriétaire (vert) capture l'intrus depuis sa piste : progression 50 -> couloir 51.
    let owner = game([0, 1]);
    owner = place(owner, 0, [51, 56, 56, 56], [1, null, null, null]);
    owner = place(owner, 1, [50, 20, -1, -1]);
    owner = withTurn(owner, 1);
    owner = roll(owner, 1, 5);
    const capture = getLegalMoves(owner).find((m) => m.pawnId === 0 && m.to === 51)!;
    expect(capture.captures).toEqual([{ color: 0, pawnId: 0 }]);
    owner = applyMove(owner, 1, 0, capture.id).state;
    expect(owner.players[0]!.pawns[0]!.pos).toBe(-1);
    expect(owner.players[0]!.pawns[0]!.lane).toBeNull();
    expect(owner.players[1]!.pawns[0]!.pos).toBe(51);
    expect(owner.players[1]!.captures).toBe(1);
    void s;
  });

  it('le propriétaire ne capture un intrus qu’en s’arrêtant exactement sur sa case', () => {
    // Intrus en 52 ; le vert avance de 4 depuis 50 -> 54 sans capturer.
    let state = game([0, 1]);
    state = place(state, 0, [52, 56, 56, 56], [1, null, null, null]);
    state = place(state, 1, [50, 20, -1, -1]);
    state = withTurn(state, 1);
    state = roll(state, 4, 2);
    const pass = getLegalMoves(state).find((m) => m.pawnId === 0 && m.to === 54)!;
    expect(pass.captures).toEqual([]);
    const stop = getLegalMoves(state).find((m) => m.pawnId === 0 && m.to === 52)!;
    expect(stop.captures).toEqual([{ color: 0, pawnId: 0 }]);
  });
});

describe('règle 10 — couloir propre : pas de recul, nombre exact', () => {
  it('refuse de dépasser l’arrivée et exige le nombre exact', () => {
    let state = game();
    state = place(state, 0, [54, 56, 56, 56]);
    state = place(state, 1, [5, 5, 5, 5]);
    state = roll(state, 4, 2);
    const moves = getLegalMoves(state).filter((m) => m.pawnId === 0);
    expect(moves).toHaveLength(1); // seul +2 = 56
    expect(moves[0]!.to).toBe(56);
    expect(moves[0]!.finished).toBe(true);

    let overshoot = game();
    overshoot = place(overshoot, 0, [54, 56, 56, 56]);
    overshoot = place(overshoot, 1, [5, 5, 5, 5]);
    overshoot = roll(overshoot, 4, 3);
    expect(getLegalMoves(overshoot).some((m) => m.pawnId === 0)).toBe(false);
  });

  it('une arrivée ne donne pas de relance en règles africaines', () => {
    let state = game([0, 1, 2]);
    state = place(state, 0, [54, -1, -1, -1]);
    state = place(state, 1, [5, 5, 5, 5]);
    state = place(state, 2, [5, 5, 5, 5]);
    state = roll(state, 2, 3);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.to === 56)!.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(56);
    expect(state.players[0]!.pawnsFinished).toBe(1);
    // Le dé restant (3) ne peut plus bouger aucun pion : le tour passe au vert.
    expect(state.turn).toBe(1);
    expect(state.phase).toBe('roll');
    expect(state.events.some((e) => e.type === 'bonus')).toBe(false);
  });
});

describe('règle 11 — une capture ne mène pas à l’arrivée', () => {
  it('une capture par l’avant laisse le pion sur la case de capture', () => {
    let state = game([0, 1]);
    state = place(state, 0, [10, 20, -1, -1]);
    state = place(state, 1, [5, -1, -1, -1]); // case 18
    state = roll(state, 5, 3); // somme 8 : 10 -> 18
    const move = findMove(state, 0, (m) => !m.backward && m.to === 18)!;
    expect(move.captures).toEqual([{ color: 1, pawnId: 0 }]);
    expect(move.finished).toBe(false);
    expect(getLegalMoves(state).some((m) => m.to === 56)).toBe(false);
    state = applyMove(state, 0, 0, move.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(18);
    expect(state.players[0]!.pawnsFinished).toBe(0);
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
  });

  it('une capture par l’arrière laisse le pion sur la case de capture', () => {
    let state = game([0, 1]);
    state = place(state, 0, [10, 20, 56, 56]);
    state = place(state, 1, [46, -1, -1, -1]); // case 7
    state = roll(state, 3, 4);
    const back = findMove(state, 0, (m) => m.backward)!;
    expect(back.to).toBe(7);
    expect(back.finished).toBe(false);
    state = applyMove(state, 0, 0, back.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(7);
    expect(state.players[0]!.pawnsFinished).toBe(2);
  });

  it('une capture dans son propre couloir ne mène pas non plus à l’arrivée', () => {
    let state = game([0, 1]);
    state = place(state, 0, [51, 20, 56, 56]);
    state = place(state, 1, [52, -1, -1, -1], [0, null, null, null]); // intrus vert bloqué en 52
    state = withTurn(state, 0);
    state = roll(state, 1, 3);
    const capture = findMove(state, 0, (m) => m.to === 52 && m.captures.length === 1)!;
    expect(capture.finished).toBe(false);
    state = applyMove(state, 0, 0, capture.id).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(52);
    expect(state.players[0]!.pawnsFinished).toBe(2);
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
  });

  it('une capture dans un couloir adverse y laisse le pion bloqué', () => {
    let state = game([0, 1]);
    state = place(state, 0, [11, 20, -1, -1]);
    state = place(state, 1, [51, -1, -1, -1]);
    state = roll(state, 1, 3);
    const entry = findMove(state, 0, (m) => m.laneTarget === 1)!;
    expect(entry.to).toBe(51);
    expect(entry.finished).toBe(false);
    state = applyMove(state, 0, 0, entry.id).state;
    const invader = state.players[0]!.pawns[0]!;
    expect(invader.pos).toBe(51);
    expect(invader.lane).toBe(1);
    expect(state.players[0]!.pawnsFinished).toBe(0);
  });
});

describe('règle 12 — option : deux pions de même couleur forment un barrage', () => {
  it('avec l’option, un barrage bloque le passage et la capture', () => {
    let state = game([0, 1], AFR({ blockade: true }));
    state = place(state, 0, [10, 56, 56, 56]);
    state = place(state, 1, [1, 1, -1, -1]); // case 14 : deux pions verts
    state = roll(state, 6, 5);
    // Tous les coups de 6, 5 ou 11 sur la piste traversent la case 14.
    expect(getLegalMoves(state).some((m) => m.pawnId === 0 && !m.backward)).toBe(false);
    // Un pion noir (2) ne peut pas non plus.
    const third = game([0, 1], AFR({ blockade: true }));
    const placed = place(place(third, 0, [10, 56, 56, 56]), 1, [1, 1, -1, -1]);
    const mover = placed.players[0]!;
    expect(getCapturesAt(placed, mover, 14, 0, null)).toEqual([]); // barrage non capturable
  });

  it('sans l’option, tomber sur deux pions adverses les capture tous', () => {
    let state = game([0, 1], AFR({ blockade: false }));
    state = place(state, 0, [10, 20, 56, 56]);
    state = place(state, 1, [1, 1, -1, -1]); // case 14
    state = roll(state, 4, 2);
    const move = findMove(state, 0, (m) => !m.backward && m.to === 14)!;
    expect(move.captures).toHaveLength(2);
    state = applyMove(state, 0, 0, move.id).state;
    expect(state.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(state.players[1]!.pawns[1]!.pos).toBe(-1);
  });

  it('un pion seul ne forme pas de barrage et ses propres barrages ne bloquent pas', () => {
    let state = game([0, 1, 2], AFR({ blockade: true }));
    state = place(state, 0, [10, 12, 12, 56]); // deux rouges (barrage propre) en case 12
    state = place(state, 1, [2, -1, -1, -1]); // un seul vert en case 15
    state = place(state, 2, [-1, -1, -1, -1]);
    state = roll(state, 5, 2);
    const to15 = findMove(state, 0, (m) => !m.backward && m.to === 15)!;
    expect(to15).toBeTruthy(); // le pion rouge traverse ses propres pions
    expect(to15.captures).toEqual([{ color: 1, pawnId: 0 }]); // un pion seul n'est pas protégé
  });
});

describe('règle 13 — le premier à rentrer tous ses pions gagne', () => {
  it('à 2 joueurs, le premier qui rentre ses 4 pions gagne', () => {
    let state = game([0, 1]);
    state = place(state, 0, [53, 56, 56, 56]);
    state = place(state, 1, [10, 10, 10, 10]);
    state = roll(state, 3, 2);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.to === 56)!.id).state;
    expect(state.phase).toBe('finished');
    expect(state.rankOrder).toEqual([0, 1]);
    expect(state.events.at(-1)?.type).toBe('game_over');
  });

  it('à 4 joueurs, la partie continue pour les places suivantes', () => {
    let state = game([0, 1, 2, 3]);
    state = place(state, 0, [53, 56, 56, 56]);
    state = place(state, 1, [10, -1, -1, -1]);
    state = place(state, 2, [10, -1, -1, -1]);
    state = place(state, 3, [10, -1, -1, -1]);
    state = roll(state, 3, 2);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.to === 56)!.id).state;
    expect(state.rankOrder).toEqual([0]);
    expect(state.phase).toBe('roll');
    expect(currentPlayer(state).color).toBe(1);
  });

  it('à 2 joueurs en équipe, il faut rentrer les 8 pions (2 couleurs) pour gagner', () => {
    let state = teamGame();
    state = place(state, 0, [53, 56, 56, 56]);
    state = place(state, 2, [10, 56, 56, 56]); // coéquipier jaune pas encore fini
    state = place(state, 1, [10, -1, -1, -1]);
    state = place(state, 3, [10, -1, -1, -1]);
    state = roll(state, 3, 2);
    state = applyMove(state, 0, 0, findMove(state, 0, (m) => m.to === 56)!.id).state;
    // Rouge a fini mais l'équipe non : la partie continue, le tour passe au vert.
    expect(state.phase).toBe('roll');
    expect(currentPlayer(state).color).toBe(1);
    expect(state.rankOrder).toEqual([0]);

    // Le tour du rouge est sauté, le jaune joue bien.
    state = place(state, 2, [53, 56, 56, 56]);
    state = place(state, 1, [-1, -1, -1, -1]);
    state = withTurn(state, 1); // vert ne peut rien faire avec un mauvais lancer
    state = roll(state, 2, 3);
    expect(currentPlayer(state).color).toBe(2);

    // Le jaune finit : l'équipe A (rouge + jaune) gagne.
    state = roll(state, 3, 2);
    state = applyMove(state, 2, 0, findMove(state, 0, (m) => m.to === 56)!.id).state;
    expect(state.phase).toBe('finished');
    expect(state.rankOrder).toEqual([0, 2, 1, 3]);
    expect(state.events.at(-1)?.type).toBe('game_over');
  });

  it('les bots jouent les règles africaines jusqu’au bout', () => {
    const rng = seededRng(42);
    let state = teamGame();
    let actions = 0;
    while (state.phase !== 'finished' && actions < 25_000) {
      actions += 1;
      if (state.phase === 'roll') {
        state = applyRoll(state, 1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6));
      } else {
        const move = chooseBotMove(state, 'hard', rng);
        expect(move).not.toBeNull();
        state = applyMove(state, move!.color, move!.pawnId, move!.id).state;
      }
    }
    expect(state.phase).toBe('finished');
    expect(state.rankOrder).toHaveLength(4);
    const top = state.rankOrder.slice(0, 2);
    const bottom = state.rankOrder.slice(2, 4);
    const teamA = [0, 2];
    const teamB = [1, 3];
    const topIsA = top.every((color) => teamA.includes(color)) && bottom.every((color) => teamB.includes(color));
    const topIsB = top.every((color) => teamB.includes(color)) && bottom.every((color) => teamA.includes(color));
    expect(topIsA || topIsB).toBe(true);
    expect(isAfrican(state)).toBe(true);
    expect(rulesOf(state).mode).toBe('african');
  });
});
