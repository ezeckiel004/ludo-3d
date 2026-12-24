'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Crown,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { GameView, type GamePlayer, type IncomingEmoji } from '@/components/game/GameView';
import { createInitialState, currentPlayer, getLegalMoves, seatSlotOf } from '@/game/engine';
import { COLOR_HEX, COLOR_NAMES, COLOR_SYMBOLS, ONLINE_TURN_MS, type Color } from '@/game/constants';
import type { GameState } from '@/game/types';
import { useGameAnimator } from '@/hooks/useGameAnimator';
import { useReducedMotionSetting } from '@/hooks/useReducedMotion';
import { ApiError, apiFetch, postJson } from '@/lib/api';
import { RULESET_LABELS, isValidRoomCode, type GameSnapshot, type RoomPollResponse, type RoomView } from '@/lib/catalog';
import { sound } from '@/lib/sound';
import { useProfileStore } from '@/store/useProfile';

function messageOf(error: unknown, fallback = 'Une erreur est survenue. Réessaie.'): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function randomPseudo(): string {
  return `Joueur-${Math.floor(1000 + Math.random() * 9000)}`;
}

function LoadingCard({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="min-h-dvh grid place-items-center px-4 py-10">
      <div className="glass w-full max-w-md rounded-[1.8rem] p-6 text-center sm:p-8">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-3xl border border-gold/35 bg-gold/10">
          <Loader2 className="h-7 w-7 animate-spin text-gold" />
        </div>
        <h1 className="mt-4 font-display text-2xl text-gold-gradient sm:text-3xl">{title}</h1>
        <p className="mt-2 text-sm text-ivory/60">{hint}</p>
      </div>
    </div>
  );
}

function ErrorCard({ message, onHome, code }: { message: string; onHome: () => void; code: string }) {
  return (
    <div className="min-h-dvh grid place-items-center px-4 py-10">
      <div className="glass w-full max-w-md rounded-[1.8rem] p-6 text-center sm:p-8">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-3xl border border-ruby/40 bg-ruby/10">
          <WifiOff className="h-7 w-7 text-ruby" />
        </div>
        <p className="kicker mt-4 justify-center text-[0.62rem]">Salon {code}</p>
        <h1 className="mt-2 font-display text-2xl text-ivory sm:text-3xl">Impossible d’entrer dans le salon</h1>
        <p className="mt-2 text-sm leading-relaxed text-ivory/65">{message}</p>
        <button type="button" className="btn btn-gold mt-5 w-full" onClick={onHome}>
          <ArrowLeft className="h-4 w-4" /> Retour à l’accueil
        </button>
      </div>
    </div>
  );
}

function GateCard({
  code,
  busy,
  error,
  onSubmit,
  onHome,
}: {
  code: string;
  busy: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onHome: () => void;
}) {
  const [name, setName] = useState(randomPseudo);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    onSubmit(name.trim() || randomPseudo());
  };
  return (
    <div className="min-h-dvh grid place-items-center px-4 py-10">
      <div className="glass w-full max-w-md rounded-[1.8rem] p-6 sm:p-8">
        <p className="kicker text-[0.62rem]">Invitation · Salon {code}</p>
        <h1 className="mt-2 font-display text-3xl text-gold-gradient">Rejoins la table</h1>
        <p className="mt-2 text-sm leading-relaxed text-ivory/60">
          Choisis un pseudo pour entrer en invité et rejoindre la partie. Aucun e-mail n’est demandé.
        </p>
        <form onSubmit={submit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="room-guest-name" className="mb-1.5 block text-sm font-bold text-ivory/80">
              Ton pseudo
            </label>
            <div className="flex gap-2">
              <input
                id="room-guest-name"
                className="field"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={20}
                minLength={2}
                autoComplete="nickname"
                placeholder="Ex. Lion-482"
                disabled={busy}
              />
              <button
                type="button"
                className="btn btn-ghost shrink-0 px-3"
                title="Pseudo aléatoire"
                aria-label="Tirer un pseudo au hasard"
                onClick={() => setName(randomPseudo())}
                disabled={busy}
              >
                🎲
              </button>
            </div>
          </div>
          {error && (
            <div className="rounded-xl border border-ruby/45 bg-ruby/10 px-3.5 py-2.5 text-sm leading-snug text-[#ffd6d6]" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="btn btn-gold btn-lg w-full" disabled={busy}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
            Entrer et rejoindre le salon
          </button>
          <button type="button" className="btn btn-ghost w-full" onClick={onHome} disabled={busy}>
            <ArrowLeft className="h-4 w-4" /> Retour à l’accueil
          </button>
        </form>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Salon d'attente                                                           */
/* -------------------------------------------------------------------------- */

function Lobby({
  room,
  busy,
  error,
  onStart,
  onLeave,
}: {
  room: RoomView;
  busy: boolean;
  error: string | null;
  onStart: () => void;
  onLeave: () => void;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const shareLink = typeof window !== 'undefined' ? `${window.location.origin}/salon/${room.code}` : `/salon/${room.code}`;

  const copy = async (kind: 'code' | 'link') => {
    const value = kind === 'code' ? room.code : shareLink;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const area = document.createElement('textarea');
        area.value = value;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      sound.play('click');
      setCopied(kind);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(null), 2200);
    } catch {
      setCopied(null);
    }
  };

  const share = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Ludo 3D',
          text: `Rejoins ma partie de Ludo 3D ! Code : ${room.code}`,
          url: shareLink,
        });
        return;
      } catch {
        /* partage annulé */
        return;
      }
    }
    void copy('link');
  };

  const count = room.players.length;
  const missing = Math.max(0, 2 - count);
  const emptySlots = Array.from({ length: Math.max(0, room.maxPlayers - count) }, (_, index) => index);
  const isHost = room.you.isHost;

  return (
    <div className="relative min-h-dvh overflow-hidden px-4 py-5 sm:py-9">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-8 h-72 w-72 rounded-full bg-gold/10 blur-[100px]" />
        <div className="absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-sapphire/12 blur-[110px]" />
      </div>

      <div className="relative mx-auto w-full max-w-3xl">
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>
            <ArrowLeft className="h-4 w-4" /> Quitter
          </button>
          <span className="chip px-3 py-1.5 text-xs">
            <Users className="h-3.5 w-3.5" /> {count} / {room.maxPlayers} joueurs
          </span>
        </div>

        <div className="glass mt-4 rounded-[1.8rem] p-5 sm:p-7">
          <div className="text-center">
            <p className="kicker justify-center text-[0.64rem]">Salon privé · Salle d’attente</p>
            <h1 className="mt-2 font-display text-3xl text-gold-gradient sm:text-4xl">La table se prépare</h1>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ivory/60">
              Partage le code ou le lien à tes amis. L’hôte lance la partie dès que vous êtes au moins 2.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className={`chip px-3 py-1 ${room.rules.mode === 'african' ? 'border-gold/45 text-gold' : ''}`}>
                {RULESET_LABELS[room.rules.mode]}
              </span>
              {room.rules.mode === 'african' && room.rules.captureToFinish && (
                <span className="chip px-3 py-1">Capture → arrivée</span>
              )}
              {room.rules.mode === 'african' && room.rules.blockade && (
                <span className="chip px-3 py-1">Barrages</span>
              )}
              <Link href="/regles" className="font-bold text-gold underline underline-offset-2">
                Voir les règles
              </Link>
            </div>
            {room.rules.mode === 'african' && room.players.length === 2 && room.maxPlayers === 2 && (
              <p className="mx-auto mt-2 max-w-md text-[0.7rem] leading-relaxed text-ivory/50">
                À 2 joueurs, chacun contrôle 2 couleurs opposées : rouge + jaune contre vert + bleu (8 pions par joueur).
              </p>
            )}
          </div>

          <div className="mt-5 rounded-3xl border border-gold/30 bg-gradient-to-br from-gold/12 to-transparent p-4 text-center sm:p-5">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-gold/75">Code du salon</p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <span className="font-mono text-4xl font-black tracking-[0.28em] text-ivory sm:text-5xl" aria-label={`Code ${room.code.split('').join(' ')}`}>
                {room.code}
              </span>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              <button type="button" className="btn btn-gold" onClick={() => void copy('code')}>
                {copied === 'code' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied === 'code' ? 'Code copié !' : 'Copier le code'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void copy('link')}>
                {copied === 'link' ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                {copied === 'link' ? 'Lien copié !' : 'Copier le lien'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void share()}>
                <Sparkles className="h-4 w-4" /> Partager
              </button>
            </div>
            <p className="mt-2 truncate text-[0.68rem] text-ivory/40">{shareLink}</p>
          </div>

          <div className="mt-5">
            <p className="kicker text-[0.62rem]">Joueurs autour du plateau</p>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {room.players.map((player) => (
                <div
                  key={player.userId}
                  className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 ${
                    player.userId === room.you.userId ? 'border-gold/45 bg-gold/10' : 'border-white/10 bg-white/[0.035]'
                  }`}
                >
                  <span className="color-dot !h-10 !w-10 shrink-0 !text-base" style={{ background: COLOR_HEX[player.color] }} aria-hidden>
                    {COLOR_SYMBOLS[player.color]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ivory">
                      {player.name}
                      {player.userId === room.you.userId && <span className="ml-1.5 text-[0.62rem] font-bold uppercase tracking-wider text-gold">Toi</span>}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.68rem] text-ivory/50">
                      <span>{COLOR_NAMES[player.color]}</span>
                      {player.isHost && (
                        <span className="inline-flex items-center gap-1 font-bold text-gold">
                          <Crown className="h-3 w-3" /> Hôte
                        </span>
                      )}
                      <span className={`inline-flex items-center gap-1 ${player.connected ? 'text-emerald' : 'text-ivory/40'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${player.connected ? 'bg-emerald' : 'bg-ivory/30'}`} />
                        {player.connected ? 'En ligne' : 'Absent·e'}
                      </span>
                    </p>
                  </div>
                </div>
              ))}
              {emptySlots.map((slot) => (
                <div key={`empty-${slot}`} className="flex items-center gap-3 rounded-2xl border border-dashed border-white/12 bg-white/[0.015] px-3.5 py-3 text-ivory/35">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-dashed border-white/15">
                    <Loader2 className="h-4 w-4 animate-spin opacity-60" />
                  </span>
                  <p className="text-sm">En attente d’un joueur…</p>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 rounded-2xl border border-white/8 bg-white/[0.025] p-3.5 text-xs leading-relaxed text-ivory/55">
            <p className="flex items-start gap-2">
              <Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" />
              <span>
                En ligne : 30 secondes par tour, puis le coup est joué automatiquement. Après 3 tours manqués, un bot prend le relais jusqu’à ton retour. Les parties en ligne rapportent XP, pièces et succès.
              </span>
            </p>
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-ruby/45 bg-ruby/10 px-3.5 py-2.5 text-sm leading-snug text-[#ffd6d6]" role="alert">
              {error}
            </div>
          )}

          <div className="mt-5">
            {isHost ? (
              <>
                <button type="button" className="btn btn-gold btn-lg w-full" onClick={onStart} disabled={busy || count < 2}>
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />}
                  {busy ? 'Lancement…' : 'Lancer la partie'}
                </button>
                {missing > 0 && (
                  <p className="mt-2 text-center text-xs text-ivory/45">
                    Il manque encore {missing} joueur{missing > 1 ? 's' : ''} pour pouvoir lancer.
                  </p>
                )}
              </>
            ) : (
              <div className="flex items-center justify-center gap-2 rounded-2xl border border-gold/20 bg-gold/[0.07] px-4 py-3.5 text-sm text-ivory/75">
                <Loader2 className="h-4 w-4 animate-spin text-gold" /> En attente du lancement par l’hôte…
              </div>
            )}
            <button type="button" className="btn btn-ghost mt-2 w-full sm:hidden" onClick={() => router.push('/')}>
              <ArrowLeft className="h-4 w-4" /> Accueil
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Client de salon en ligne                                                  */
/* -------------------------------------------------------------------------- */

export function RoomClient({ code: rawCode }: { code: string }) {
  const code = rawCode.trim().toUpperCase();
  const router = useRouter();
  const reducedMotion = useReducedMotionSetting();
  const profile = useProfileStore((s) => s.profile);
  const fetchProfile = useProfileStore((s) => s.fetchProfile);

  const placeholder = useMemo(
    () => createInitialState([{ color: 0, name: 'Joueur 1' }, { color: 1, name: 'Joueur 2' }]),
    [],
  );

  const { display, anim, isAnimating, ingest, reset } = useGameAnimator({
    initial: placeholder,
    reducedMotion,
    onSfx: (name) => sound.play(name),
  });

  const [gate, setGate] = useState(false);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [starting, setStarting] = useState(false);
  const [rematchPending, setRematchPending] = useState(false);
  const [serverOffset, setServerOffset] = useState(0);
  const [emojis, setEmojis] = useState<IncomingEmoji[]>([]);
  const [emojisVersion, setEmojisVersion] = useState(0);

  const mountedRef = useRef(true);
  const roomRef = useRef<RoomView | null>(null);
  const snapRef = useRef<GameSnapshot | null>(null);
  const gameIdRef = useRef<string | null>(null);
  const versionRef = useRef<number>(-1);
  const busyRef = useRef(false);
  const joinedRef = useRef(false);
  const rewardRefreshedRef = useRef<string | null>(null);
  const emojiSeenRef = useRef<Map<string, string>>(new Map());
  const emojiTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const nudgeRef = useRef<() => void>(() => undefined);
  const emojiCountRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const timer of emojiTimersRef.current) clearTimeout(timer);
      emojiTimersRef.current.clear();
    };
  }, []);

  const pushEmojis = useCallback((roomView: RoomView) => {
    const fresh: IncomingEmoji[] = [];
    for (const player of roomView.players) {
      if (!player.emoji || !player.emojiAt) continue;
      if (emojiSeenRef.current.get(player.userId) === player.emojiAt) continue;
      emojiSeenRef.current.set(player.userId, player.emojiAt);
      emojiCountRef.current += 1;
      const id = `${player.userId}-${player.emojiAt}-${emojiCountRef.current}`;
      fresh.push({ id, emoji: player.emoji, name: player.name, color: player.color });
      const timer = setTimeout(() => {
        emojiTimersRef.current.delete(timer);
        if (!mountedRef.current) return;
        setEmojis((prev) => prev.filter((item) => item.id !== id));
      }, 2800);
      emojiTimersRef.current.add(timer);
    }
    if (fresh.length > 0) {
      setEmojis((prev) => [...prev.slice(-4), ...fresh]);
      setEmojisVersion((v) => v + 1);
    }
  }, []);

  const setRoomBoth = useCallback((next: RoomView) => {
    roomRef.current = next;
    if (mountedRef.current) setRoom(next);
  }, []);

  const applySnapshot = useCallback(
    (snap: GameSnapshot) => {
      const previousGameId = gameIdRef.current;
      const isNewGame = previousGameId !== snap.gameId;

      // Un instantané plus ancien ne doit jamais écraser un état plus récent.
      if (!isNewGame && snap.version < versionRef.current) return;

      gameIdRef.current = snap.gameId;
      versionRef.current = snap.version;
      snapRef.current = snap;
      roomRef.current = snap.room;
      if (mountedRef.current) {
        setSnapshot(snap);
        setRoom(snap.room);
        setServerOffset(snap.serverNow - Date.now());
        setBannerError(null);
      }
      pushEmojis(snap.room);

      if (isNewGame) {
        emojiSeenRef.current = new Map();
        rewardRefreshedRef.current = null;
        reset(snap.state);
      } else if (snap.state.nextEventSeq > display.nextEventSeq) {
        // On ingère toujours l'état serveur : l'animateur ignore les séquences déjà vues.
        ingest(snap.state);
      }

      if (snap.room.status === 'finished' && snap.reward && rewardRefreshedRef.current !== snap.gameId) {
        rewardRefreshedRef.current = snap.gameId;
        void fetchProfile();
      }
    },
    // display.nextEventSeq volontairement lu via la valeur courante du rendu ; ingest/reset sont stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fetchProfile, ingest, pushEmojis, reset],
  );

  const applySnapshotRef = useRef(applySnapshot);
  applySnapshotRef.current = applySnapshot;

  const pollOnce = useCallback(async () => {
    const currentSnap = snapRef.current;
    const query =
      currentSnap && currentSnap.gameId
        ? `?since=${currentSnap.version}&gameId=${encodeURIComponent(currentSnap.gameId)}`
        : '';
    try {
      const payload = await apiFetch<RoomPollResponse | null>(`/api/rooms/${encodeURIComponent(code)}${query}`);
      if (!mountedRef.current) return;
      setReconnecting(false);
      if (!payload) return;
      setRoomBoth(payload.room);
      if (payload.snapshot) {
        applySnapshotRef.current(payload.snapshot);
      } else {
        pushEmojis(payload.room);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof ApiError && [400, 401, 403, 404].includes(error.status)) {
        joinedRef.current = false;
        setFatal(error.message);
        return;
      }
      setReconnecting(true);
    }
  }, [code, pushEmojis, setRoomBoth]);

  // Interrogation périodique (~1 s) : coupée quand l'onglet est caché ou la partie finie.
  useEffect(() => {
    if (!joined) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let forceNext = false;

    const schedule = () => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      const delay = roomRef.current?.status === 'playing' ? 1000 : 1250;
      timer = setTimeout(() => void loop(), delay);
    };

    const loop = async () => {
      if (cancelled) return;
      if (document.hidden) {
        schedule();
        return;
      }
      const finished = roomRef.current?.status === 'finished';
      if (finished && !forceNext) {
        schedule();
        return;
      }
      forceNext = false;
      if (!inFlight) {
        inFlight = true;
        try {
          await pollOnce();
        } finally {
          inFlight = false;
        }
      }
      schedule();
    };

    nudgeRef.current = () => {
      forceNext = true;
      if (timer) clearTimeout(timer);
      void loop();
    };

    const onVisibility = () => {
      if (!document.hidden) {
        if (timer) clearTimeout(timer);
        void loop();
      } else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    timer = setTimeout(() => void loop(), 250);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      nudgeRef.current = () => undefined;
    };
  }, [joined, pollOnce]);

  const joinNow = useCallback(async () => {
    const result = await postJson<{ room: RoomView }>(`/api/rooms/${encodeURIComponent(code)}/join`, {});
    roomRef.current = result.room;
    setRoom(result.room);
    joinedRef.current = true;
    setJoined(true);
    setLobbyError(null);
    setFatal(null);
  }, [code]);

  const initialize = useCallback(async () => {
    try {
      const prof = await fetchProfile();
      if (!mountedRef.current) return;
      if (!prof) {
        const status = useProfileStore.getState().status;
        if (status === 'error') {
          setFatal(useProfileStore.getState().error ?? 'Impossible de charger ton profil pour le moment.');
          return;
        }
        setGate(true);
        return;
      }
      await joinNow();
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof ApiError && error.status === 401) {
        setGate(true);
        return;
      }
      setFatal(messageOf(error));
    }
  }, [fetchProfile, joinNow]);

  useEffect(() => {
    if (!isValidRoomCode(code)) {
      setFatal('Code de salon invalide. Un code contient 6 caractères (lettres et chiffres, sans O, 0, I ni 1).');
      return;
    }
    void initialize();
  }, [code, initialize]);

  const submitGate = async (name: string) => {
    setGateBusy(true);
    setGateError(null);
    try {
      await postJson('/api/guest', { name });
      const prof = await fetchProfile();
      if (!prof) throw new Error('Impossible de créer la session invité. Réessaie.');
      await joinNow();
      setGate(false);
    } catch (error) {
      setGateError(messageOf(error));
    } finally {
      setGateBusy(false);
    }
  };

  const handleStart = async () => {
    if (starting) return;
    setStarting(true);
    setLobbyError(null);
    try {
      const result = await postJson<{ snapshot: GameSnapshot }>(`/api/rooms/${encodeURIComponent(code)}/start`, {});
      sound.play('click');
      applySnapshotRef.current(result.snapshot);
      nudgeRef.current();
    } catch (error) {
      setLobbyError(messageOf(error));
    } finally {
      setStarting(false);
    }
  };

  const handleLeave = () => {
    const current = roomRef.current;
    if (current && current.status !== 'finished') {
      void postJson(`/api/rooms/${encodeURIComponent(code)}/leave`, {}).catch(() => undefined);
    }
    router.push('/');
  };

  const handleAction = async (action: { type: 'roll' } | { type: 'move'; pawnId: number; moveId?: string }) => {
    if (busyRef.current) return;
    const snap = snapRef.current;
    if (!snap || snap.room.status !== 'playing') return;
    busyRef.current = true;
    setBusyAction(true);
    setBannerError(null);
    try {
      const result = await postJson<{ snapshot: GameSnapshot }>(`/api/rooms/${encodeURIComponent(code)}/action`, {
        expectedVersion: snap.version,
        action,
      });
      if (!mountedRef.current) return;
      applySnapshotRef.current(result.snapshot);
    } catch (error) {
      if (!mountedRef.current) return;
      const apiError = error instanceof ApiError ? error : null;
      if (apiError && ['VERSION_CONFLICT', 'TIMEOUT', 'NOT_YOUR_TURN', 'GAME_OVER', 'BAD_PHASE', 'BOT_CONTROLLED'].includes(apiError.code)) {
        setBannerError(apiError.message);
        nudgeRef.current();
      } else if (apiError && ['ROOM_NOT_PLAYING', 'ROOM_NOT_FOUND', 'NOT_IN_ROOM'].includes(apiError.code)) {
        setBannerError(apiError.message);
        nudgeRef.current();
      } else {
        setBannerError(messageOf(error, 'Action impossible pour le moment. Réessaie.'));
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handleResume = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyAction(true);
    try {
      const result = await postJson<{ snapshot: GameSnapshot }>(`/api/rooms/${encodeURIComponent(code)}/resume`, {});
      if (!mountedRef.current) return;
      sound.play('click');
      applySnapshotRef.current(result.snapshot);
    } catch (error) {
      if (mountedRef.current) setBannerError(messageOf(error));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyAction(false);
    }
  };

  const handleRematch = async () => {
    if (rematchPending) return;
    setRematchPending(true);
    setBannerError(null);
    try {
      const result = await postJson<{ snapshot: GameSnapshot }>(`/api/rooms/${encodeURIComponent(code)}/rematch`, {});
      if (!mountedRef.current) return;
      sound.play('click');
      applySnapshotRef.current(result.snapshot);
      nudgeRef.current();
    } catch (error) {
      if (mountedRef.current) setBannerError(messageOf(error));
    } finally {
      if (mountedRef.current) setRematchPending(false);
    }
  };

  const handleEmoji = (emoji: string) => {
    void postJson<{ room: RoomView }>(`/api/rooms/${encodeURIComponent(code)}/emoji`, { emoji })
      .then((result) => {
        if (!mountedRef.current) return;
        if (roomRef.current) roomRef.current = { ...roomRef.current, players: result.room.players };
        pushEmojis(result.room);
      })
      .catch(() => undefined);
  };

  const handleRefreshAfterFinish = () => {
    nudgeRef.current();
  };

  /* ----------------------------- Rendu des états ---------------------------- */

  if (fatal) {
    return <ErrorCard message={fatal} code={code} onHome={() => router.push('/')} />;
  }

  if (!joined || !room) {
    if (gate) {
      return <GateCard code={code} busy={gateBusy} error={gateError} onSubmit={submitGate} onHome={() => router.push('/')} />;
    }
    return <LoadingCard title="Connexion au salon" hint={`Ouverture de la table ${code}…`} />;
  }

  if (room.status === 'waiting' && !snapshot) {
    return <Lobby room={room} busy={starting} error={lobbyError} onStart={handleStart} onLeave={handleLeave} />;
  }

  if (!snapshot) {
    return <LoadingCard title="La partie démarre" hint="Le plateau se met en place pour tous les joueurs…" />;
  }

  const activeRoom = room;
  const myColor: Color | null = activeRoom.you.color;
  const meId = activeRoom.you.userId;
  const isHost = activeRoom.you.isHost;
  const myRow = activeRoom.players.find((player) => player.userId === meId) ?? null;
  const mySlot = myRow?.slot ?? null;
  const botControlled = Boolean(myRow?.botControlled) && display.phase !== 'finished';

  const activeState: GameState = display;
  const african = activeState.rules?.mode === 'african';
  const current = activeState.phase === 'finished' ? null : activeState.players[activeState.turn] ?? null;
  const currentRow = current ? activeRoom.players.find((player) => player.color === current.color || player.colors?.includes(current.color)) ?? null : null;
  // En règles africaines à 2 joueurs, un joueur possède 2 couleurs : on compare la place du salon.
  const myTurn = mySlot !== null && current !== null && seatSlotOf(activeState, current.color) === mySlot;
  const controlsLocked = Boolean(anim) || isAnimating || busyAction;
  const canInteract = myTurn && !botControlled && !controlsLocked && activeState.phase !== 'finished';

  const legalMoves = activeState.phase === 'move' ? getLegalMoves(activeState) : [];
  const interactiveColor: Color | null = canInteract && activeState.phase === 'move' ? current?.color ?? null : null;
  const canRoll = canInteract && activeState.phase === 'roll';

  const players: GamePlayer[] = activeState.players.map((enginePlayer) => {
    const slot = seatSlotOf(activeState, enginePlayer.color);
    const row = activeRoom.players.find((player) => player.slot === slot);
    return {
      color: enginePlayer.color,
      name: row?.name ?? enginePlayer.name,
      isMe: row?.userId === meId,
      botControlled: row?.botControlled,
    };
  });

  let statusText = '';
  if (activeState.phase !== 'finished') {
    if (anim?.kind === 'roll') {
      statusText = african ? 'Les dés roulent…' : 'Le dé roule…';
    } else if (anim?.kind === 'move') {
      statusText = anim.captures.length > 0 ? 'Capture !' : anim.finished ? 'Pion arrivé !' : 'Le pion avance…';
    } else if (botControlled) {
      statusText = 'Un bot joue à ta place. Touche « Reprendre ma place » pour reprendre la main.';
    } else if (currentRow?.botControlled) {
      statusText = `${current?.name ?? 'Ce joueur'} est temporairement représenté par un bot…`;
    } else if (myTurn) {
      if (activeState.phase === 'roll') {
        statusText = african ? 'À toi de lancer les deux dés !' : 'À toi de lancer le dé !';
      } else if (legalMoves.length === 1) {
        statusText = 'Coup unique : ton pion est joué automatiquement…';
      } else if (african && activeState.lastPair) {
        statusText = `Dés ${activeState.lastPair[0]} + ${activeState.lastPair[1]} — choisis un coup possible.`;
      } else {
        statusText = `Dé ${activeState.lastRoll ?? activeState.dice ?? ''} — choisis un pion doré.`;
      }
    } else if (current) {
      statusText =
        activeState.phase === 'roll'
          ? african
            ? `À ${current.name} de lancer les dés…`
            : `À ${current.name} de lancer le dé…`
          : `À ${current.name} de déplacer un pion…`;
    }
  }

  return (
    <GameView
      key={`room-${code}`}
      mode="online"
      state={activeState}
      anim={anim}
      players={players}
      meColor={myColor}
      viewColor={myColor}
      title={`Salon ${code}`}
      subtitle={african ? 'Partie en ligne · Règles africaines' : 'Partie en ligne'}
      roomCode={code}
      equipped={profile?.equipped ?? null}
      reward={snapshot.reward}
      turnDeadline={snapshot.room.status === 'finished' ? null : snapshot.turnDeadline}
      serverOffsetMs={serverOffset}
      turnTotalMs={ONLINE_TURN_MS}
      interactiveColor={interactiveColor}
      onSelectPawn={(pawnId, moveId) => void handleAction({ type: 'move', pawnId, moveId })}
      canRoll={canRoll}
      statusText={statusText}
      busy={busyAction}
      botControlled={botControlled}
      onResume={() => void handleResume()}
      onRoll={() => void handleAction({ type: 'roll' })}
      onLeave={handleLeave}
      onRematch={() => void handleRematch()}
      rematchPending={rematchPending}
      onRefresh={handleRefreshAfterFinish}
      onEmoji={handleEmoji}
      emojis={emojis}
      error={bannerError}
      reconnecting={reconnecting && activeState.phase !== 'finished'}
      onRetry={() => {
        setBannerError(null);
        nudgeRef.current();
      }}
      isHost={isHost}
    />
  );
}
