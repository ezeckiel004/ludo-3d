import { describe, expect, it } from 'vitest';
import {
  applyMove,
  applyRoll,
  createInitialState,
  currentPlayer,
  getCapturesAt,
  getLegalMoves,
  getLegalMovesFor,
  globalCell,
  isSafeCell,
} from '@/game/engine';
import {
  COLOR_SYMBOLS,
  COLORS,
  FINISH_POSITION,
  SAFE_CELLS,
  START_OFFSETS,
  type Color,
} from '@/game/constants';
import { GameError, type GameState } from '@/game/types';

function game(colors: Color[] = [0, 1]): GameState {
  return createInitialState(colors.map((color, i) => ({ color, name: `J${i + 1}` })));
}

/** Place les pions du joueur `color` aux progressions données. */
function place(state: GameState, color: Color, positions: number[]): GameState {
  const next = structuredClone(state);
  const player = next.players.find((p) => p.color === color)!;
  positions.forEach((pos, i) => {
    player.pawns[i]!.pos = pos;
  });
  player.pawnsFinished = player.pawns.filter((p) => p.pos === FINISH_POSITION).length;
  return next;
}

describe('configuration et plateau', () => {
  it('crée une partie de 2 à 4 joueurs avec 4 pions chacun en base', () => {
    for (const count of [2, 3, 4]) {
      const state = game(COLORS.slice(0, count) as Color[]);
      expect(state.players).toHaveLength(count);
      expect(state.players.every((p) => p.pawns.length === 4 && p.pawns.every((pawn) => pawn.pos === -1))).toBe(true);
      expect(state.phase).toBe('roll');
      expect(state.turn).toBe(0);
    }
  });

  it('refuse moins de 2 joueurs, plus de 4 ou deux couleurs identiques', () => {
    expect(() => createInitialState([{ color: 0 }])).toThrow(GameError);
    expect(() => createInitialState([{ color: 0 }, { color: 1 }, { color: 2 }, { color: 3 }, { color: 0 }])).toThrow(
      GameError,
    );
    expect(() => createInitialState([{ color: 0 }, { color: 0 }])).toThrow(GameError);
  });

  it('place les départs aux index 0, 13, 26 et 39', () => {
    expect(START_OFFSETS).toEqual({ 0: 0, 1: 13, 2: 26, 3: 39 });
    expect(globalCell(0, 0)).toBe(0);
    expect(globalCell(1, 0)).toBe(13);
    expect(globalCell(2, 0)).toBe(26);
    expect(globalCell(3, 0)).toBe(39);
    expect(globalCell(3, 50)).toBe(37);
    expect(globalCell(0, 51)).toBeNull();
  });

  it('définit exactement 8 cases sûres', () => {
    expect([...SAFE_CELLS]).toEqual([0, 13, 26, 39, 8, 21, 34, 47]);
    expect(SAFE_CELLS.every(isSafeCell)).toBe(true);
    expect(isSafeCell(5)).toBe(false);
  });

  it('donne un symbole distinct à chaque couleur', () => {
    expect(new Set(Object.values(COLOR_SYMBOLS)).size).toBe(4);
  });
});

describe('lancer et sortie de base', () => {
  it('exige un 6 pour sortir un pion de la base', () => {
    const state = game();
    expect(getLegalMovesFor(state, 0, 5)).toHaveLength(0);
    const rolled = applyRoll(state, 6);
    expect(rolled.phase).toBe('move');
    expect(getLegalMoves(rolled)).toHaveLength(4);
    expect(getLegalMoves(rolled).every((move) => move.to === 0 && move.entered)).toBe(true);
  });

  it('passe le tour automatiquement quand aucun coup est possible', () => {
    const state = game();
    const next = applyRoll(state, 4);
    expect(next.phase).toBe('roll');
    expect(next.turn).toBe(1);
    expect(next.turnNumber).toBe(2);
    expect(next.events.map((e) => e.type)).toEqual(['roll', 'no_move', 'pass']);
    expect(next.players[0]!.pawns.every((p) => p.pos === -1)).toBe(true);
  });

  it('un 6 donne un nouveau lancer après déplacement', () => {
    let state = applyRoll(game(), 6);
    state = applyMove(state, 0, 0).state;
    expect(state.players[0]!.pawns[0]!.pos).toBe(0);
    expect(state.phase).toBe('roll');
    expect(state.turn).toBe(0);
    expect(state.sixStreak).toBe(1);
    expect(state.dice).toBeNull();
  });

  it('un lancer sans 6 passe au joueur suivant', () => {
    let state = place(game(), 0, [10, -1, -1, -1]);
    state = applyRoll(state, 3);
    state = applyMove(state, 0, 0).state;
    expect(state.turn).toBe(1);
    expect(state.phase).toBe('roll');
  });

  it('refuse un dé hors bornes ou non entier', () => {
    expect(() => applyRoll(game(), 0)).toThrow(GameError);
    expect(() => applyRoll(game(), 7)).toThrow(GameError);
    expect(() => applyRoll(game(), 2.5)).toThrow(GameError);
  });
});

describe('trois 6 consécutifs', () => {
  it('annule le troisième 6 et passe le tour', () => {
    let state = game();
    state = applyMove(applyRoll(state, 6), 0, 0).state;
    state = applyMove(applyRoll(state, 6), 0, 1).state;
    expect(state.turn).toBe(0);
    const before = structuredClone(state);
    state = applyRoll(state, 6);
    expect(state.turn).toBe(1);
    expect(state.phase).toBe('roll');
    expect(state.sixStreak).toBe(0);
    expect(state.dice).toBeNull();
    const types = state.events.map((e) => e.type);
    expect(types).toContain('triple_six');
    expect(state.events.some((e) => e.type === 'roll' && e.cancelled)).toBe(true);
    // Aucun pion n'a bougé pour le troisième 6.
    expect(state.players[0]!.pawns).toEqual(before.players[0]!.pawns);
  });

  it('un lancer non-6 remet le compteur de 6 à zéro', () => {
    let state = place(game(), 0, [5, 10, 20, 30]);
    state = applyMove(applyRoll(state, 6), 0, 0).state;
    state = applyRoll(state, 2);
    // 2 est jouable (pion 1 : 10 -> 12), on le joue.
    state = applyMove(state, 0, 1).state;
    expect(state.turn).toBe(1);
    expect(state.sixStreak).toBe(0);
  });
});

describe('capture, cases sûres et protection', () => {
  it('capture un pion adverse seul sur une case non sûre et donne un lancer bonus', () => {
    let state = game([0, 1]);
    state = place(state, 0, [10, -1, -1, -1]);
    state = place(state, 1, [1, -1, -1, -1]); // vert : case 14
    state = applyRoll(state, 4);
    const move = getLegalMoves(state).find((m) => m.pawnId === 0)!;
    expect(move.captures).toEqual([{ color: 1, pawnId: 0 }]);
    const result = applyMove(state, 0, 0);
    const after = result.state;
    expect(after.players[0]!.pawns[0]!.pos).toBe(14);
    expect(after.players[1]!.pawns[0]!.pos).toBe(-1);
    expect(after.players[0]!.captures).toBe(1);
    expect(after.players[1]!.pawnsLost).toBe(1);
    expect(after.turn).toBe(0);
    expect(after.phase).toBe('roll');
    expect(after.dice).toBeNull();
    expect(after.events.some((e) => e.type === 'capture')).toBe(true);
    expect(after.events.some((e) => e.type === 'bonus' && e.reason === 'capture')).toBe(true);
  });

  it('ne capture pas sur les 8 cases sûres', () => {
    const cases: Array<{
      cell: number;
      moverColor: Color;
      moverProgress: number;
      victimColor: Color;
      victimProgress: number;
    }> = [
      { cell: 0, moverColor: 1, moverProgress: 39, victimColor: 3, victimProgress: 13 },
      { cell: 13, moverColor: 0, moverProgress: 13, victimColor: 1, victimProgress: 0 },
      { cell: 26, moverColor: 0, moverProgress: 26, victimColor: 2, victimProgress: 0 },
      { cell: 39, moverColor: 0, moverProgress: 39, victimColor: 3, victimProgress: 0 },
      { cell: 8, moverColor: 0, moverProgress: 8, victimColor: 1, victimProgress: 47 },
      { cell: 21, moverColor: 0, moverProgress: 21, victimColor: 2, victimProgress: 47 },
      { cell: 34, moverColor: 0, moverProgress: 34, victimColor: 3, victimProgress: 47 },
      { cell: 47, moverColor: 0, moverProgress: 47, victimColor: 2, victimProgress: 21 },
    ];
    for (const entry of cases) {
      expect(SAFE_CELLS).toContain(entry.cell);
      expect(globalCell(entry.moverColor, entry.moverProgress)).toBe(entry.cell);
      expect(globalCell(entry.victimColor, entry.victimProgress)).toBe(entry.cell);
      const state = place(game([entry.moverColor, entry.victimColor]), entry.victimColor, [
        entry.victimProgress,
        -1,
        -1,
        -1,
      ]);
      const mover = state.players.find((p) => p.color === entry.moverColor)!;
      expect(getCapturesAt(state, mover, entry.moverProgress)).toEqual([]);
    }
  });

  it('deux pions de même couleur sur une case sont protégés', () => {
    let state = game([0, 1]);
    state = place(state, 0, [10, -1, -1, -1]);
    state = place(state, 1, [1, 1, -1, -1]);
    state = applyRoll(state, 4);
    const move = getLegalMoves(state).find((m) => m.pawnId === 0)!;
    expect(move.captures).toEqual([]);
    const after = applyMove(state, 0, 0).state;
    expect(after.players[1]!.pawns[0]!.pos).toBe(1);
    expect(after.players[1]!.pawns[1]!.pos).toBe(1);
    expect(after.turn).toBe(1); // pas de bonus
  });

  it('deux pions adverses protégés ne bloquent pas le passage', () => {
    let state = game([0, 1]);
    state = place(state, 0, [10, -1, -1, -1]);
    state = place(state, 1, [1, 1, -1, -1]);
    state = applyRoll(state, 4);
    const after = applyMove(state, 0, 0).state;
    expect(after.players[0]!.pawns[0]!.pos).toBe(14);
  });

  it('les pions de même couleur peuvent se partager une case sans limite', () => {
    let state = game([0, 1]);
    state = place(state, 0, [10, 14, 14, 14]);
    state = place(state, 1, [1, -1, -1, -1]);
    state = applyRoll(state, 4);
    const after = applyMove(state, 0, 0).state;
    expect(after.players[0]!.pawns.filter((p) => p.pos === 14)).toHaveLength(4);
    expect(after.players[1]!.pawns[0]!.pos).toBe(-1);
  });

  it('un 6 sans capture ni arrivée ne donne pas de bonus supplémentaire', () => {
    let state = game([0, 1, 2]);
    state = place(state, 0, [10, -1, -1, -1]);
    state = applyRoll(state, 6);
    const after = applyMove(state, 0, 0).state;
    expect(after.turn).toBe(0);
    expect(after.phase).toBe('roll');
    expect(after.events.filter((e) => e.type === 'bonus')).toHaveLength(1);
    expect(after.events.some((e) => e.type === 'bonus' && e.reason === 'six')).toBe(true);
  });
});

describe('couloir final et arrivée', () => {
  it('exige le nombre exact pour atteindre l’arrivée', () => {
    let state = place(game(), 0, [53, 56, 56, 56]);
    // 4 dépasse 56 : aucun coup possible, le tour passe.
    state = applyRoll(state, 4);
    expect(state.turn).toBe(1);
    expect(state.events.some((e) => e.type === 'no_move')).toBe(true);

    let exact = place(game(), 0, [53, 56, 56, 56]);
    exact = applyRoll(exact, 3);
    expect(getLegalMoves(exact)).toHaveLength(1);
    expect(getLegalMoves(exact)[0]!.finished).toBe(true);
  });

  it('une arrivée donne un lancer bonus et incrémente les pions arrivés', () => {
    let state = place(game([0, 1, 2, 3]), 0, [52, 10, 10, 10]);
    state = applyRoll(state, 4);
    const after = applyMove(state, 0, 0).state;
    expect(after.players[0]!.pawns[0]!.pos).toBe(56);
    expect(after.players[0]!.pawnsFinished).toBe(1);
    expect(after.turn).toBe(0);
    expect(after.phase).toBe('roll');
    expect(after.events.some((e) => e.type === 'finish')).toBe(true);
    expect(after.events.some((e) => e.type === 'bonus' && e.reason === 'finish')).toBe(true);
  });

  it('progresse dans le couloir final de sa couleur de 51 à 55 puis 56', () => {
    let state = place(game([0, 1, 2, 3]), 0, [50, -1, -1, -1]);
    state = applyRoll(state, 5);
    const move = getLegalMoves(state).find((m) => m.pawnId === 0)!;
    expect(move.path).toEqual([50, 51, 52, 53, 54, 55]);
    const after = applyMove(state, 0, 0).state;
    expect(after.players[0]!.pawns[0]!.pos).toBe(55);
    expect(after.players[0]!.pawns[0]!.pos).toBeLessThan(FINISH_POSITION);
  });

  it('signale un seul coup possible sans le jouer dans le moteur', () => {
    let state = place(game(), 0, [-1, 56, 56, 56]);
    state = applyRoll(state, 6);
    expect(getLegalMoves(state)).toHaveLength(1);
    expect(state.phase).toBe('move');
    expect(state.players[0]!.pawns[0]!.pos).toBe(-1);
  });

  it('refuse un déplacement illégal ou un double coup', () => {
    let state = game();
    expect(() => applyMove(state, 0, 0)).toThrow(GameError);
    state = applyRoll(state, 3);
    // Aucun coup : le tour a changé.
    expect(() => applyMove(state, 0, 0)).toThrow(GameError);

    let withSix = applyRoll(game(), 6);
    withSix = applyMove(withSix, 0, 0).state;
    expect(withSix.phase).toBe('roll');
    expect(() => applyMove(withSix, 0, 1)).toThrow(GameError);
    expect(() => applyMove(withSix, 1, 0)).toThrow(GameError);
  });

  it('ne modifie jamais l’état précédent', () => {
    const start = game();
    const snapshot = JSON.stringify(start);
    const rolled = applyRoll(start, 6);
    applyMove(rolled, 0, 0);
    expect(JSON.stringify(start)).toBe(snapshot);
    expect(start.phase).toBe('roll');
  });
});

describe('classement, vainqueur et parties à plusieurs', () => {
  it('à 2 joueurs, le premier qui rentre ses 4 pions gagne et la partie s’arrête', () => {
    let state = place(game([0, 1]), 0, [52, 56, 56, 56]);
    state = applyRoll(state, 4);
    state = applyMove(state, 0, 0).state;
    expect(state.phase).toBe('finished');
    expect(state.rankOrder).toEqual([0, 1]);
    expect(state.events.at(-1)?.type).toBe('game_over');
  });

  it('à 4 joueurs, la partie continue pour les places suivantes', () => {
    let state = game([0, 1, 2, 3]);
    state = place(state, 0, [52, 56, 56, 56]);
    state = applyRoll(state, 4);
    state = applyMove(state, 0, 0).state;
    expect(state.phase).toBe('roll');
    expect(state.rankOrder).toEqual([0]);
    expect(currentPlayer(state).color).toBe(1);

    state = place(state, 1, [52, 56, 56, 56]);
    state = applyRoll(state, 4);
    state = applyMove(state, 1, 0).state;
    expect(state.rankOrder).toEqual([0, 1]);
    expect(state.phase).toBe('roll');
    expect(currentPlayer(state).color).toBe(2);

    // Quand le 3e joueur termine, il ne reste qu'un joueur : la partie se termine.
    state = place(state, 2, [53, 56, 56, 56]);
    state = applyRoll(state, 3);
    state = applyMove(state, 2, 0).state;
    expect(state.phase).toBe('finished');
    expect(state.rankOrder).toEqual([0, 1, 2, 3]);
  });

  it('à 3 joueurs, le dernier est classé automatiquement quand le 2e gagne', () => {
    let state = game([0, 1, 2]);
    state = place(state, 0, [52, 56, 56, 56]);
    state = applyMove(applyRoll(state, 4), 0, 0).state;
    state = place(state, 1, [52, 56, 56, 56]);
    state = applyRoll(state, 4);
    state = applyMove(state, 1, 0).state;
    expect(state.phase).toBe('finished');
    expect(state.rankOrder).toEqual([0, 1, 2]);
  });

  it('un joueur qui termine avec un 6 ne relance pas : le tour passe', () => {
    let state = game([0, 1, 2]);
    state = place(state, 0, [50, 56, 56, 56]);
    state = applyRoll(state, 6);
    const after = applyMove(state, 0, 0).state;
    expect(after.rankOrder).toEqual([0]);
    expect(after.phase).toBe('roll');
    expect(after.turn).toBe(1);
    expect(currentPlayer(after).color).toBe(1);
    expect(after.sixStreak).toBe(0);
  });

  it('saute les joueurs déjà classés au moment de passer le tour', () => {
    let state = game([0, 1, 2, 3]);
    state = place(state, 0, [52, 56, 56, 56]);
    state = applyMove(applyRoll(state, 4), 0, 0).state;
    expect(state.rankOrder).toEqual([0]);
    expect(state.players[state.turn]!.color).toBe(1);
    // Le joueur 1 termine à son tour, le joueur 2 passe : on ne revient pas sur le 0.
    state = place(state, 1, [52, 56, 56, 56]);
    state = applyMove(applyRoll(state, 4), 1, 0).state;
    expect(currentPlayer(state).color).toBe(2);
    state = place(state, 2, [10, -1, -1, -1]);
    state = applyRoll(state, 2);
    state = applyMove(state, 2, 0).state;
    expect(currentPlayer(state).color).toBe(3);
  });

  it('refuse toute action après la fin de partie', () => {
    let state = place(game([0, 1]), 0, [52, 56, 56, 56]);
    state = applyMove(applyRoll(state, 4), 0, 0).state;
    expect(() => applyRoll(state, 6)).toThrow(GameError);
    expect(() => applyMove(state, 1, 0)).toThrow(GameError);
  });
});
