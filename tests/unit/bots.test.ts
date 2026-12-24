import { describe, expect, it } from 'vitest';
import { applyMove, applyRoll, createInitialState, getLegalMoves } from '@/game/engine';
import { chooseBotMove, seededRng, type Rng } from '@/game/bots';
import type { BotDifficulty, Color } from '@/game/constants';
import type { GameState } from '@/game/types';

function place(state: GameState, color: Color, positions: number[]): GameState {
  const next = structuredClone(state);
  const player = next.players.find((p) => p.color === color)!;
  positions.forEach((pos, i) => {
    player.pawns[i]!.pos = pos;
  });
  player.pawnsFinished = player.pawns.filter((p) => p.pos === 56).length;
  return next;
}

/** Joue une partie complète de bots et renvoie l'état final. */
function simulate(colors: Color[], difficulty: BotDifficulty, rng: Rng, maxActions = 30_000): { state: GameState; actions: number } {
  let state = createInitialState(colors.map((color) => ({ color, isBot: true, botDifficulty: difficulty })));
  let actions = 0;
  while (state.phase !== 'finished' && actions < maxActions) {
    actions += 1;
    if (state.phase === 'roll') {
      const dice = 1 + Math.floor(rng() * 6);
      state = applyRoll(state, dice);
    } else {
      const move = chooseBotMove(state, difficulty, rng);
      expect(move).not.toBeNull();
      state = applyMove(state, move!.color, move!.pawnId).state;
    }
  }
  return { state, actions };
}

describe('bots', () => {
  it('renvoie null quand aucun coup n’est possible', () => {
    const state = applyRoll(createInitialState([{ color: 0, isBot: true }, { color: 1, isBot: true }]), 6);
    // Après un 6, des coups existent. On construit un état sans coup : tous les pions en base, dé 3.
    const before = createInitialState([{ color: 0, isBot: true }, { color: 1, isBot: true }]);
    const forced = structuredClone(before);
    forced.phase = 'move';
    forced.dice = 3;
    expect(chooseBotMove(forced, 'hard')).toBeNull();
    expect(getLegalMoves(state).length).toBeGreaterThan(0);
  });

  it('ne choisit toujours qu’un coup légal', () => {
    let state = createInitialState([
      { color: 0, isBot: true },
      { color: 1, isBot: true },
      { color: 2, isBot: true },
    ]);
    state = place(state, 0, [10, -1, 30, 54]);
    state = applyRoll(state, 6);
    const legal = getLegalMoves(state);
    for (const difficulty of ['easy', 'medium', 'hard'] as BotDifficulty[]) {
      const rng = seededRng(7);
      for (let i = 0; i < 30; i += 1) {
        const move = chooseBotMove(state, difficulty, rng)!;
        expect(legal.some((candidate) => candidate.pawnId === move.pawnId)).toBe(true);
      }
    }
  });

  it('moyen et difficile préfèrent une capture quand elle est possible', () => {
    let state = createInitialState([
      { color: 0, isBot: true },
      { color: 1, isBot: true },
    ]);
    state = place(state, 0, [10, 20, -1, -1]);
    state = place(state, 1, [1, -1, -1, -1]); // vert case 14
    state = applyRoll(state, 4);
    const legal = getLegalMoves(state);
    expect(legal).toHaveLength(2);
    const captureMove = legal.find((move) => move.captures.length > 0)!;
    for (const difficulty of ['medium', 'hard'] as BotDifficulty[]) {
      for (let seed = 1; seed < 20; seed += 1) {
        expect(chooseBotMove(state, difficulty, seededRng(seed))!.pawnId).toBe(captureMove.pawnId);
      }
    }
  });

  it('préfère l’arrivée à un simple déplacement', () => {
    let state = createInitialState([
      { color: 0, isBot: true },
      { color: 1, isBot: true },
      { color: 2, isBot: true },
    ]);
    state = place(state, 0, [52, 20, -1, -1]);
    state = applyRoll(state, 4);
    for (const difficulty of ['medium', 'hard'] as BotDifficulty[]) {
      for (let seed = 1; seed < 15; seed += 1) {
        expect(chooseBotMove(state, difficulty, seededRng(seed))!.pawnId).toBe(0);
      }
    }
  });

  it('difficile évite une case menacée quand une alternative sûre existe', () => {
    let state = createInitialState([
      { color: 0, isBot: true },
      { color: 2, isBot: true },
    ]);
    // Rouge : pion 0 en 10, pion 1 en 30. Soleil : pion 0 en 35 (case 9).
    // Dé 2 : le pion 0 irait en 12 (case 12, menacée par le soleil depuis la case 9 avec un 3).
    // Le pion 1 irait en 32 (case 32), hors de portée immédiate.
    state = place(state, 0, [10, 30, -1, -1]);
    state = place(state, 2, [35, -1, -1, -1]);
    state = applyRoll(state, 2);
    const legal = getLegalMoves(state);
    expect(legal).toHaveLength(2);
    for (let seed = 1; seed < 25; seed += 1) {
      expect(chooseBotMove(state, 'hard', seededRng(seed))!.pawnId).toBe(1);
    }
  });

  it('termine des parties complètes à 2, 3 et 4 joueurs avec chaque difficulté', () => {
    const scenarios: Array<{ colors: Color[]; difficulty: BotDifficulty; seed: number }> = [
      { colors: [0, 2], difficulty: 'easy', seed: 11 },
      { colors: [0, 1, 2], difficulty: 'medium', seed: 22 },
      { colors: [0, 1, 2, 3], difficulty: 'hard', seed: 33 },
      { colors: [0, 1, 2, 3], difficulty: 'easy', seed: 44 },
      { colors: [0, 1, 2, 3], difficulty: 'medium', seed: 55 },
      { colors: [0, 3], difficulty: 'hard', seed: 66 },
    ];
    for (const scenario of scenarios) {
      const { state, actions } = simulate(scenario.colors, scenario.difficulty, seededRng(scenario.seed));
      expect(state.phase).toBe('finished');
      expect(state.rankOrder).toHaveLength(scenario.colors.length);
      expect(new Set(state.rankOrder).size).toBe(scenario.colors.length);
      expect(actions).toBeLessThan(30_000);
      expect(state.events.at(-1)?.type).toBe('game_over');
      // Les pions du vainqueur sont tous arrivés.
      const winner = state.players.find((p) => p.color === state.rankOrder[0])!;
      expect(winner.pawns.every((pawn) => pawn.pos === 56)).toBe(true);
    }
  });
});
