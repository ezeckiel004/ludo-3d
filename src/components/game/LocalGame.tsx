'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { BookOpen, Bot, Users } from 'lucide-react';
import { GameView } from '@/components/game/GameView';
import { applyMove, applyRoll, createInitialState, currentPlayer, getLegalMoves } from '@/game/engine';
import { AUTO_MOVE_DELAY_MS, COLOR_HEX, COLOR_SYMBOLS, type BotDifficulty, type Color } from '@/game/constants';
import { chooseBotMove } from '@/game/bots';
import type { GameState, PlayerConfig } from '@/game/types';
import { useGameAnimator } from '@/hooks/useGameAnimator';
import { useReducedMotionSetting } from '@/hooks/useReducedMotion';
import { RULESET_LABELS, type RoomRules } from '@/lib/catalog';
import {
  BOT_NAMES,
  buildSetup,
  defaultLocalColors,
  loadSetup,
  randomLocalDice,
  saveSetup,
  type LocalGameMode,
  type LocalGameSetup,
} from '@/lib/local-game';
import { sound } from '@/lib/sound';
import { useProfileStore } from '@/store/useProfile';
import { useSettings } from '@/store/useSettings';

interface LocalMatch {
  setup: LocalGameSetup;
  configs: PlayerConfig[];
  initial: GameState;
}

function buildConfigs(setup: LocalGameSetup): PlayerConfig[] {
  const african = setup.rules.mode === 'african';
  const nameOf = (index: number, fallback: string) => setup.names[index]?.trim() || fallback;

  if (setup.mode === 'bot') {
    if (african && setup.players === 2) {
      // Règle 1 : à 2 joueurs, l'humain joue rouge + jaune contre le bot vert + bleu.
      const human = nameOf(0, 'Toi');
      const bot = BOT_NAMES[0] ?? 'Bot 1';
      return [
        { color: 0, name: human, isBot: false, team: 0 },
        { color: 1, name: bot, isBot: true, botDifficulty: setup.difficulty, team: 1 },
        { color: 2, name: human, isBot: false, team: 0 },
        { color: 3, name: bot, isBot: true, botDifficulty: setup.difficulty, team: 1 },
      ];
    }
    const colors: Color[] = Array.from({ length: setup.players }, (_, i) => i as Color);
    return colors.map((color, index) => {
      if (index === 0) return { color, name: nameOf(0, 'Toi'), isBot: false };
      return {
        color,
        name: nameOf(index, BOT_NAMES[index - 1] ?? `Bot ${index}`),
        isBot: true,
        botDifficulty: setup.difficulty,
      };
    });
  }

  if (african && setup.players === 2) {
    const first = nameOf(0, 'Joueur 1');
    const second = nameOf(1, 'Joueur 2');
    return [
      { color: 0, name: first, isBot: false, team: 0 },
      { color: 1, name: second, isBot: false, team: 1 },
      { color: 2, name: first, isBot: false, team: 0 },
      { color: 3, name: second, isBot: false, team: 1 },
    ];
  }
  const colors = defaultLocalColors(setup.players);
  return colors.map((color, index) => ({
    color,
    name: nameOf(index, `Joueur ${index + 1}`),
    isBot: false,
  }));
}

const DIFFICULTY_LABELS: Record<BotDifficulty, string> = {
  easy: 'Facile',
  medium: 'Moyen',
  hard: 'Difficile',
};

/** Identifiant du camp : l'équipe en règles africaines à 2 joueurs, sinon la couleur. */
function sideKeyOf(state: GameState, color: Color): number {
  const player = state.players.find((p) => p.color === color);
  return player?.team ?? color;
}

/** Le camp de `color` est-il joué par un bot ? */
function sideIsBot(state: GameState, color: Color, allBots: boolean, control: Color | null): boolean {
  if (allBots) return true;
  if (control !== null) return sideKeyOf(state, color) !== sideKeyOf(state, control);
  return state.players.find((p) => p.color === color)?.isBot ?? false;
}

export function LocalGame({ mode }: { mode: LocalGameMode }) {
  const router = useRouter();
  const reducedMotion = useReducedMotionSetting();
  const cameraFollow = useSettings((s) => s.cameraFollow);
  const profile = useProfileStore((s) => s.profile);
  const fetchProfile = useProfileStore((s) => s.fetchProfile);

  const placeholder = useMemo(
    () => createInitialState([{ color: 0, name: 'Joueur 1' }, { color: 2, name: 'Joueur 2' }]),
    [],
  );

  const [match, setMatch] = useState<LocalMatch | null>(null);
  const [checked, setChecked] = useState(false);
  // Mode robot : tous les camps sont joués par des bots, l'utilisateur regarde.
  const [robotAll, setRobotAll] = useState(false);
  // Camp contrôlé par l'utilisateur (couleur de référence) ; null = humains locaux.
  const [controlColor, setControlColor] = useState<Color | null>(mode === 'bot' ? 0 : null);
  const matchRef = useRef<LocalMatch | null>(null);
  const stateRef = useRef<GameState>(placeholder);
  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const robotAllRef = useRef(false);
  const controlColorRef = useRef<Color | null>(mode === 'bot' ? 0 : null);
  const rescheduleRef = useRef<() => void>(() => undefined);

  const botNow = (state: GameState, color: Color) =>
    sideIsBot(state, color, robotAllRef.current, controlColorRef.current);

  const clearAuto = useCallback(() => {
    if (autoTimerRef.current) {
      clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  }, []);

  const { display, anim, isAnimating, ingest, reset } = useGameAnimator({
    initial: placeholder,
    reducedMotion,
    onSettled: (next) => scheduleForState(next),
    onSfx: (name) => sound.play(name),
  });

  useEffect(() => {
    void fetchProfile();
    return () => clearAuto();
  }, [fetchProfile, clearAuto]);

  const scheduleAuto = useCallback(
    (fn: () => void, delay: number) => {
      clearAuto();
      autoTimerRef.current = setTimeout(() => {
        autoTimerRef.current = null;
        fn();
      }, delay);
    },
    [clearAuto],
  );

  function scheduleForState(next: GameState): void {
    if (next.phase === 'finished' || !matchRef.current) return;
    const current = currentPlayer(next);
    const quick = reducedMotion ? 180 : 0;

    if (next.phase === 'move') {
      const legal = getLegalMoves(next);
      if (legal.length === 1) {
        // Règle : un seul coup possible → joué automatiquement après une courte pause.
        scheduleAuto(() => {
          const currentState = stateRef.current;
          if (currentState.phase !== 'move' || currentState.nextEventSeq !== next.nextEventSeq) return;
          const only = getLegalMoves(currentState)[0];
          if (!only) return;
          try {
            const result = applyMove(currentState, only.color, only.pawnId, only.id);
            stateRef.current = result.state;
            ingest(result.state);
          } catch {
            /* état déjà avancé */
          }
        }, (reducedMotion ? 220 : AUTO_MOVE_DELAY_MS) + quick);
        return;
      }
      if (botNow(next, current.color)) {
        scheduleAuto(() => botAct(), 560 + quick);
      }
      return;
    }

    if (botNow(next, current.color)) {
      scheduleAuto(() => botAct(), 620 + quick);
    }
  }

  rescheduleRef.current = () => scheduleForState(stateRef.current);

  /** Active ou coupe le mode robot (visualisateur) puis relance les bots si besoin. */
  const applyRobotMode = (on: boolean) => {
    robotAllRef.current = on;
    setRobotAll(on);
    clearAuto();
    sound.play('click');
    if (!isAnimating && !anim) rescheduleRef.current();
  };

  /** Prend le contrôle d'un camp : ce camp devient humain, les autres restent aux bots. */
  const takeControl = (color: Color) => {
    robotAllRef.current = false;
    controlColorRef.current = color;
    setRobotAll(false);
    setControlColor(color);
    clearAuto();
    sound.play('click');
    if (!isAnimating && !anim) rescheduleRef.current();
  };

  function rollFor(state: GameState): GameState {
    if (state.rules?.mode === 'african') {
      return applyRoll(state, randomLocalDice(), randomLocalDice());
    }
    return applyRoll(state, randomLocalDice());
  }

  function botAct(): void {
    const state = stateRef.current;
    const activeMatch = matchRef.current;
    if (!activeMatch || state.phase === 'finished') return;
    const current = currentPlayer(state);
    if (!botNow(state, current.color)) return;
    try {
      if (state.phase === 'roll') {
        const next = rollFor(state);
        stateRef.current = next;
        ingest(next);
      } else if (state.phase === 'move') {
        const move = chooseBotMove(state, activeMatch.setup.difficulty, Math.random);
        if (!move) return;
        const result = applyMove(state, move.color, move.pawnId, move.id);
        stateRef.current = result.state;
        ingest(result.state);
      }
    } catch {
      /* ne bloque jamais la partie */
    }
  }

  const beginGame = useCallback(
    (setup: LocalGameSetup) => {
      clearAuto();
      const configs = buildConfigs(setup);
      const initial = createInitialState(configs, setup.rules);
      const nextMatch: LocalMatch = { setup, configs, initial };
      matchRef.current = nextMatch;
      stateRef.current = initial;
      robotAllRef.current = false;
      setRobotAll(false);
      const nextControl: Color | null = setup.mode === 'bot' ? 0 : null;
      controlColorRef.current = nextControl;
      setControlColor(nextControl);
      setMatch(nextMatch);
      saveSetup(setup);
      reset(initial);
      scheduleForState(initial);
    },
    [clearAuto, reset], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Au chargement : reprend la configuration enregistrée pour ce mode.
  useEffect(() => {
    if (checked) return;
    const stored = loadSetup();
    if (stored && stored.mode === mode) beginGame(stored);
    setChecked(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, checked]);

  const handleRoll = () => {
    if (!matchRef.current || isAnimating || anim) return;
    const state = stateRef.current;
    if (state.phase !== 'roll') return;
    const current = currentPlayer(state);
    if (botNow(state, current.color)) return;
    try {
      const next = rollFor(state);
      stateRef.current = next;
      ingest(next);
    } catch {
      /* lancer ignoré */
    }
  };

  const handleSelectPawn = (pawnId: number, moveId?: string) => {
    if (!matchRef.current || isAnimating || anim) return;
    const state = stateRef.current;
    if (state.phase !== 'move') return;
    const current = currentPlayer(state);
    if (botNow(state, current.color)) return;
    try {
      const result = applyMove(state, current.color, pawnId, moveId);
      stateRef.current = result.state;
      ingest(result.state);
    } catch {
      /* coup illégal ignoré */
    }
  };

  const handleRematch = () => {
    if (!matchRef.current) return;
    sound.play('click');
    beginGame(matchRef.current.setup);
  };

  const activeMatch = match;
  const current = display.phase === 'finished' ? null : display.players[display.turn] ?? null;
  const currentIsBot = current ? sideIsBot(display, current.color, robotAll, controlColor) : false;
  const humanTurn = current ? !currentIsBot : false;
  const interactiveColor: Color | null =
    activeMatch && !anim && !isAnimating && display.phase === 'move' && humanTurn && current ? current.color : null;
  const canRoll = Boolean(activeMatch) && !anim && !isAnimating && display.phase === 'roll' && humanTurn;

  // Camps proposés quand on reprend le contrôle depuis le mode robot (un par équipe en règles africaines à 2 joueurs).
  const controlOptions = useMemo(() => {
    const groups = new Map<number, { color: Color; colors: Color[]; name: string }>();
    for (const p of display.players) {
      const key = p.team ?? p.color;
      const group = groups.get(key);
      if (group) group.colors.push(p.color);
      else groups.set(key, { color: p.color, colors: [p.color], name: p.name });
    }
    return [...groups.values()];
  }, [display.players]);

  const african = activeMatch?.setup.rules.mode === 'african';
  const activeTurnColor = display.players[display.turn]?.color ?? null;
  // Caméra : vue du camp contrôlé ; en mode robot elle suit le tour ; en local elle suit le tour si l'option est active.
  const viewColor: Color | null = robotAll
    ? activeTurnColor
    : controlColor !== null
      ? controlColor
      : cameraFollow
        ? activeTurnColor
        : null;

  let statusText = '';
  if (activeMatch && display.phase !== 'finished') {
    if (anim?.kind === 'roll') statusText = african ? 'Les dés roulent…' : 'Le dé roule…';
    else if (anim?.kind === 'move') {
      statusText = anim.captures.length > 0 ? 'Capture !' : anim.finished ? 'Pion arrivé !' : 'Le pion avance…';
    } else if (robotAll) {
      statusText = 'Mode robot : les bots jouent. Prends le contrôle quand tu veux.';
    } else if (currentIsBot && current) {
      const legal = display.phase === 'move' ? getLegalMoves(display) : [];
      statusText = display.phase === 'move' && legal.length === 1 ? `${current.name} : coup unique automatique…` : `${current.name} réfléchit…`;
    } else if (display.phase === 'roll') {
      statusText = african ? `À ${current?.name ?? 'toi'} de lancer les deux dés.` : `À ${current?.name ?? 'toi'} de lancer le dé.`;
    } else if (display.phase === 'move') {
      const legal = getLegalMoves(display);
      if (legal.length === 1) {
        statusText = 'Coup unique : le pion est joué automatiquement…';
      } else if (african && display.lastPair) {
        statusText = `Dés ${display.lastPair[0]} + ${display.lastPair[1]} — choisis un coup possible.`;
      } else {
        statusText = `Dé ${display.lastRoll ?? ''} — choisis un pion doré.`;
      }
    }
  }

  if (!activeMatch) {
    if (!checked) {
      return (
        <div className="min-h-dvh grid place-items-center text-sm text-ivory/60">Préparation de la partie…</div>
      );
    }
    return <LocalSetup mode={mode} onStart={beginGame} onBack={() => router.push('/')} />;
  }

  const rulesLabel = RULESET_LABELS[activeMatch.setup.rules.mode];
  const title =
    mode === 'bot'
      ? `Défi ordinateur · ${DIFFICULTY_LABELS[activeMatch.setup.difficulty]}`
      : `Partie locale · ${activeMatch.setup.players} joueurs`;

  return (
    <GameView
      mode={mode}
      state={display}
      anim={anim}
      players={display.players.map((p) => ({
        color: p.color,
        name: p.name,
        isBot: sideIsBot(display, p.color, robotAll, controlColor),
        isMe:
          !robotAll &&
          controlColor !== null &&
          sideKeyOf(display, p.color) === sideKeyOf(display, controlColor),
      }))}
      meColor={robotAll ? null : controlColor}
      robotMode={robotAll}
      onToggleRobotMode={applyRobotMode}
      onTakeControl={takeControl}
      controlOptions={controlOptions}
      viewColor={viewColor}
      title={`${title} · ${rulesLabel}`}
      subtitle={african ? 'Règles africaines' : mode === 'bot' ? 'Contre l’ordinateur' : 'Partie locale'}
      equipped={profile?.equipped ?? null}
      interactiveColor={interactiveColor}
      onSelectPawn={handleSelectPawn}
      canRoll={canRoll}
      statusText={statusText}
      onRoll={handleRoll}
      onLeave={() => router.push('/')}
      onRematch={handleRematch}
      isHost
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Écran de configuration locale / bots                                      */
/* -------------------------------------------------------------------------- */

function RulesPicker({ rules, onChange }: { rules: RoomRules; onChange: (rules: RoomRules) => void }) {
  const african = rules.mode === 'african';
  return (
    <div className="mt-5">
      <p className="mb-2 text-sm font-bold text-ivory/80">Règles de la partie</p>
      <div className="grid grid-cols-2 gap-2">
        {(['classic', 'african'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            className={`btn ${rules.mode === mode ? 'btn-gold' : 'btn-ghost'}`}
            onClick={() => onChange({ ...rules, mode })}
          >
            {mode === 'classic' ? 'Ludo classique' : 'Règles africaines'}
          </button>
        ))}
      </div>
      {african && (
        <div className="mt-3 space-y-2 rounded-2xl border border-gold/20 bg-gold/[0.06] p-3.5 text-sm">
          <p className="flex items-start gap-2 text-xs leading-relaxed text-ivory/65">
            <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
            <span>
              Deux dés, capture partout, recul pour capturer, couloirs adverses. À 2 joueurs, chacun contrôle 2 couleurs opposées
              (rouge + jaune contre vert + bleu).{' '}
              <Link href="/regles" className="font-bold text-gold underline underline-offset-2">
                Lire les règles
              </Link>
            </span>
          </p>
          <label className="flex items-start justify-between gap-3">
            <span className="text-xs leading-snug text-ivory/75">
              Deux pions de même couleur forment un barrage
              <span className="block text-[0.68rem] text-ivory/45">Les adversaires ne peuvent ni passer ni capturer.</span>
            </span>
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#F5C451]"
              checked={rules.blockade}
              onChange={(e) => onChange({ ...rules, blockade: e.target.checked })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

function LocalSetup({
  mode,
  onStart,
  onBack,
}: {
  mode: LocalGameMode;
  onStart: (setup: LocalGameSetup) => void;
  onBack: () => void;
}) {
  const [players, setPlayers] = useState(2);
  const [difficulty, setDifficulty] = useState<BotDifficulty>('medium');
  const [names, setNames] = useState<string[]>(['', '', '', '']);
  const [rules, setRules] = useState<RoomRules>({ mode: 'classic', blockade: false });

  const africanTeams = rules.mode === 'african' && players === 2;
  const preview = useMemo(() => {
    if (africanTeams) {
      const first = mode === 'bot' ? names[0]?.trim() || 'Toi' : `Joueur 1`;
      const second = mode === 'bot' ? BOT_NAMES[0] ?? 'Ada' : 'Joueur 2';
      return [first, second];
    }
    if (mode === 'bot') {
      return Array.from({ length: players }, (_, i) => (i === 0 ? names[0]?.trim() || 'Toi' : BOT_NAMES[i - 1] ?? `Bot ${i}`));
    }
    return defaultLocalColors(players).map((_, i) => `Joueur ${i + 1}`);
  }, [africanTeams, mode, names, players]);

  const start = () => {
    if (mode === 'bot') {
      // En 2 joueurs africains, le bot a son propre nom par défaut.
      onStart(buildSetup(mode, players, [names[0] ?? '', '', '', ''], difficulty, rules));
    } else {
      onStart(buildSetup(mode, players, names, difficulty, rules));
    }
  };

  const previewColors: Color[][] = africanTeams ? [[0, 2], [1, 3]] : preview.map((_, i) => {
    if (mode === 'bot') return [i as Color];
    return [defaultLocalColors(players)[i]!];
  });

  return (
    <div className="min-h-dvh px-4 py-8 sm:py-14">
      <div className="mx-auto w-full max-w-xl">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          ← Retour au menu
        </button>
        <div className="glass mt-4 rounded-[1.6rem] p-5 sm:p-7">
          <p className="kicker">{mode === 'bot' ? 'Contre l’ordinateur' : 'Partie locale'}</p>
          <h1 className="mt-2 font-display text-3xl text-gold-gradient sm:text-4xl">
            {mode === 'bot' ? 'Choisis ton défi' : 'Choisis tes joueurs'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ivory/60">
            {mode === 'bot'
              ? 'Un humain contre 1 à 3 bots. Trois niveaux de difficulté, aucun temps limite.'
              : 'De 2 à 4 joueurs sur le même appareil. Le plateau passe de main en main.'}
          </p>

          <div className="mt-5">
            <p className="mb-2 text-sm font-bold text-ivory/80">{mode === 'bot' ? 'Nombre de joueurs (toi inclus)' : 'Nombre de joueurs'}</p>
            <div className="grid grid-cols-3 gap-2">
              {[2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`btn ${players === n ? 'btn-gold' : 'btn-ghost'}`}
                  onClick={() => setPlayers(n)}
                >
                  {n} joueurs
                </button>
              ))}
            </div>
          </div>

          <RulesPicker rules={rules} onChange={setRules} />

          {mode === 'bot' && (
            <div className="mt-5">
              <p className="mb-2 text-sm font-bold text-ivory/80">Difficulté des bots</p>
              <div className="grid grid-cols-3 gap-2">
                {(['easy', 'medium', 'hard'] as BotDifficulty[]).map((d) => (
                  <button key={d} type="button" className={`btn ${difficulty === d ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setDifficulty(d)}>
                    {DIFFICULTY_LABELS[d]}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5 space-y-2">
            <p className="text-sm font-bold text-ivory/80">{mode === 'bot' ? 'Ton pseudo' : 'Pseudos (facultatif)'}</p>
            {mode === 'local' ? (
              (africanTeams ? preview : preview).map((fallback, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="flex shrink-0 items-center gap-1">
                    {previewColors[i]!.map((color) => (
                      <span key={color} className="color-dot" style={{ background: COLOR_HEX[color] }} title={['Rubis', 'Émeraude', 'Soleil', 'Saphir'][color]}>
                        {COLOR_SYMBOLS[color]}
                      </span>
                    ))}
                  </span>
                  <input
                    className="field"
                    maxLength={20}
                    placeholder={fallback}
                    value={names[i] ?? ''}
                    onChange={(e) => setNames((prev) => prev.map((v, idx) => (idx === i ? e.target.value : v)))}
                  />
                </div>
              ))
            ) : (
              <input
                className="field"
                maxLength={20}
                placeholder="Toi"
                value={names[0] ?? ''}
                onChange={(e) => setNames((prev) => [e.target.value, ...prev.slice(1)])}
              />
            )}
          </div>

          <div className="mt-5 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-xs text-ivory/60">
            {mode === 'bot' ? <Bot className="h-5 w-5 shrink-0 text-gold" /> : <Users className="h-5 w-5 shrink-0 text-gold" />}
            <span>
              {africanTeams
                ? mode === 'bot'
                  ? `${preview[0]} (Rubis + Soleil) contre ${preview[1]} (Émeraude + Saphir).`
                  : `${preview[0]} (Rubis + Soleil) contre ${preview[1]} (Émeraude + Saphir).`
                : mode === 'bot'
                  ? `Toi (Rubis) contre ${preview.slice(1).join(', ') || 'un bot'}.`
                  : preview.join(' · ')}
            </span>
          </div>

          <button type="button" className="btn btn-gold btn-lg mt-6 w-full" onClick={start}>
            Commencer la partie
          </button>
        </div>
      </div>
    </div>
  );
}
