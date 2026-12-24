'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bot, Users } from 'lucide-react';
import { GameView } from '@/components/game/GameView';
import { applyMove, applyRoll, createInitialState, currentPlayer, getLegalMoves } from '@/game/engine';
import { AUTO_MOVE_DELAY_MS, type BotDifficulty, type Color } from '@/game/constants';
import { chooseBotMove } from '@/game/bots';
import type { GameState, PlayerConfig } from '@/game/types';
import { useGameAnimator } from '@/hooks/useGameAnimator';
import { useReducedMotionSetting } from '@/hooks/useReducedMotion';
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

interface LocalMatch {
  setup: LocalGameSetup;
  configs: PlayerConfig[];
  initial: GameState;
}

function buildConfigs(setup: LocalGameSetup): PlayerConfig[] {
  if (setup.mode === 'bot') {
    const colors: Color[] = Array.from({ length: setup.players }, (_, i) => i as Color);
    return colors.map((color, index) => {
      if (index === 0) {
        return { color, name: setup.names[0] || 'Toi', isBot: false };
      }
      return {
        color,
        name: setup.names[index] || BOT_NAMES[index - 1] || `Bot ${index}`,
        isBot: true,
        botDifficulty: setup.difficulty,
      };
    });
  }
  const colors = defaultLocalColors(setup.players);
  return colors.map((color, index) => ({
    color,
    name: setup.names[index] || `Joueur ${index + 1}`,
    isBot: false,
  }));
}

const DIFFICULTY_LABELS: Record<BotDifficulty, string> = {
  easy: 'Facile',
  medium: 'Moyen',
  hard: 'Difficile',
};

export function LocalGame({ mode }: { mode: LocalGameMode }) {
  const router = useRouter();
  const reducedMotion = useReducedMotionSetting();
  const profile = useProfileStore((s) => s.profile);
  const fetchProfile = useProfileStore((s) => s.fetchProfile);

  const placeholder = useMemo(
    () => createInitialState([{ color: 0, name: 'Joueur 1' }, { color: 2, name: 'Joueur 2' }]),
    [],
  );

  const [match, setMatch] = useState<LocalMatch | null>(null);
  const [checked, setChecked] = useState(false);
  const matchRef = useRef<LocalMatch | null>(null);
  const stateRef = useRef<GameState>(placeholder);
  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const scheduleAuto = useCallback((fn: () => void, delay: number) => {
    clearAuto();
    autoTimerRef.current = setTimeout(() => {
      autoTimerRef.current = null;
      fn();
    }, delay);
  }, [clearAuto]);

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
            const result = applyMove(currentState, only.color, only.pawnId);
            stateRef.current = result.state;
            ingest(result.state);
          } catch {
            /* état déjà avancé */
          }
        }, (reducedMotion ? 220 : AUTO_MOVE_DELAY_MS) + quick);
        return;
      }
      if (current.isBot) {
        scheduleAuto(() => botAct(), 560 + quick);
      }
      return;
    }

    if (current.isBot) {
      scheduleAuto(() => botAct(), 620 + quick);
    }
  }

  function botAct(): void {
    const state = stateRef.current;
    const activeMatch = matchRef.current;
    if (!activeMatch || state.phase === 'finished') return;
    const current = currentPlayer(state);
    if (!current.isBot) return;
    try {
      if (state.phase === 'roll') {
        const next = applyRoll(state, randomLocalDice());
        stateRef.current = next;
        ingest(next);
      } else if (state.phase === 'move') {
        const move = chooseBotMove(state, activeMatch.setup.difficulty, Math.random);
        if (!move) return;
        const result = applyMove(state, move.color, move.pawnId);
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
      const initial = createInitialState(configs);
      const nextMatch: LocalMatch = { setup, configs, initial };
      matchRef.current = nextMatch;
      stateRef.current = initial;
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
    if (current.isBot) return;
    try {
      const next = applyRoll(state, randomLocalDice());
      stateRef.current = next;
      ingest(next);
    } catch {
      /* lancer ignoré */
    }
  };

  const handleSelectPawn = (pawnId: number) => {
    if (!matchRef.current || isAnimating || anim) return;
    const state = stateRef.current;
    if (state.phase !== 'move') return;
    const current = currentPlayer(state);
    if (current.isBot) return;
    try {
      const result = applyMove(state, current.color, pawnId);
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
  const humanTurn = current ? !current.isBot : false;
  const interactiveColor: Color | null =
    activeMatch && !anim && !isAnimating && display.phase === 'move' && humanTurn && current ? current.color : null;
  const canRoll = Boolean(activeMatch) && !anim && !isAnimating && display.phase === 'roll' && humanTurn;

  let statusText = '';
  if (activeMatch && display.phase !== 'finished') {
    if (anim?.kind === 'roll') statusText = 'Le dé roule…';
    else if (anim?.kind === 'move') {
      statusText = anim.captures.length > 0 ? 'Capture !' : anim.finished ? 'Pion arrivé !' : 'Le pion avance…';
    } else if (current?.isBot) {
      const legal = display.phase === 'move' ? getLegalMoves(display) : [];
      statusText = display.phase === 'move' && legal.length === 1 ? `${current.name} : coup unique automatique…` : `${current.name} réfléchit…`;
    } else if (display.phase === 'roll') {
      statusText = `À ${current?.name ?? 'toi'} de lancer le dé.`;
    } else if (display.phase === 'move') {
      const legal = getLegalMoves(display);
      statusText =
        legal.length === 1
          ? 'Coup unique : le pion est joué automatiquement…'
          : `Dé ${display.lastRoll ?? ''} — choisis un pion doré.`;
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

  const title = mode === 'bot' ? `Défi ordinateur · ${DIFFICULTY_LABELS[activeMatch.setup.difficulty]}` : `Partie locale · ${activeMatch.setup.players} joueurs`;

  return (
    <GameView
      mode={mode}
      state={display}
      anim={anim}
      players={display.players.map((p, index) => ({
        color: p.color,
        name: p.name,
        isBot: p.isBot,
        isMe: mode === 'bot' && index === 0,
      }))}
      meColor={mode === 'bot' ? 0 : null}
      title={title}
      subtitle={mode === 'bot' ? 'Contre l’ordinateur' : 'Partie locale'}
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

  const preview = useMemo(() => {
    if (mode === 'bot') {
      return Array.from({ length: players }, (_, i) => (i === 0 ? 'Toi' : BOT_NAMES[i - 1] ?? `Bot ${i}`));
    }
    return defaultLocalColors(players).map((_, i) => `Joueur ${i + 1}`);
  }, [mode, players]);

  const start = () => onStart(buildSetup(mode, players, names, difficulty));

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
              preview.map((fallback, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="color-dot" style={{ background: ['#E5383B', '#2DBE60', '#FFC22E', '#2F7DF6'][i] }}>
                    {['◆', '▲', '●', '■'][i]}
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
              {mode === 'bot'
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
