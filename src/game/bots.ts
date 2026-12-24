import { FINISH_POSITION, type BotDifficulty, type Color } from './constants';
import { currentPlayer, getLegalMoves, globalCell, isAfrican, isSafeCell, rulesOf } from './engine';
import type { GameState, LegalMove, PlayerState } from './types';

export type Rng = () => number;

function pick<T>(items: T[], rng: Rng): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!;
}

function findPlayer(state: GameState, color: Color): PlayerState | undefined {
  return state.players.find((player) => player.color === color);
}

/** Nombre de pions adverses qui peuvent atteindre une case avec un dé de 1 à 6. */
function threatsOnCell(state: GameState, color: Color, cell: number): number {
  let threats = 0;
  for (const other of state.players) {
    if (other.color === color) continue;
    for (const pawn of other.pawns) {
      if (pawn.pos < 0 || pawn.pos > 50) continue;
      for (let dice = 1; dice <= 6; dice += 1) {
        const to = pawn.pos + dice;
        if (to > 50) continue; // une capture ne se fait que sur la piste commune
        if (globalCell(other.color, to) === cell) {
          threats += 1;
          break;
        }
      }
    }
  }
  return threats;
}

/** Nombre de pions adverses qui menacent la case actuelle d'un pion. */
function threatsOnPawn(state: GameState, player: PlayerState, pawnId: number): number {
  const pawn = player.pawns[pawnId];
  if (!pawn || pawn.lane != null || pawn.pos < 0 || pawn.pos > 50) return 0;
  const cell = globalCell(player.color, pawn.pos);
  if (cell === null) return 0;
  const african = isAfrican(state);
  // Mode classique : les cases sûres protègent. Règles africaines : capture partout.
  if (!african && isSafeCell(cell)) return 0;
  // Deux pions de même couleur sur une case s'y protègent (en classique).
  const sameCell = player.pawns.filter((candidate) => {
    if (candidate.lane != null || candidate.pos < 0 || candidate.pos > 50) return false;
    return globalCell(player.color, candidate.pos) === cell;
  }).length;
  if (!african && sameCell >= 2) return 0;
  if (african && sameCell >= 2 && rulesOf(state).blockade) return 0;
  return threatsOnCell(state, player.color, cell);
}

export function scoreMove(state: GameState, move: LegalMove, difficulty: BotDifficulty, rng: Rng): number {
  if (difficulty === 'easy') {
    // Facile : uniquement du bruit, avec une petite préférence pour avancer.
    return rng() * 10 + move.to * 0.05;
  }

  const african = isAfrican(state);
  if (move.kind === 'free') {
    // Libérer un pion bloqué dans un couloir adverse est toujours utile.
    return 70 + rng() * 6;
  }

  let score = 0;

  if (move.captures.length > 0) {
    score += 140 * move.captures.length;
    if (difficulty === 'hard') {
      for (const capture of move.captures) {
        const victim = findPlayer(state, capture.color)?.pawns[capture.pawnId];
        if (victim && victim.pos > 40) score += 45; // renvoyer un pion proche du but
      }
    }
  }
  if (move.finished) score += difficulty === 'hard' ? 150 : 110;
  if (move.entered) score += difficulty === 'hard' ? 42 : 50;
  if (move.laneTarget != null) {
    // Règles africaines : entrer dans un couloir adverse capture mais bloque le pion.
    score -= difficulty === 'hard' ? 30 : 15;
  } else if (move.to >= 51 && move.to < FINISH_POSITION) {
    score += 38; // couloir final, à l'abri
  }
  if (move.to === FINISH_POSITION) score += 20;
  if (move.backward) score -= 15; // reculer reste un choix de dernier recours

  // Avancer vers l'arrivée.
  score += move.to * (difficulty === 'hard' ? 0.65 : 0.35);

  const player = currentPlayer(state);
  const destCell = move.to <= 50 ? globalCell(move.color, move.to) : null;
  const destSafe = !african && destCell !== null && isSafeCell(destCell);

  if (destCell !== null && move.laneTarget == null) {
    const sameDest = player.pawns.filter((pawn, index) => {
      if (index === move.pawnId) return false;
      if (pawn.lane != null || pawn.pos < 0 || pawn.pos > 50) return false;
      return globalCell(player.color, pawn.pos) === destCell;
    }).length;
    const protectedDest = sameDest >= 1 && (!african || rulesOf(state).blockade); // ils seront au moins deux sur la case

    if (destSafe) {
      score += difficulty === 'hard' ? 34 : 18;
    } else if (protectedDest) {
      score += difficulty === 'hard' ? 26 : 8;
    } else if (difficulty === 'hard') {
      score -= threatsOnCell(state, player.color, destCell) * 46;
    }

    const leavingThreat = threatsOnPawn(state, player, move.pawnId);
    if (difficulty === 'hard' && movingAwayFromThreat(state, move, destCell) && leavingThreat > 0) {
      score += 28 * leavingThreat;
    }
  }

  if (difficulty === 'hard' && move.entered) {
    // Sortir un pion est moins urgent si un autre pion est déjà menacé et peut s'échapper.
    const threatened = player.pawns.some((pawn, index) => pawn.pos >= 0 && threatsOnPawn(state, player, index) > 0);
    if (threatened) score -= 15;
  }

  score += rng() * (difficulty === 'hard' ? 1.5 : 8);
  return score;
}

function movingAwayFromThreat(state: GameState, move: LegalMove, destCell: number): boolean {
  if (move.from < 0 || move.from > 50 || move.backward) return false;
  const fromCell = globalCell(move.color, move.from);
  return fromCell !== null && fromCell !== destCell;
}

/** Choisit un coup parmi les coups légaux. Renvoie null si aucun coup n'est possible. */
export function chooseBotMove(state: GameState, difficulty: BotDifficulty = 'medium', rng: Rng = Math.random): LegalMove | null {
  const moves = getLegalMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0]!;

  let best = moves[0]!;
  let bestScore = -Infinity;
  for (const move of moves) {
    const score = scoreMove(state, move, difficulty, rng);
    if (score > bestScore) {
      best = move;
      bestScore = score;
    }
  }
  return best;
}

/** Petit générateur déterministe pour les tests. */
export function seededRng(seed: number): Rng {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x1_0000_0000;
  };
}
