import type { BotDifficulty, Color } from './constants';

export type RulesetId = 'classic' | 'african';

/** Règles d'une partie. L'option ne s'applique qu'au mode « Règles africaines ». */
export interface GameRules {
  mode: RulesetId;
  /** Deux pions de même couleur sur une case forment un barrage infranchissable. */
  blockade?: boolean;
}

export const CLASSIC_RULES: GameRules = { mode: 'classic', blockade: false };
export const AFRICAN_DEFAULT_RULES: GameRules = { mode: 'african', blockade: false };

export interface PawnState {
  id: number;
  /** -1 = base, 0..50 = piste, 51..55 = couloir final, 56 = arrivée. */
  pos: number;
  /**
   * Couloir adverse dans lequel le pion est bloqué (règle africaine 9).
   * Absent ou null : le pion est sur la piste, dans sa base, son couloir ou arrivé.
   */
  lane?: Color | null;
  /**
   * Règles africaines : nombre de cases derrière sa case de départ où le pion
   * se trouve (case juste avant le départ, hors parcours). `pos` vaut alors 0.
   * Les autres cases derrière le départ sont des cases de fin de parcours :
   * le pion y est stocké directement avec `pos` (0..50) et `behind` vide.
   */
  behind?: number | null;
  /**
   * Règles africaines : couleur de l'adversaire qui retient ce pion capturé dans sa base.
   * `pos` vaut alors -1 ; le pion ne sort de cette base qu'avec un 6.
   */
  capturedBy?: Color | null;
}

export interface PlayerState {
  color: Color;
  name: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  /** Équipe (règles africaines à 2 joueurs : deux couleurs opposées par joueur). */
  team?: number;
  pawns: PawnState[];
  captures: number;
  pawnsFinished: number;
  pawnsLost: number;
}

export type GamePhase = 'roll' | 'move' | 'finished';

export interface CaptureRef {
  color: Color;
  pawnId: number;
}

export type MoveKind = 'move' | 'free';

export interface LegalMove {
  /** Identifiant stable pour choisir précisément ce coup (dés utilisés, direction, couloir). */
  id: string;
  color: Color;
  pawnId: number;
  from: number;
  to: number;
  /** Progression case par case, de la position de départ à l'arrivée. */
  path: number[];
  captures: CaptureRef[];
  finished: boolean;
  entered: boolean;
  /** Dés consommés : 1 = premier dé, 2 = second dé, 3 = somme des deux (ou double 6 pour libérer). */
  diceMask: number;
  /** 'free' : libère un pion bloqué dans un couloir adverse sur un double 6. */
  kind: MoveKind;
  /** Recul d'une valeur de dé uniquement pour capturer (règle africaine 8). */
  backward: boolean;
  /** Couloir adverse dans lequel le pion entre pour capturer (règle africaine 9). */
  laneTarget: Color | null;
  /** Recul qui franchit la case de départ : le pion reste sur la case derrière son départ. */
  quickCapture?: boolean;
  /** Règles africaines : base adverse où le pion capturé est retenu avant sa récupération. */
  capturedFrom?: Color | null;
  /** Récupération d'un pion retenu : avec un 6, il revient dans sa propre base (reste en base). */
  recovered?: boolean;
}

export type GameEvent =
  | { seq: number; type: 'roll'; color: Color; dice: number; dice2?: number; cancelled?: boolean }
  | {
      seq: number;
      type: 'move';
      color: Color;
      pawnId: number;
      from: number;
      to: number;
      path: number[];
      captures: CaptureRef[];
      finished: boolean;
      entered: boolean;
      diceMask?: number;
      dice2?: number;
      backward?: boolean;
      /** Couloir dont les cases (51..55) servent à dessiner le trajet. */
      lane?: Color | null;
      kind?: MoveKind;
      capturedFrom?: Color | null;
      recovered?: boolean;
    }
  | { seq: number; type: 'capture'; color: Color; pawnId: number; byColor: Color; byPawnId: number }
  | { seq: number; type: 'finish'; color: Color; pawnId: number }
  | { seq: number; type: 'no_move'; color: Color; dice: number; dice2?: number }
  | { seq: number; type: 'triple_six'; color: Color }
  | {
      seq: number;
      type: 'pass';
      fromColor: Color;
      toColor: Color | null;
      reason: 'normal' | 'no_move' | 'triple_six' | 'timeout';
    }
  | { seq: number; type: 'bonus'; color: Color; reason: 'six' | 'capture' | 'finish' | 'double_six' }
  | { seq: number; type: 'game_over'; ranking: Color[] };

/** Événement sans son numéro de séquence (fourni par le moteur). */
export type NewGameEvent = GameEvent extends infer T
  ? T extends { seq: number }
    ? Omit<T, 'seq'>
    : never
  : never;

export interface SeatRef {
  /** Place dans le salon (room_players.slot). */
  slot: number;
  /** Couleur moteur jouée par cette place. */
  color: Color;
}

export interface GameState {
  players: PlayerState[];
  /** Index dans players. */
  turn: number;
  phase: GamePhase;
  dice: number | null;
  lastRoll: number | null;
  /** Nombre de 6 consécutifs depuis le début de la chaîne de lancers (mode classique). */
  sixStreak: number;
  /** Couleurs dans l'ordre d'arrivée (1er, 2e, 3e…). */
  rankOrder: Color[];
  turnNumber: number;
  nextEventSeq: number;
  events: GameEvent[];
  /** Horodatage serveur (ms) avant lequel un coup unique ne doit pas être joué. */
  autoMoveAt?: number | null;
  /** Horodatage serveur (ms) de fin du tour en ligne (30 s). */
  turnDeadline?: number | null;
  /** Règles de la partie (absent = mode classique). */
  rules?: GameRules;
  /** Mode africain : valeurs des dés restant à jouer pour le tour en cours. */
  diceValues?: number[] | null;
  /** Mode africain : paire de dés du lancer actif (null hors lancer actif). */
  dicePair?: [number, number] | null;
  /** Mode africain : dernière paire de dés affichée. */
  lastPair?: [number, number] | null;
  /**
   * Mode africain : pion déjà déplacé avec un seul dé lors du lancer en cours.
   * Il ne peut pas jouer le dé restant (un autre pion doit le jouer).
   */
  singleDiePawn?: number | null;
  /**
   * Mode africain : pion sorti de base avec un 6 lors du lancer en cours.
   * Il peut jouer le dé restant, y compris une capture rapide par derrière.
   */
  exitedPawn?: number | null;
  /** Mode africain à 2 joueurs : correspondance place de salon → couleur moteur. */
  seats?: SeatRef[];
}

export interface PlayerConfig {
  color: Color;
  name?: string;
  isBot?: boolean;
  botDifficulty?: BotDifficulty;
  team?: number;
}

export interface MoveResult {
  state: GameState;
  move: LegalMove;
}

export type GameErrorCode =
  | 'BAD_PHASE'
  | 'NOT_YOUR_TURN'
  | 'BAD_DICE'
  | 'ILLEGAL_MOVE'
  | 'GAME_OVER'
  | 'BAD_CONFIG';

export class GameError extends Error {
  code: GameErrorCode;
  constructor(code: GameErrorCode, message: string) {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}
