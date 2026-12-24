'use client';

import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  Check,
  Coins,
  Copy,
  Crown,
  Flame,
  Gift,
  Loader2,
  Lock,
  LogIn,
  Settings,
  ShoppingBag,
  Sparkles,
  Target,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import { ApiError, apiFetch, postJson } from '@/lib/api';
import {
  ACHIEVEMENTS,
  COSMETIC_TYPE_LABELS,
  QUICK_EMOJIS,
  getAchievement,
  getCosmetic,
  isValidRoomCode,
  type CosmeticDef,
  type CosmeticType,
  type LeaderboardEntry,
  type ProfileData,
  type RoomRules,
} from '@/lib/catalog';
import { COLOR_HEX, COLOR_SYMBOLS, type BotDifficulty, type Color } from '@/game/constants';
import { formatNumber } from '@/lib/format';
import { BOT_NAMES, buildSetup, defaultLocalColors, type LocalGameMode, type LocalGameSetup } from '@/lib/local-game';
import { sound } from '@/lib/sound';
import { useSettings, type QualitySetting, type ReduceMotionSetting } from '@/store/useSettings';
import { usePwaInstall } from '@/components/PwaRegister';
import { useProfileStore } from '@/store/useProfile';

export function errorMessage(error: unknown, fallback = 'Une erreur est survenue. Réessaie.'): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function frenchAuthError(error: unknown): string {
  const message = errorMessage(error, 'Connexion impossible.');
  const lower = message.toLowerCase();
  if (lower.includes('already exists') || lower.includes('user already')) return 'Un compte existe déjà avec cet e-mail.';
  if (lower.includes('invalid email or password') || lower.includes('invalid password')) return 'E-mail ou mot de passe incorrect.';
  if (lower.includes('password too short') || lower.includes('password')) return 'Le mot de passe doit contenir au moins 8 caractères.';
  if (lower.includes('invalid email')) return 'Adresse e-mail invalide.';
  return message;
}

/* -------------------------------------------------------------------------- */
/*  Coquille de modale                                                         */
/* -------------------------------------------------------------------------- */

export function ModalShell({
  title,
  kicker,
  icon,
  onClose,
  children,
  maxWidth = 620,
}: {
  title: string;
  kicker?: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: number;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <motion.div
        initial={{ opacity: 0, y: 22, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.22, 0.8, 0.24, 1] }}
        className="modal-card glass-deep scroll-thin"
        style={{ maxWidth }}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {kicker && <p className="kicker flex items-center gap-2 text-[0.62rem]">{icon}{kicker}</p>}
            <h2 className="mt-1.5 font-display text-2xl leading-tight text-ivory sm:text-3xl">{title}</h2>
          </div>
          <button type="button" className="icon-btn h-10 w-10 shrink-0" onClick={onClose} aria-label="Fermer">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </motion.div>
    </div>
  );
}

function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-xl border border-ruby/45 bg-ruby/10 px-3.5 py-2.5 text-sm leading-snug text-[#ffd6d6]" role="alert">
      {message}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Invité et compte                                                           */
/* -------------------------------------------------------------------------- */

export function GuestModal({
  onClose,
  onSuccess,
  onOpenAccount,
}: {
  onClose: () => void;
  onSuccess: () => void;
  onOpenAccount: () => void;
}) {
  const fetchProfile = useProfileStore((s) => s.fetchProfile);
  const [name, setName] = useState(() => `Joueur-${Math.floor(1000 + Math.random() * 9000)}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await postJson('/api/guest', { name: name.trim() || undefined });
      await fetchProfile();
      sound.play('click');
      onSuccess();
    } catch (err) {
      setError(errorMessage(err, 'Impossible de créer la session invité.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Bienvenue autour du plateau" kicker="Accès rapide" icon={<Sparkles className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={520}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm leading-relaxed text-ivory/65">
          Choisis un pseudo et entre en un clic. Aucun e-mail, aucun mot de passe. Ta progression est gardée sur cet appareil ; crée un compte plus tard pour la retrouver partout.
        </p>
        <div>
          <label htmlFor="guest-name" className="mb-1.5 block text-sm font-bold text-ivory/80">
            Ton pseudo
          </label>
          <div className="flex gap-2">
            <input
              id="guest-name"
              className="field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={20}
              minLength={2}
              placeholder="Ex. Lion-482"
              autoComplete="nickname"
              autoFocus
            />
            <button
              type="button"
              className="btn btn-ghost shrink-0 px-3"
              title="Pseudo aléatoire"
              aria-label="Tirer un pseudo au hasard"
              onClick={() => setName(`Joueur-${Math.floor(1000 + Math.random() * 9000)}`)}
            >
              🎲
            </button>
          </div>
        </div>
        <ErrorBanner message={error} />
        <button type="submit" className="btn btn-gold btn-lg w-full" disabled={busy}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
          Entrer en invité
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ivory/50">
          <button type="button" className="inline-flex items-center gap-1.5 font-bold text-gold underline-offset-4 hover:underline" onClick={onOpenAccount}>
            <User className="h-3.5 w-3.5" /> J’ai déjà un compte / Créer un compte
          </button>
          <button type="button" className="underline-offset-4 hover:underline" onClick={onClose}>
            Plus tard
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function AccountModal({
  profile,
  onClose,
  onSuccess,
  onSignOut,
}: {
  profile: ProfileData | null;
  onClose: () => void;
  onSuccess: () => void;
  onSignOut: () => void;
}) {
  const fetchProfile = useProfileStore((s) => s.fetchProfile);
  const [tab, setTab] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!email.includes('@')) return setError('Adresse e-mail invalide.');
    if (password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères.');
    if (tab === 'signup' && name.trim().length < 2) return setError('Choisis un pseudo d’au moins 2 caractères.');
    setBusy(true);
    try {
      if (tab === 'signup') {
        await postJson('/api/auth/sign-up/email', { name: name.trim(), email: email.trim(), password });
      } else {
        await postJson('/api/auth/sign-in/email', { email: email.trim(), password });
      }
      try {
        await postJson('/api/auth/claim-guest', {});
      } catch {
        /* la fusion de l'invité est un bonus : la connexion reste valide */
      }
      await fetchProfile();
      sound.play('coin');
      onSuccess();
    } catch (err) {
      setError(frenchAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await postJson('/api/auth/sign-out', {});
      await fetchProfile();
      onSignOut();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (profile && !profile.user.isGuest) {
    return (
      <ModalShell title="Mon compte" kicker="Progression synchronisée" icon={<User className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={480}>
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl border border-gold/20 bg-white/[0.035] p-4">
            <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-gold to-[#b17e25] font-display text-xl font-bold text-night">
              {profile.user.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate font-bold text-ivory">{profile.user.name}</p>
              <p className="truncate text-xs text-ivory/55">{profile.user.email}</p>
              <p className="mt-0.5 text-xs text-gold">
                Niveau {profile.progress.level} · {formatNumber(profile.stats.xp)} XP · {formatNumber(profile.stats.coins)} pièces
              </p>
            </div>
          </div>
          <p className="text-sm leading-relaxed text-ivory/60">
            Ta progression, tes cosmétiques et tes succès sont liés à ce compte. Connecte-toi sur un autre appareil pour les retrouver.
          </p>
          <ErrorBanner message={error} />
          <button type="button" className="btn btn-ruby w-full" onClick={signOut} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4 rotate-180" />}
            Se déconnecter
          </button>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell title="Garde ta progression" kicker="Compte facultatif" icon={<User className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={500}>
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-night/40 p-1">
        {(['signin', 'signup'] as const).map((item) => (
          <button
            key={item}
            type="button"
            className={`rounded-xl px-3 py-2 text-sm font-bold transition ${tab === item ? 'bg-gold text-night shadow' : 'text-ivory/60 hover:text-ivory'}`}
            onClick={() => {
              setTab(item);
              setError(null);
            }}
          >
            {item === 'signin' ? 'Se connecter' : 'Créer un compte'}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-3">
        {tab === 'signup' && (
          <div>
            <label className="mb-1.5 block text-sm font-bold text-ivory/80" htmlFor="account-name">
              Pseudo
            </label>
            <input id="account-name" className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoComplete="nickname" placeholder="Ton pseudo" />
          </div>
        )}
        <div>
          <label className="mb-1.5 block text-sm font-bold text-ivory/80" htmlFor="account-email">
            E-mail
          </label>
          <input id="account-email" type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="toi@exemple.fr" required />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-bold text-ivory/80" htmlFor="account-password">
            Mot de passe
          </label>
          <input
            id="account-password"
            type="password"
            className="field"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
            placeholder="8 caractères minimum"
            minLength={8}
            required
          />
        </div>
        <ErrorBanner message={error} />
        <button type="submit" className="btn btn-gold w-full" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : tab === 'signin' ? <LogIn className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
          {tab === 'signin' ? 'Se connecter' : 'Créer mon compte'}
        </button>
        <p className="text-center text-xs leading-relaxed text-ivory/45">
          Si tu jouais en invité sur cet appareil, ta progression est fusionnée automatiquement avec ton compte.
        </p>
      </form>
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Réglages                                                                   */
/* -------------------------------------------------------------------------- */

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { sound: soundOn, music, quality, reduceMotion, setSound, setMusic, setQuality, setReduceMotion } = useSettings();
  const { canInstall, install } = usePwaInstall();
  const selectClass = 'rounded-xl border border-gold/25 bg-night px-2.5 py-2 text-sm text-ivory';

  return (
    <ModalShell title="Réglages" kicker="Confort et performance" icon={<Settings className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={480}>
      <div className="space-y-3.5 text-sm">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-3">
          <span>
            <span className="block font-bold text-ivory/90">Sons du jeu</span>
            <span className="text-xs text-ivory/50">Dé, pas, captures, victoire.</span>
          </span>
          <input type="checkbox" checked={soundOn} onChange={(e) => setSound(e.target.checked)} className="h-5 w-5 accent-[#F5C451]" />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-3">
          <span>
            <span className="block font-bold text-ivory/90">Musique de fond</span>
            <span className="text-xs text-ivory/50">Mélodie douce générée en direct.</span>
          </span>
          <input type="checkbox" checked={music} onChange={(e) => setMusic(e.target.checked)} className="h-5 w-5 accent-[#F5C451]" />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-3">
          <span>
            <span className="block font-bold text-ivory/90">Animations réduites</span>
            <span className="text-xs text-ivory/50">Respecte aussi le réglage de ton appareil.</span>
          </span>
          <select className={selectClass} value={reduceMotion} onChange={(e) => setReduceMotion(e.target.value as ReduceMotionSetting)}>
            <option value="auto">Auto</option>
            <option value="on">Oui</option>
            <option value="off">Non</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-3">
          <span>
            <span className="block font-bold text-ivory/90">Qualité 3D</span>
            <span className="text-xs text-ivory/50">Auto baisse les effets si les images ralentissent.</span>
          </span>
          <select className={selectClass} value={quality} onChange={(e) => setQuality(e.target.value as QualitySetting)}>
            <option value="auto">Auto</option>
            <option value="low">Basse</option>
            <option value="medium">Moyenne</option>
            <option value="high">Haute</option>
          </select>
        </label>
        {canInstall && (
          <button
            type="button"
            className="btn btn-ghost w-full"
            onClick={() => {
              void install();
            }}
          >
            <Sparkles className="h-4 w-4" /> Installer l’application
          </button>
        )}
      </div>
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Salons en ligne                                                            */
/* -------------------------------------------------------------------------- */

/** Choix des règles (classique ou africaines + options de salon). */
function RulesFields({ rules, onChange }: { rules: RoomRules; onChange: (rules: RoomRules) => void }) {
  const african = rules.mode === 'african';
  return (
    <div>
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
        <div className="mt-2.5 space-y-2 rounded-2xl border border-gold/20 bg-gold/[0.06] p-3 text-sm">
          <p className="text-[0.7rem] leading-relaxed text-ivory/60">
            Deux dés, capture partout, recul pour capturer, couloirs adverses. À 2 joueurs, chacun contrôle 2 couleurs opposées.{' '}
            <Link href="/regles" className="font-bold text-gold underline underline-offset-2">
              Lire les règles
            </Link>
          </p>
          <label className="flex items-start justify-between gap-3">
            <span className="text-xs leading-snug text-ivory/75">Le pion qui capture file à l’arrivée</span>
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-[#F5C451]"
              checked={rules.captureToFinish}
              onChange={(e) => onChange({ ...rules, captureToFinish: e.target.checked })}
            />
          </label>
          <label className="flex items-start justify-between gap-3">
            <span className="text-xs leading-snug text-ivory/75">Deux pions de même couleur forment un barrage</span>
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

export function OnlineModal({ onClose, onJoined }: { onClose: () => void; onJoined: (code: string) => void }) {
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [rules, setRules] = useState<RoomRules>({ mode: 'classic', captureToFinish: false, blockade: false });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await postJson<{ code: string }>('/api/rooms', { maxPlayers, rules });
      sound.play('click');
      onJoined(result.code);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const join = async (event: FormEvent) => {
    event.preventDefault();
    const clean = code.trim().toUpperCase();
    if (!isValidRoomCode(clean)) {
      setError('Un code de salon contient 6 caractères (lettres et chiffres, sans O, 0, I ni 1).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postJson(`/api/rooms/${clean}/join`, {});
      sound.play('click');
      onJoined(clean);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Jouer en ligne" kicker="Salon privé" icon={<Users className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={500}>
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-night/40 p-1">
        {(['create', 'join'] as const).map((item) => (
          <button
            key={item}
            type="button"
            className={`rounded-xl px-3 py-2 text-sm font-bold transition ${tab === item ? 'bg-gold text-night shadow' : 'text-ivory/60 hover:text-ivory'}`}
            onClick={() => {
              setTab(item);
              setError(null);
            }}
          >
            {item === 'create' ? 'Créer un salon' : 'Rejoindre'}
          </button>
        ))}
      </div>

      {tab === 'create' ? (
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-bold text-ivory/80">Places disponibles</p>
            <div className="grid grid-cols-3 gap-2">
              {[2, 3, 4].map((n) => (
                <button key={n} type="button" className={`btn ${maxPlayers === n ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setMaxPlayers(n)}>
                  {n} joueurs
                </button>
              ))}
            </div>
          </div>
          <RulesFields rules={rules} onChange={setRules} />
          <p className="text-sm leading-relaxed text-ivory/60">
            Tu deviens l’hôte. Partage le code à 6 caractères ou le lien du salon. Tu peux lancer la partie dès que vous êtes 2.
          </p>
          <ErrorBanner message={error} />
          <button type="button" className="btn btn-gold btn-lg w-full" onClick={create} disabled={busy}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Crown className="h-5 w-5" />}
            Créer le salon
          </button>
        </div>
      ) : (
        <form onSubmit={join} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-bold text-ivory/80" htmlFor="join-code">
              Code du salon
            </label>
            <input
              id="join-code"
              className="field text-center font-mono text-xl uppercase tracking-[0.35em]"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="ABC234"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              inputMode="text"
            />
          </div>
          <ErrorBanner message={error} />
          <button type="submit" className="btn btn-gold btn-lg w-full" disabled={busy || code.length !== 6}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowRight className="h-5 w-5" />}
            Rejoindre le salon
          </button>
        </form>
      )}
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Configuration locale / bots                                                */
/* -------------------------------------------------------------------------- */

export function SoloModal({
  mode,
  onClose,
  onStart,
}: {
  mode: LocalGameMode;
  onClose: () => void;
  onStart: (setup: LocalGameSetup) => void;
}) {
  const [players, setPlayers] = useState(2);
  const [difficulty, setDifficulty] = useState<BotDifficulty>('medium');
  const [pseudo, setPseudo] = useState('Toi');
  const [rules, setRules] = useState<RoomRules>({ mode: 'classic', captureToFinish: false, blockade: false });

  const africanTeams = rules.mode === 'african' && players === 2;
  const colors: Color[] = africanTeams
    ? [0, 1]
    : mode === 'bot'
      ? Array.from({ length: players }, (_, i) => i as Color)
      : defaultLocalColors(players);
  const names = africanTeams
    ? mode === 'bot'
      ? [pseudo.trim() || 'Toi', BOT_NAMES[0] ?? 'Ada']
      : ['Joueur 1', 'Joueur 2']
    : mode === 'bot'
      ? Array.from({ length: players }, (_, i) => (i === 0 ? pseudo.trim() || 'Toi' : BOT_NAMES[i - 1] ?? `Bot ${i}`))
      : colors.map((_, i) => `Joueur ${i + 1}`);

  const start = () => {
    sound.play('click');
    onStart(buildSetup(mode, players, mode === 'bot' ? [pseudo] : [], difficulty, rules));
  };

  return (
    <ModalShell
      title={mode === 'bot' ? 'Défi contre l’ordinateur' : 'Partie locale'}
      kicker={mode === 'bot' ? '1 humain + 1 à 3 bots' : '2 à 4 joueurs, un seul appareil'}
      icon={mode === 'bot' ? <Bot className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />}
      onClose={onClose}
      maxWidth={500}
    >
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-sm font-bold text-ivory/80">{mode === 'bot' ? 'Nombre de joueurs (toi inclus)' : 'Nombre de joueurs'}</p>
          <div className="grid grid-cols-3 gap-2">
            {[2, 3, 4].map((n) => (
              <button key={n} type="button" className={`btn ${players === n ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setPlayers(n)}>
                {n}
              </button>
            ))}
          </div>
        </div>

        {mode === 'bot' && (
          <>
            <div>
              <p className="mb-2 text-sm font-bold text-ivory/80">Difficulté</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['easy', 'Facile'],
                    ['medium', 'Moyen'],
                    ['hard', 'Difficile'],
                  ] as Array<[BotDifficulty, string]>
                ).map(([id, label]) => (
                  <button key={id} type="button" className={`btn ${difficulty === id ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setDifficulty(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-ivory/80" htmlFor="bot-pseudo">
                Ton pseudo
              </label>
              <input id="bot-pseudo" className="field" value={pseudo} onChange={(e) => setPseudo(e.target.value)} maxLength={20} placeholder="Toi" />
            </div>
          </>
        )}

        <RulesFields rules={rules} onChange={setRules} />

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ivory/45">Ordre de jeu</p>
          <div className="flex flex-wrap gap-2">
            {names.map((name, index) => {
              const chipColors: Color[] = africanTeams ? (index === 0 ? [0, 2] : [1, 3]) : [colors[index]!];
              return (
                <span key={index} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-night/50 px-2.5 py-1 text-xs text-ivory/80">
                  <span className="flex items-center gap-0.5">
                    {chipColors.map((color) => (
                      <span key={color} className="color-dot !h-5 !w-5 !text-[0.6rem]" style={{ background: COLOR_HEX[color] }}>
                        {COLOR_SYMBOLS[color]}
                      </span>
                    ))}
                  </span>
                  {name}
                </span>
              );
            })}
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-ivory/45">
            {mode === 'bot' ? 'Les bots jouent automatiquement après un court instant.' : 'Le plateau passe de main en main. Les récompenses en ligne ne s’appliquent pas ici.'}
          </p>
        </div>

        <button type="button" className="btn btn-gold btn-lg w-full" onClick={start}>
          Commencer la partie
        </button>
      </div>
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Récompense quotidienne                                                     */
/* -------------------------------------------------------------------------- */

export function DailyModal({
  profile,
  onClose,
  onRefresh,
}: {
  profile: ProfileData;
  onClose: () => void;
  onRefresh: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ coins: number; streak: number; newAchievements: string[] } | null>(null);
  const { daily, stats } = profile;
  const day = result?.streak ?? daily.nextStreak;

  const claim = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await postJson<{ coins: number; streak: number; newAchievements: string[] }>('/api/daily', {});
      setResult(res);
      await onRefresh();
      sound.play('coin');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Récompense quotidienne" kicker="Série de connexions" icon={<Gift className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={540}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-gold/25 bg-gold/10 p-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-gold/80">Série actuelle</p>
            <p className="mt-1 flex items-center gap-2 font-display text-3xl text-ivory">
              <Flame className="h-7 w-7 text-[#ff9a3c]" /> {stats.currentStreak} jour{stats.currentStreak > 1 ? 's' : ''}
            </p>
            <p className="mt-1 text-xs text-ivory/50">Meilleure série : {stats.bestStreak} jour{stats.bestStreak > 1 ? 's' : ''}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-ivory/50">Prochaine récompense</p>
            <p className="mt-1 flex items-center justify-end gap-1.5 text-2xl font-bold text-gold">
              <Coins className="h-5 w-5" /> +{daily.rewardCoins}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 7 }, (_, i) => {
            const d = i + 1;
            const active = d <= Math.min(day, 7);
            return (
              <div
                key={d}
                className={`rounded-xl border px-1 py-2 text-center ${
                  active ? 'border-gold/55 bg-gold/15 text-gold' : 'border-white/8 bg-white/[0.025] text-ivory/35'
                }`}
              >
                <p className="text-[0.6rem] font-bold uppercase tracking-wide">J{d}</p>
                <p className="mt-1 text-[0.68rem] font-bold">{40 + (d - 1) * 15}</p>
              </div>
            );
          })}
        </div>

        {result ? (
          <div className="rounded-2xl border border-emerald/40 bg-emerald/10 p-4 text-sm">
            <p className="flex items-center gap-2 font-bold text-[#a8f0c0]">
              <Check className="h-4 w-4" /> +{result.coins} pièces créditées !
            </p>
            <p className="mt-1 text-ivory/65">Série : {result.streak} jour{result.streak > 1 ? 's' : ''}. Reviens demain pour continuer.</p>
            {result.newAchievements.length > 0 && (
              <p className="mt-2 text-xs text-gold">
                Succès débloqué{result.newAchievements.length > 1 ? 's' : ''} : {result.newAchievements.map((id) => getAchievement(id)?.name ?? id).join(', ')}
              </p>
            )}
          </div>
        ) : (
          <>
            <ErrorBanner message={error} />
            <button type="button" className="btn btn-gold btn-lg w-full" onClick={claim} disabled={busy || !daily.canClaim}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : daily.canClaim ? <Gift className="h-5 w-5" /> : <Check className="h-5 w-5" />}
              {daily.canClaim ? `Réclamer +${daily.rewardCoins} pièces` : 'Déjà réclamée aujourd’hui'}
            </button>
            <p className="text-center text-xs text-ivory/40">Une seule récompense par jour. Les pièces n’ont aucune valeur réelle.</p>
          </>
        )}
      </div>
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Boutique                                                                   */
/* -------------------------------------------------------------------------- */

function CosmeticSwatch({ item }: { item: CosmeticDef }) {
  return (
    <div
      className="swatch"
      style={{
        background: `radial-gradient(circle at 25% 15%, ${item.swatch[2]}55, transparent 55%), linear-gradient(135deg, #0c112c 0%, ${item.swatch[0]}cc 55%, #1a163b 100%)`,
      }}
    >
      {item.type === 'pion_skin' && (
        <div className="flex items-end gap-2">
          {item.swatch.map((color, index) => (
            <span key={index} className="swatch-orb" style={{ background: color, transform: `scale(${1 - Math.abs(index - 1) * 0.14})` }} />
          ))}
        </div>
      )}
      {item.type === 'dice_skin' && (
        <span
          className="grid h-12 w-12 rotate-6 place-items-center rounded-[0.9rem] border border-white/25 shadow-[inset_-4px_-5px_10px_rgba(0,0,0,.35),inset_3px_3px_8px_rgba(255,255,255,.4)]"
          style={{ background: item.swatch[0] }}
        >
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: item.swatch[1] }} />
        </span>
      )}
      {item.type === 'board_skin' && (
        <div className="flex h-12 w-16 overflow-hidden rounded-lg border border-white/25 shadow-lg">
          {item.swatch.map((color, index) => (
            <span key={index} className="flex-1" style={{ background: color }} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ShopModal({
  profile,
  onClose,
  onRefresh,
}: {
  profile: ProfileData;
  onClose: () => void;
  onRefresh: () => Promise<unknown>;
}) {
  const [tab, setTab] = useState<CosmeticType>('pion_skin');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const owned = useMemo(() => new Set(profile.ownedCosmeticIds), [profile.ownedCosmeticIds]);
  const items = profile.cosmetics.filter((item) => item.type === tab);

  const buy = async (item: CosmeticDef) => {
    setBusyId(item.id);
    setError(null);
    setMessage(null);
    try {
      await postJson('/api/shop/buy', { cosmeticId: item.id });
      await onRefresh();
      setMessage(`${item.name} acheté et équipé !`);
      sound.play('coin');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const equip = async (item: CosmeticDef) => {
    setBusyId(item.id);
    setError(null);
    setMessage(null);
    try {
      await postJson('/api/shop/equip', { cosmeticId: item.id });
      await onRefresh();
      setMessage(`${item.name} équipé.`);
      sound.play('click');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModalShell title="Boutique cosmétique" kicker="Pièces virtuelles uniquement" icon={<ShoppingBag className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={860}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-night/40 p-1">
          {(Object.keys(COSMETIC_TYPE_LABELS) as CosmeticType[]).map((type) => (
            <button
              key={type}
              type="button"
              className={`rounded-xl px-3 py-2 text-xs font-bold transition sm:text-sm ${tab === type ? 'bg-gold text-night shadow' : 'text-ivory/60 hover:text-ivory'}`}
              onClick={() => {
                setTab(type);
                setMessage(null);
                setError(null);
              }}
            >
              {COSMETIC_TYPE_LABELS[type]}
            </button>
          ))}
        </div>
        <span className="chip px-3 py-1.5 text-sm">
          <Coins className="h-4 w-4" /> {formatNumber(profile.stats.coins)} pièces
        </span>
      </div>

      <p className="mb-3 text-xs leading-relaxed text-ivory/45">
        Aucun argent réel, aucun pari : les pièces s’obtiennent uniquement en jouant et avec les récompenses quotidiennes. Les cosmétiques changent l’apparence en 3D.
      </p>
      <ErrorBanner message={error} />
      {message && <div className="mb-3 mt-2 rounded-xl border border-emerald/40 bg-emerald/10 px-3.5 py-2.5 text-sm text-[#a8f0c0]">{message}</div>}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {items.map((item) => {
          const isOwned = owned.has(item.id);
          const isEquipped = profile.equipped[item.type] === item.id;
          const levelLocked = !isOwned && item.unlockLevel !== null && profile.progress.level < item.unlockLevel;
          const canAfford = profile.stats.coins >= item.cost;
          const isBusy = busyId === item.id;
          return (
            <div key={item.id} className="shop-card">
              <CosmeticSwatch item={item} />
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-display text-lg leading-tight text-ivory">{item.name}</p>
                  <p className="mt-0.5 text-[0.68rem] uppercase tracking-wider text-gold/75">
                    {item.rarity} · {item.unlockLevel !== null && item.unlockLevel > 1 ? `Niveau ${item.unlockLevel}` : item.cost > 0 ? `${item.cost} pièces` : 'Offert'}
                  </p>
                </div>
                {isEquipped && <span className="chip !bg-emerald/20 !text-[#a8f0c0]"><Check className="h-3 w-3" /> Équipé</span>}
              </div>
              <p className="text-xs leading-relaxed text-ivory/55">{item.description}</p>
              <div className="mt-auto pt-1">
                {isEquipped ? (
                  <button type="button" className="btn btn-ghost btn-sm w-full" disabled>
                    <Check className="h-3.5 w-3.5" /> Équipé
                  </button>
                ) : isOwned ? (
                  <button type="button" className="btn btn-ghost btn-sm w-full" onClick={() => equip(item)} disabled={isBusy}>
                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Équiper
                  </button>
                ) : levelLocked ? (
                  <button type="button" className="btn btn-dark btn-sm w-full" disabled>
                    <Lock className="h-3.5 w-3.5" /> Débloqué au niveau {item.unlockLevel}
                  </button>
                ) : (
                  <button type="button" className="btn btn-gold btn-sm w-full" onClick={() => buy(item)} disabled={isBusy || !canAfford}>
                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : canAfford ? <Coins className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    {canAfford ? `Acheter · ${item.cost} pièces` : `Pièces insuffisantes (${item.cost})`}
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {items.length === 0 && <p className="text-sm text-ivory/50">Aucun cosmétique dans cette catégorie pour le moment.</p>}
      </div>
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Succès                                                                     */
/* -------------------------------------------------------------------------- */

export function AchievementsModal({ profile, onClose }: { profile: ProfileData; onClose: () => void }) {
  const unlockedCount = profile.achievements.filter((a) => a.unlocked).length;
  return (
    <ModalShell title="Succès" kicker={`${unlockedCount} / ${ACHIEVEMENTS.length} débloqués`} icon={<Trophy className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={560}>
      <div className="space-y-2.5">
        {profile.achievements.map((achievement) => (
          <div
            key={achievement.id}
            className={`rounded-2xl border p-3.5 ${achievement.unlocked ? 'border-gold/35 bg-gold/[0.08]' : 'border-white/8 bg-white/[0.03]'}`}
          >
            <div className="flex items-start gap-3">
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-xl ${achievement.unlocked ? 'bg-gold/20' : 'bg-white/[0.05] grayscale opacity-60'}`}>
                {achievement.icon}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-ivory">{achievement.name}</p>
                  <span className="chip text-[0.65rem]">
                    <Coins className="h-3 w-3" /> +{achievement.rewardCoins}
                  </span>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-ivory/55">{achievement.description}</p>
                <div className="mt-2 flex items-center gap-2">
                  <div className="xp-track !h-1.5 flex-1">
                    <div
                      className="xp-fill"
                      style={{ width: `${Math.min(100, (achievement.progress / achievement.target) * 100)}%`, opacity: achievement.unlocked ? 1 : 0.55 }}
                    />
                  </div>
                  <span className="text-[0.68rem] font-bold tabular-nums text-ivory/50">
                    {achievement.progress}/{achievement.target}
                  </span>
                </div>
                {achievement.unlocked && achievement.unlockedAt && (
                  <p className="mt-1.5 flex items-center gap-1 text-[0.68rem] font-bold text-gold">
                    <Check className="h-3 w-3" /> Débloqué le {new Date(achievement.unlockedAt).toLocaleDateString('fr-FR')}
                  </p>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  Classement                                                                 */
/* -------------------------------------------------------------------------- */

export function LeaderboardModal({ onClose }: { onClose: () => void }) {
  const [entries, setEntries] = useState<LeaderboardEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setEntries(null);
    setError(null);
    apiFetch<{ entries: LeaderboardEntry[] }>('/api/leaderboard')
      .then((res) => {
        if (active) setEntries(res.entries);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  return (
    <ModalShell title="Classement" kicker="Parties en ligne uniquement" icon={<Trophy className="h-3.5 w-3.5" />} onClose={onClose} maxWidth={600}>
      <p className="mb-3 text-xs leading-relaxed text-ivory/45">
        Le classement additionne l’XP gagnée dans les parties en ligne terminées. Les parties locales et contre l’ordinateur ne comptent pas.
      </p>
      {error && (
        <div className="space-y-3">
          <ErrorBanner message={error} />
          <button type="button" className="btn btn-ghost w-full" onClick={() => setReloadKey((k) => k + 1)}>
            Réessayer
          </button>
        </div>
      )}
      {!entries && !error && (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-14 rounded-2xl" />
          ))}
        </div>
      )}
      {entries && entries.length === 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-sm text-ivory/55">
          Aucune partie en ligne terminée pour l’instant. Sois le premier à inscrire ton nom !
        </div>
      )}
      {entries && entries.length > 0 && (
        <div className="space-y-1.5">
          {entries.map((entry) => (
            <div
              key={entry.userId}
              className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${entry.isMe ? 'border-gold/45 bg-gold/10' : 'border-white/8 bg-white/[0.025]'}`}
            >
              <span
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-black ${
                  entry.rank === 1
                    ? 'bg-gold text-night'
                    : entry.rank === 2
                      ? 'bg-[#d9e2f2] text-night'
                      : entry.rank === 3
                        ? 'bg-[#c58052] text-night'
                        : 'bg-white/[0.06] text-ivory/60'
                }`}
              >
                {entry.rank}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-ivory">
                  {entry.name}
                  {entry.isMe && <span className="ml-1.5 text-[0.62rem] font-bold uppercase tracking-wider text-gold">Toi</span>}
                </p>
                <p className="text-[0.68rem] text-ivory/45">
                  Niveau {entry.level} · {entry.onlineWins} victoire{entry.onlineWins > 1 ? 's' : ''} · {entry.onlineGames} partie{entry.onlineGames > 1 ? 's' : ''}
                </p>
              </div>
              <span className="text-right text-sm font-bold tabular-nums text-gold">{formatNumber(entry.xp)} XP</span>
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
}
