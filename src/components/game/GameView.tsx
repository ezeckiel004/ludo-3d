'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Bot,
  Clock,
  Crosshair,
  Dices,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RefreshCw,
  Settings,
  Smile,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { COLOR_HEX, COLOR_NAMES, COLOR_SYMBOLS, ONLINE_TURN_MS, type Color } from '@/game/constants';
import { getLegalMoves } from '@/game/engine';
import type { GameState, LegalMove } from '@/game/types';
import { useGameAnimator } from '@/hooks/useGameAnimator';
import { useReducedMotionSetting } from '@/hooks/useReducedMotion';
import { apiFetch } from '@/lib/api';
import {
  DEFAULT_EQUIPPED,
  QUICK_EMOJIS,
  skinOf,
  type BoardSkin,
  type CosmeticType,
  type DiceSkin,
  type PionSkin,
  type RewardSummary,
} from '@/lib/catalog';
import type { QualityTier } from '@/lib/quality';
import { resolveQuality } from '@/lib/quality';
import { sound, type SfxName } from '@/lib/sound';
import { useSettings, type QualitySetting, type ReduceMotionSetting } from '@/store/useSettings';
import type { SceneAnim } from '@/components/game/anim-types';
import { PodiumOverlay } from '@/components/game/PodiumOverlay';

const LudoScene = dynamic(() => import('@/components/three/LudoScene'), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 grid place-items-center">
      <div className="flex flex-col items-center gap-3 text-ivory/70">
        <Loader2 className="h-7 w-7 animate-spin text-gold" />
        <p className="text-sm">Chargement du plateau 3D…</p>
      </div>
    </div>
  ),
});

export interface GamePlayer {
  color: Color;
  /** Couleurs jouées (2 en règles africaines à 2 joueurs). */
  colors?: Color[];
  name: string;
  isBot?: boolean;
  isMe?: boolean;
  botControlled?: boolean;
}

export interface IncomingEmoji {
  id: string;
  emoji: string;
  name: string;
  color: Color;
}

export interface GameViewProps {
  mode: 'local' | 'bot' | 'online';
  state: GameState;
  anim: SceneAnim;
  players: GamePlayer[];
  meColor: Color | null;
  /** Couleur qui détermine la vue caméra (base du joueur en bas de l'écran). */
  viewColor?: Color | null;
  title: string;
  subtitle?: string;
  roomCode?: string;
  equipped?: Record<CosmeticType, string> | null;
  reward?: RewardSummary | null;
  turnDeadline?: number | null;
  serverOffsetMs?: number;
  turnTotalMs?: number;
  interactiveColor: Color | null;
  onSelectPawn?: (pawnId: number, moveId?: string) => void;
  canRoll: boolean;
  statusText: string;
  busy?: boolean;
  botControlled?: boolean;
  onResume?: () => void;
  /** Mode robot (local) : tous les camps sont joués par des bots, l'utilisateur regarde. */
  robotMode?: boolean;
  onToggleRobotMode?: (on: boolean) => void;
  /** Reprendre le contrôle d'un camp depuis le mode robot. */
  onTakeControl?: (color: Color) => void;
  controlOptions?: Array<{ color: Color; colors: Color[]; name: string }>;
  onRoll: () => void;
  onLeave: () => void;
  onRematch: () => void;
  rematchPending?: boolean;
  onRefresh?: () => void;
  onEmoji?: (emoji: string) => void;
  emojis?: IncomingEmoji[];
  error?: string | null;
  reconnecting?: boolean;
  onRetry?: () => void;
  isHost?: boolean;
}

function SceneFallback() {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <div className="flex flex-col items-center gap-3 text-ivory/70">
        <Loader2 className="h-7 w-7 animate-spin text-gold" />
        <p className="text-sm">Chargement du plateau 3D…</p>
      </div>
    </div>
  );
}

function formatClock(ms: number): string {
  return `${Math.max(0, Math.ceil(ms / 1000))}s`;
}

/** Libellé lisible d'un coup en règles africaines (dés utilisés, direction, capture). */
function moveLabel(move: LegalMove, values: number[]): { action: string; hint: string } {
  let hint = '';
  if (values.length >= 2) {
    if (move.diceMask === 1) hint = `dé ${values[0]}`;
    else if (move.diceMask === 2) hint = `dé ${values[1]}`;
    else hint = `${values[0]} + ${values[1]}`;
  } else if (values.length === 1) {
    hint = `dé ${values[0]}`;
  }
  const steps =
    move.diceMask === 3 && values.length >= 2
      ? values[0]! + values[1]!
      : values.length >= 2
        ? move.diceMask === 1
          ? values[0]!
          : values[1]!
        : (values[0] ?? 0);
  let action: string;
  if (move.kind === 'free') action = 'Libérer le pion bloqué';
  else if (move.quickCapture) action = `Capture rapide · recul de ${steps} — capture`;
  else if (move.backward) action = `Recul de ${steps} — capture`;
  else if (move.laneTarget != null) action = `Couloir ${COLOR_NAMES[move.laneTarget]} — capture`;
  else if (move.recovered) action = 'Récupérer le pion capturé (6) → base';
  else if (move.entered) action = `Sortie de base (${steps})`;
  else if (move.finished) action = `Avancer de ${steps} — arrivée`;
  else action = `Avancer de ${steps}${move.captures.length > 0 ? ' — capture' : ''}`;
  return { action, hint };
}

export function GameView({
  mode,
  state,
  anim,
  players,
  meColor,
  viewColor,
  title,
  subtitle,
  roomCode,
  equipped,
  reward = null,
  turnDeadline = null,
  serverOffsetMs = 0,
  turnTotalMs = ONLINE_TURN_MS,
  interactiveColor,
  onSelectPawn,
  canRoll,
  statusText,
  busy = false,
  botControlled = false,
  onResume,
  robotMode = false,
  onToggleRobotMode,
  onTakeControl,
  controlOptions,
  onRoll,
  onLeave,
  onRematch,
  rematchPending = false,
  onRefresh,
  onEmoji,
  emojis = [],
  error = null,
  reconnecting = false,
  onRetry,
  isHost = true,
}: GameViewProps) {
  const reducedMotion = useReducedMotionSetting();
  const qualitySetting = useSettings((s) => s.quality);
  const soundOn = useSettings((s) => s.sound);
  const setSound = useSettings((s) => s.setSound);
  const cameraFollow = useSettings((s) => s.cameraFollow);
  const setCameraFollow = useSettings((s) => s.setCameraFollow);
  const [downgraded, setDowngraded] = useState<QualityTier | null>(null);
  const [topView, setTopView] = useState(false);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [selectedPawn, setSelectedPawn] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [controlOpen, setControlOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const headerRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const [hudInsets, setHudInsets] = useState({ top: 0, bottom: 0 });

  // Mesure le HUD pour que le plateau se cale toujours entre le haut et le bas, sans jamais être couvert.
  useLayoutEffect(() => {
    const header = headerRef.current;
    const footerEl = footerRef.current;
    const measure = () => {
      const top = header ? header.getBoundingClientRect().height : 0;
      const bottom = footerEl ? footerEl.getBoundingClientRect().height : 0;
      setHudInsets((prev) => (Math.abs(prev.top - top) < 0.5 && Math.abs(prev.bottom - bottom) < 0.5 ? prev : { top, bottom }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (header) observer.observe(header);
    if (footerEl) observer.observe(footerEl);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ready, state.phase]);

  useEffect(() => {
    const timer = setTimeout(() => setReady(true), reducedMotion ? 150 : 650);
    return () => clearTimeout(timer);
  }, [reducedMotion]);

  useEffect(() => {
    setDowngraded(null);
  }, [qualitySetting]);

  useEffect(() => {
    if (state.phase === 'finished') return;
    const timer = setInterval(() => setNow(Date.now()), 220);
    return () => clearInterval(timer);
  }, [state.phase, turnDeadline]);

  // Vibration mobile sur les temps forts.
  useEffect(() => {
    if (!anim || typeof navigator === 'undefined' || !navigator.vibrate) return;
    if (anim.kind === 'roll') navigator.vibrate(18);
    else if (anim.captures.length > 0) navigator.vibrate([25, 40, 70]);
    else if (anim.finished) navigator.vibrate([20, 30, 30]);
  }, [anim]);

  useEffect(() => {
    if (state.phase === 'finished' && typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([35, 50, 35, 50, 90]);
    }
  }, [state.phase]);

  const quality = useMemo(() => resolveQuality(qualitySetting, downgraded), [qualitySetting, downgraded]);

  const handleFps = useCallback(
    (fps: number) => {
      if (qualitySetting !== 'auto' || fps >= 38) return;
      setDowngraded((prev) => {
        if (prev === 'low') return prev;
        if (prev === 'medium') return 'low';
        const base = resolveQuality('auto', null).tier;
        return base === 'high' ? 'medium' : 'low';
      });
    },
    [qualitySetting],
  );

  const skins = useMemo(() => {
    const eq = equipped ?? DEFAULT_EQUIPPED;
    return {
      pionSkin: skinOf(eq, 'pion_skin') as PionSkin,
      diceSkin: skinOf(eq, 'dice_skin') as DiceSkin,
      boardSkin: skinOf(eq, 'board_skin') as BoardSkin,
    };
  }, [equipped]);

  const activeColor = state.phase === 'finished' ? null : (state.players[state.turn]?.color ?? null);
  const cameraColor = viewColor !== undefined ? viewColor : meColor;
  const african = state.rules?.mode === 'african';
  const legalMoves = useMemo<LegalMove[]>(() => {
    if (!african || state.phase !== 'move' || interactiveColor === null || interactiveColor !== activeColor) return [];
    return getLegalMoves(state);
  }, [african, state, interactiveColor, activeColor]);

  useEffect(() => {
    setSelectedPawn(null);
    setControlOpen(false);
  }, [state.nextEventSeq, state.turnNumber, state.phase]);

  useEffect(() => {
    if (!robotMode) setControlOpen(false);
  }, [robotMode]);

  const handlePawnSelect = useCallback(
    (pawnId: number, moveId?: string) => {
      if (!onSelectPawn) return;
      if (moveId) {
        onSelectPawn(pawnId, moveId);
        setSelectedPawn(null);
        return;
      }
      const forPawn = legalMoves.filter((move) => move.pawnId === pawnId);
      if (forPawn.length === 1) {
        onSelectPawn(pawnId, forPawn[0]!.id);
        setSelectedPawn(null);
      } else if (forPawn.length > 1) {
        setSelectedPawn(pawnId);
      } else if (!african) {
        onSelectPawn(pawnId);
      }
    },
    [african, legalMoves, onSelectPawn],
  );

  const remainingMs = turnDeadline ? Math.max(0, Math.min(turnTotalMs, turnDeadline - (now + serverOffsetMs))) : null;
  const timerPct = remainingMs !== null ? (remainingMs / turnTotalMs) * 100 : 0;
  const playerCount = state.players.length;
  const gridCols = playerCount;

  const toggleSound = () => {
    setSound(!soundOn);
    sound.play('click');
  };

  return (
    <div className={`game-shell ${reducedMotion ? 'reduce-motion' : ''}`}>
      <div className="game-canvas">
        <LudoScene
          state={state}
          anim={anim}
          topView={topView}
          viewColor={cameraColor}
          recenterNonce={recenterNonce}
          quality={quality}
          pionSkin={skins.pionSkin}
          diceSkin={skins.diceSkin}
          boardSkin={skins.boardSkin}
          interactiveColor={interactiveColor}
          reducedMotion={reducedMotion}
          onSelectPawn={handlePawnSelect}
          onFps={handleFps}
          hudInsets={hudInsets}
        />
      </div>

      {/* Voile de chargement */}
      <div
        className={`pointer-events-none absolute inset-0 z-[70] grid place-items-center bg-[#0F1530] transition-opacity duration-500 ${
          ready ? 'opacity-0' : 'opacity-100'
        }`}
        aria-hidden={ready}
      >
        <div className="flex flex-col items-center gap-4">
          <div className="relative grid h-20 w-20 place-items-center rounded-3xl border border-gold/40 bg-gradient-to-br from-gold/25 to-transparent">
            <div className="grid grid-cols-2 gap-1.5">
              <span className="h-4 w-4 rounded-full bg-ruby shadow-[inset_0_2px_2px_rgba(255,255,255,.5)]" />
              <span className="h-4 w-4 rounded-full bg-emerald shadow-[inset_0_2px_2px_rgba(255,255,255,.5)]" />
              <span className="h-4 w-4 rounded-full bg-sun shadow-[inset_0_2px_2px_rgba(255,255,255,.5)]" />
              <span className="h-4 w-4 rounded-full bg-sapphire shadow-[inset_0_2px_2px_rgba(255,255,255,.5)]" />
            </div>
          </div>
          <p className="font-display text-2xl text-gold-gradient">Ludo 3D</p>
          <p className="flex items-center gap-2 text-sm text-ivory/60">
            <Loader2 className="h-4 w-4 animate-spin text-gold" /> Préparation du plateau…
          </p>
        </div>
      </div>

      {/* HUD supérieur */}
      <header ref={headerRef} className="hud-top">
        <div className="mx-auto w-full max-w-5xl">
          <div className="flex items-center justify-between gap-2">
            <button type="button" className="icon-btn shrink-0" onClick={onLeave} aria-label="Quitter la partie" title="Quitter la partie">
              <ArrowLeft className="h-4 w-4" />
            </button>

            <div className="min-w-0 flex-1 text-center">
              <p className="kicker hidden text-[0.6rem] sm:block">{subtitle ?? (mode === 'online' ? 'Partie en ligne' : mode === 'bot' ? 'Contre l’ordinateur' : 'Partie locale')}</p>
              <h1 className="truncate font-display text-lg leading-tight text-gold-gradient sm:text-2xl">{title}</h1>
            </div>

            <div className="relative flex shrink-0 items-center gap-1">
              {roomCode && (
                <span className="chip hidden font-mono text-[0.7rem] tracking-widest sm:inline-flex">{roomCode}</span>
              )}
              <button
                type="button"
                className="icon-btn hidden h-10 w-10 sm:inline-flex"
                onClick={() => {
                  setRecenterNonce((v) => v + 1);
                  sound.play('click');
                }}
                aria-label="Recentrer la caméra"
                title="Recentrer la caméra sur ton côté (efface ta vue réglée)"
              >
                <Crosshair className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="icon-btn h-10 w-10"
                onClick={() => {
                  setTopView((v) => !v);
                  sound.play('click');
                }}
                aria-label={topView ? 'Vue inclinée' : 'Vue de dessus'}
                title={topView ? 'Vue inclinée' : 'Vue de dessus, orientée vers toi'}
              >
                {topView ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </button>
              <button type="button" className="icon-btn h-10 w-10" onClick={toggleSound} aria-label={soundOn ? 'Couper les sons' : 'Activer les sons'} title={soundOn ? 'Couper les sons' : 'Activer les sons'}>
                {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                className="icon-btn h-10 w-10"
                onClick={() => {
                  setSettingsOpen((v) => !v);
                  sound.play('click');
                }}
                aria-label="Options de jeu"
                title="Options de jeu"
                aria-expanded={settingsOpen}
              >
                {settingsOpen ? <X className="h-4 w-4" /> : <Settings className="h-4 w-4" />}
              </button>

              {settingsOpen && (
                <div className="glass-deep absolute right-0 top-full z-40 mt-2 w-64 space-y-3 rounded-2xl p-4 text-sm">
                  <p className="kicker text-[0.6rem]">Options</p>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-ivory/75">Sons</span>
                    <input type="checkbox" checked={soundOn} onChange={(e) => setSound(e.target.checked)} className="h-4 w-4 accent-[#F5C451]" />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-ivory/75">Musique de fond</span>
                    <MusicToggle />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-ivory/75">Animations réduites</span>
                    <select className="rounded-lg border border-gold/25 bg-night px-2 py-1 text-xs" value={useSettings.getState().reduceMotion} onChange={(e) => useSettings.getState().setReduceMotion(e.target.value as ReduceMotionSetting)}>
                      <option value="auto">Auto</option>
                      <option value="on">Oui</option>
                      <option value="off">Non</option>
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-ivory/75">Qualité 3D</span>
                    <select className="rounded-lg border border-gold/25 bg-night px-2 py-1 text-xs" value={qualitySetting} onChange={(e) => useSettings.getState().setQuality(e.target.value as QualitySetting)}>
                      <option value="auto">Auto</option>
                      <option value="low">Basse</option>
                      <option value="medium">Moyenne</option>
                      <option value="high">Haute</option>
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-ivory/75">Caméra suit le tour (local)</span>
                    <input
                      type="checkbox"
                      checked={cameraFollow}
                      onChange={(e) => setCameraFollow(e.target.checked)}
                      className="h-4 w-4 accent-[#F5C451]"
                    />
                  </label>
                  {mode !== 'online' && onToggleRobotMode && (
                    <label className="flex items-start justify-between gap-2">
                      <span className="text-ivory/75">
                        Mode robot
                        <span className="block text-[0.68rem] leading-snug text-ivory/45">
                          Les bots jouent tous les pions. Tu regardes, puis tu reprends la main.
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={robotMode}
                        onChange={(e) => onToggleRobotMode(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#F5C451]"
                      />
                    </label>
                  )}
                  <p className="text-[0.68rem] leading-relaxed text-ivory/40">
                    Déplace la caméra avec la souris ou deux doigts sur le plateau : ta vue est gardée pour ce joueur, au tour suivant comme à la prochaine partie.
                  </p>
                  <p className="text-[0.68rem] leading-relaxed text-ivory/40">
                    {quality.tier === 'low' ? 'Qualité basse' : quality.tier === 'medium' ? 'Qualité moyenne' : 'Qualité haute'}
                    {qualitySetting === 'auto' ? ' (automatique)' : ''} · {Math.round(quality.dpr * 100) / 100}x
                  </p>
                  <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
                    <a href="/regles" target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm w-full">
                      <BookOpen className="h-3.5 w-3.5" /> Règles du jeu
                    </a>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm w-full sm:hidden"
                      onClick={() => setRecenterNonce((v) => v + 1)}
                    >
                      <Crosshair className="h-3.5 w-3.5" /> Recentrer la caméra
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="players-grid mt-2" style={{ ['--cols' as string]: gridCols }}>
            {players.map((player, playerIndex) => {
              const chipColors: Color[] = player.colors && player.colors.length > 0 ? player.colors : [player.color];
              const isActive = activeColor !== null && chipColors.includes(activeColor) && state.phase !== 'finished';
              const playerStates = chipColors
                .map((color) => state.players.find((p) => p.color === color))
                .filter((p): p is NonNullable<typeof p> => Boolean(p));
              const pawnsFinished = playerStates.reduce((sum, p) => sum + p.pawnsFinished, 0);
              const totalPawns = Math.max(4, chipColors.length * 4);
              return (
                <div key={`${player.color}-${chipColors.join('-')}-${playerIndex}`} className="player-chip" data-active={isActive}>
                  <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
                    {chipColors.map((color) => (
                      <span
                        key={color}
                        className="color-dot"
                        style={{ background: COLOR_HEX[color], width: chipColors.length > 1 ? '1.35rem' : undefined, height: chipColors.length > 1 ? '1.35rem' : undefined, fontSize: chipColors.length > 1 ? '0.6rem' : undefined }}
                      >
                        {COLOR_SYMBOLS[color]}
                      </span>
                    ))}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.72rem] font-bold leading-tight text-ivory/90 sm:text-xs">
                      {player.name}
                      {player.isMe && <span className="ml-1 text-[0.6rem] font-bold uppercase tracking-wider text-gold">Toi</span>}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1" title={`${pawnsFinished} pion(s) arrivé(s) sur ${totalPawns}`}>
                      {Array.from({ length: totalPawns }, (_, i) => (
                        <span
                          key={i}
                          className="h-1.5 rounded-full"
                          style={{ width: totalPawns > 4 ? '0.55rem' : '0.85rem', background: i < pawnsFinished ? '#F5C451' : 'rgba(255,246,229,0.16)' }}
                        />
                      ))}
                      {(player.isBot || player.botControlled) && (
                        <span className="ml-0.5 inline-flex items-center gap-0.5 text-[0.58rem] font-bold uppercase tracking-wide text-ivory/45">
                          <Bot className="h-3 w-3" /> Bot
                        </span>
                      )}
                    </div>
                  </div>
                  {isActive && remainingMs !== null && (
                    <span className="flex items-center gap-1 self-start rounded-full bg-night/65 px-1.5 py-0.5 text-[0.65rem] font-bold tabular-nums text-gold">
                      <Clock className="h-2.5 w-2.5" /> {formatClock(remainingMs)}
                    </span>
                  )}
                  <span className="sr-only">{chipColors.map((color) => COLOR_NAMES[color]).join(' et ')}</span>
                </div>
              );
            })}
          </div>

          {turnDeadline !== null && remainingMs !== null && state.phase !== 'finished' && (
            <div className="timer-bar mx-auto mt-2 max-w-md" aria-hidden>
              <div
                className="timer-fill"
                style={{
                  width: `${timerPct}%`,
                  background: remainingMs < 8000 ? 'linear-gradient(90deg,#ff6b6b,#ffb347)' : 'linear-gradient(90deg,#f5c451,#ffe9a8)',
                }}
              />
            </div>
          )}
        </div>
      </header>

      {/* Emojis reçus */}
      {emojis.length > 0 && (
        <div className="pointer-events-none absolute left-1/2 top-[24%] z-30 flex -translate-x-1/2 items-end gap-4">
          {emojis.map((item) => (
            <div key={item.id} className="animate-emoji-pop flex flex-col items-center gap-1">
              <span className="text-4xl drop-shadow-[0_6px_16px_rgba(0,0,0,.55)] sm:text-5xl">{item.emoji}</span>
              <span className="rounded-full border border-gold/30 bg-night/80 px-2 py-0.5 text-[0.65rem] font-bold text-ivory/90" style={{ color: COLOR_HEX[item.color] }}>
                {item.name}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Bandeau d'erreur ou de reconnexion */}
      {(error || reconnecting) && (
        <div className="absolute left-1/2 top-[30%] z-40 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2">
          <div className={`flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-sm shadow-2xl backdrop-blur-md ${error ? 'border-ruby/50 bg-[#3a1622]/92 text-ivory' : 'border-gold/35 bg-night/90 text-ivory/85'}`}>
            {error ? <WifiOff className="h-4 w-4 shrink-0 text-ruby" /> : <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gold" />}
            <span className="flex-1 leading-snug">{error ?? 'Connexion instable… nouvelle tentative en cours.'}</span>
            {onRetry && (
              <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={onRetry}>
                <RefreshCw className="h-3 w-3" /> Réessayer
              </button>
            )}
          </div>
        </div>
      )}

      {/* Dock inférieur */}
      {state.phase !== 'finished' && (
        <footer ref={footerRef} className="hud-dock">
          <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-1.5">
            {african && state.phase === 'move' && legalMoves.length > 0 && onSelectPawn && (
              <div className="w-full">
                <p className="mb-1 text-center text-[0.62rem] font-bold uppercase tracking-[0.16em] text-gold/80">
                  <span className="sm:hidden">Coups possibles</span>
                  <span className="hidden sm:inline">Coups possibles · flèche = recul, cadenas = pion bloqué</span>
                </p>
                <div className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:justify-center sm:overflow-visible">
                  {legalMoves.map((move) => {
                    const { action, hint } = moveLabel(move, state.diceValues ?? []);
                    const dimmed = selectedPawn !== null && selectedPawn !== move.pawnId;
                    return (
                      <button
                        key={move.id}
                        type="button"
                        onClick={() => {
                          onSelectPawn(move.pawnId, move.id);
                          setSelectedPawn(null);
                        }}
                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[0.68rem] font-bold transition active:scale-95 ${
                          dimmed ? 'border-white/10 bg-white/[0.03] text-ivory/40' : 'border-gold/55 bg-gold/15 text-ivory shadow-[0_4px_14px_rgba(245,196,81,0.18)]'
                        }`}
                      >
                        <span
                          className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[0.5rem] text-night"
                          style={{ background: COLOR_HEX[move.color] }}
                          aria-hidden
                        >
                          {COLOR_SYMBOLS[move.color]}
                        </span>
                        {move.kind === 'free' ? (
                          <Lock className="h-3 w-3 text-gold" />
                        ) : move.backward ? (
                          <Undo2 className="h-3 w-3 text-gold" />
                        ) : (
                          <ArrowUp className="h-3 w-3 text-gold" />
                        )}
                        <span>
                          Pion {move.pawnId + 1} · {action}
                        </span>
                        {hint && <span className="rounded-full bg-night/65 px-1.5 py-0.5 text-[0.6rem] text-gold">{hint}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="flex w-full items-center justify-center gap-2">
              <div className="glass min-w-0 flex-1 rounded-2xl px-3 py-2 text-center text-xs leading-snug text-ivory/85 sm:max-w-xl sm:text-sm">
                {statusText}
              </div>
              {onEmoji && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    className="icon-btn relative h-11 w-11"
                    onClick={() => setEmojiOpen((v) => !v)}
                    aria-label="Envoyer un emoji"
                    title="Envoyer un emoji"
                  >
                    <Smile className="h-5 w-5 text-gold" />
                  </button>
                  {emojiOpen && (
                    <div className="glass-deep absolute bottom-full right-0 z-40 mb-2 grid grid-cols-4 gap-1 rounded-2xl p-2">
                      {QUICK_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className="grid h-11 w-11 place-items-center rounded-xl text-2xl transition hover:scale-110 hover:bg-gold/15 active:scale-95"
                          onClick={() => {
                            onEmoji(emoji);
                            setEmojiOpen(false);
                          }}
                          aria-label={`Envoyer ${emoji}`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {robotMode && onTakeControl ? (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    className="btn btn-gold shrink-0"
                    onClick={() => {
                      setControlOpen((v) => !v);
                      sound.play('click');
                    }}
                    aria-expanded={controlOpen}
                  >
                    <Bot className="h-4 w-4" /> Prendre le contrôle
                  </button>
                  {controlOpen && (
                    <div className="glass-deep absolute bottom-full right-0 z-40 mb-2 w-64 rounded-2xl p-2 text-sm">
                      <p className="px-2 py-1 text-[0.62rem] font-bold uppercase tracking-[0.16em] text-gold/80">
                        Quel camp jouer ?
                      </p>
                      <div className="space-y-1">
                        {(controlOptions && controlOptions.length > 0
                          ? controlOptions
                          : players.map((p) => ({ color: p.color, colors: [p.color], name: p.name }))
                        ).map((option) => (
                          <button
                            key={option.color}
                            type="button"
                            className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-xs font-bold text-ivory/85 transition hover:bg-gold/15 active:scale-[0.98]"
                            onClick={() => {
                              onTakeControl(option.color);
                              setControlOpen(false);
                            }}
                          >
                            <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
                              {option.colors.map((c) => (
                                <span
                                  key={c}
                                  className="color-dot"
                                  style={{ background: COLOR_HEX[c], width: '1.1rem', height: '1.1rem', fontSize: '0.5rem' }}
                                >
                                  {COLOR_SYMBOLS[c]}
                                </span>
                              ))}
                            </span>
                            <span className="min-w-0 flex-1 truncate">
                              {option.name}
                              <span className="block text-[0.6rem] font-normal text-ivory/45">
                                {option.colors.map((c) => COLOR_NAMES[c]).join(' + ')}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : botControlled && onResume ? (
                <button type="button" className="btn btn-gold shrink-0" onClick={onResume}>
                  <Bot className="h-4 w-4" /> Reprendre ma place
                </button>
              ) : canRoll ? (
                <button type="button" className="dice-button" data-pulse="true" onClick={onRoll} disabled={busy}>
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Dices className="h-5 w-5" />}
                  {african ? 'Lancer les dés' : 'Lancer le dé'}
                </button>
              ) : null}
            </div>
          </div>
        </footer>
      )}

      {/* Écran de fin */}
      {state.phase === 'finished' && (
        <PodiumOverlay
          ranking={state.rankOrder}
          players={players.map((p) => ({ ...p, isMe: p.isMe || p.color === meColor }))}
          reward={mode === 'online' ? reward : null}
          mode={mode}
          meColor={meColor}
          isHost={isHost}
          reducedMotion={reducedMotion}
          pionSkin={skins.pionSkin}
          rematchPending={rematchPending}
          onRematch={onRematch}
          onLeave={onLeave}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
}

function MusicToggle() {
  const musicOn = useSettings((s) => s.music);
  const setMusic = useSettings((s) => s.setMusic);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={musicOn}
      aria-label="Musique de fond"
      onClick={() => {
        setMusic(!musicOn);
        if (!musicOn) sound.play('click');
      }}
      className={`relative h-6 w-11 rounded-full border transition ${musicOn ? 'border-gold/60 bg-gold/70' : 'border-white/15 bg-white/10'}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-ivory shadow transition-all ${musicOn ? 'left-[1.35rem]' : 'left-0.5'}`} />
    </button>
  );
}

export { SceneFallback };
