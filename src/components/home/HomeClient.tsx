'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  Coins,
  Download,
  Gift,
  Globe2,
  Loader2,
  Settings,
  Shield,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Target,
  Trophy,
  User,
  Users,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  AccountModal,
  AchievementsModal,
  DailyModal,
  GuestModal,
  LeaderboardModal,
  OnlineModal,
  SettingsModal,
  ShopModal,
  SoloModal,
  errorMessage,
} from '@/components/home/HomeModals';
import { usePwaInstall } from '@/components/PwaRegister';
import { ACHIEVEMENTS, levelProgress, type ProfileData } from '@/lib/catalog';
import { COLOR_HEX, COLOR_SYMBOLS, type Color } from '@/game/constants';
import { formatNumber } from '@/lib/format';
import { saveSetup, type LocalGameMode, type LocalGameSetup } from '@/lib/local-game';
import { sound } from '@/lib/sound';
import { useProfileStore } from '@/store/useProfile';

const HeroScene = dynamic(() => import('@/components/three/HeroScene'), {
  ssr: false,
  loading: () => (
    <div className="grid h-full w-full place-items-center">
      <div className="h-36 w-36 animate-pulse rounded-full bg-gold/15 blur-2xl" />
    </div>
  ),
});

type ModalName =
  | 'guest'
  | 'account'
  | 'settings'
  | 'online'
  | 'local'
  | 'bot'
  | 'daily'
  | 'shop'
  | 'achievements'
  | 'leaderboard';

const MODE_CARDS: Array<{
  id: 'online' | 'local' | 'bot';
  title: string;
  tag: string;
  description: string;
  icon: typeof Globe2;
  features: string[];
  accent: string;
}> = [
  {
    id: 'online',
    title: 'En ligne',
    tag: 'Entre amis',
    description: 'Crée un salon privé, partage un code à 6 caractères et affronte tes amis chacun sur son appareil.',
    icon: Globe2,
    features: ['Salon privé & lien', '2 à 4 joueurs', 'XP, pièces et classement'],
    accent: '#F5C451',
  },
  {
    id: 'local',
    title: 'Local',
    tag: 'Un seul appareil',
    description: 'De 2 à 4 joueurs se relaient autour du plateau 3D. Idéal pour les soirées jeux.',
    icon: Users,
    features: ['2 à 4 joueurs', 'Aucun compte requis', 'Sans chrono'],
    accent: '#2DBE60',
  },
  {
    id: 'bot',
    title: 'Contre l’ordinateur',
    tag: 'Bots malins',
    description: 'Affronte 1 à 3 bots en facile, moyen ou difficile. Ils capturent, se protègent et vont chercher la victoire.',
    icon: Bot,
    features: ['3 niveaux', '1 humain + 1 à 3 bots', 'Entraînement libre'],
    accent: '#2F7DF6',
  },
];

export default function HomeClient() {
  const router = useRouter();
  const status = useProfileStore((s) => s.status);
  const profile = useProfileStore((s) => s.profile);
  const profileError = useProfileStore((s) => s.error);
  const fetchProfile = useProfileStore((s) => s.fetchProfile);
  const { canInstall, install } = usePwaInstall();

  const [modal, setModal] = useState<ModalName | null>(null);
  const afterAuthRef = useRef<ModalName | null>(null);
  const autoOpenedRef = useRef(false);
  const [floatEmojis, setFloatEmojis] = useState<Array<{ id: string; emoji: string; delay: string; left: string }>>([]);

  useEffect(() => {
    void fetchProfile();
  }, [fetchProfile]);

  useEffect(() => {
    if (status === 'needs_guest' && !autoOpenedRef.current) {
      autoOpenedRef.current = true;
      afterAuthRef.current = null;
      setModal('guest');
    }
  }, [status]);

  useEffect(() => {
    const palette = ['🎲', '🏆', '✨', '🔴', '🟢', '🟡', '🔵'];
    setFloatEmojis(
      Array.from({ length: 7 }, (_, i) => ({
        id: String(i),
        emoji: palette[i % palette.length]!,
        delay: `${(i * 1.7).toFixed(1)}s`,
        left: `${8 + ((i * 13.5) % 84)}%`,
      })),
    );
  }, []);

  const refreshProfile = useCallback(async () => {
    return fetchProfile();
  }, [fetchProfile]);

  const requireProfile = (target: ModalName): boolean => {
    if (profile) {
      setModal(target);
      return true;
    }
    afterAuthRef.current = target;
    setModal('guest');
    return false;
  };

  const openMode = (mode: 'online' | 'local' | 'bot') => {
    sound.play('click');
    if (mode === 'online') {
      requireProfile('online');
    } else {
      setModal(mode);
    }
  };

  const openReward = (target: ModalName) => {
    sound.play('click');
    requireProfile(target);
  };

  const handleGuestSuccess = () => {
    const target = afterAuthRef.current;
    afterAuthRef.current = null;
    setModal(target);
  };

  const handleOnlineJoined = (code: string) => {
    router.push(`/salon/${code}`);
  };

  const handleSoloStart = (setup: LocalGameSetup) => {
    saveSetup(setup);
    router.push(setup.mode === 'bot' ? '/jeu/bots' : '/jeu/local');
  };

  const dailyClaimable = Boolean(profile?.daily.canClaim);
  const unlockedAchievements = profile?.achievements.filter((a) => a.unlocked).length ?? 0;

  return (
    <div className="relative min-h-dvh overflow-hidden">
      {/* Halos décoratifs */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-28 top-10 h-80 w-80 rounded-full bg-gold/10 blur-[100px]" />
        <div className="absolute -right-24 top-40 h-96 w-96 rounded-full bg-[#7b4dff]/15 blur-[110px]" />
        <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-sapphire/10 blur-[100px]" />
        {floatEmojis.map((item) => (
          <span
            key={item.id}
            className="animate-float absolute hidden text-2xl opacity-25 sm:block"
            style={{ left: item.left, top: `${12 + (Number(item.id) % 4) * 17}%`, animationDelay: item.delay }}
          >
            {item.emoji}
          </span>
        ))}
      </div>

      {/* En-tête */}
      <header className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 pb-2 pt-4 sm:pt-5">
        <a href="#" className="flex items-center gap-2.5" aria-label="Ludo 3D, accueil">
          <span className="grid h-10 w-10 place-items-center rounded-2xl border border-gold/40 bg-gradient-to-br from-gold/30 to-transparent shadow-inner">
            <span className="grid grid-cols-2 gap-1">
              {(['#E5383B', '#2DBE60', '#FFC22E', '#2F7DF6'] as const).map((color) => (
                <span key={color} className="h-2.5 w-2.5 rounded-full shadow-[inset_0_1px_1px_rgba(255,255,255,.55)]" style={{ background: color }} />
              ))}
            </span>
          </span>
          <span className="font-display text-xl font-semibold tracking-tight text-gold-gradient sm:text-2xl">Ludo 3D</span>
        </a>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Link
            href="/regles"
            className="btn btn-ghost btn-sm hidden sm:inline-flex"
            aria-label="Règles du jeu"
          >
            <BookOpen className="h-4 w-4" /> Règles
          </Link>
          {canInstall && (
            <button type="button" className="btn btn-ghost btn-sm hidden sm:inline-flex" onClick={() => void install()}>
              <Download className="h-4 w-4" /> Installer
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Réglages"
            title="Réglages"
            onClick={() => {
              sound.play('click');
              setModal('settings');
            }}
          >
            <Settings className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="glass flex min-h-[42px] items-center gap-2 rounded-full py-1 pl-1.5 pr-3 text-left transition hover:border-gold/60"
            onClick={() => {
              sound.play('click');
              if (profile) setModal('account');
              else {
                afterAuthRef.current = null;
                setModal('guest');
              }
            }}
          >
            {profile ? (
              <>
                <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-gold to-[#b17e25] font-display text-sm font-bold text-night">
                  {profile.user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden min-w-0 sm:block">
                  <span className="block max-w-[110px] truncate text-xs font-bold leading-tight text-ivory">{profile.user.name}</span>
                  <span className="block text-[0.62rem] leading-tight text-gold">
                    Niv. {profile.progress.level} · {formatNumber(profile.stats.coins)} pièces
                  </span>
                </span>
                <span className="text-xs font-bold text-gold sm:hidden">Niv. {profile.progress.level}</span>
              </>
            ) : (
              <>
                <span className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-ivory/70">
                  <User className="h-4 w-4" />
                </span>
                <span className="text-xs font-bold text-ivory/80">{status === 'error' ? 'Hors ligne' : 'Invité'}</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="relative z-10">
        {/* Héros */}
        <section className="mx-auto grid w-full max-w-6xl items-center gap-2 px-4 pb-4 pt-2 sm:gap-4 lg:grid-cols-[1.02fr_.98fr] lg:pb-10 lg:pt-6">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 0.8, 0.24, 1] }}
            className="text-center lg:text-left"
          >
            <p className="ornament text-[0.66rem] font-bold uppercase tracking-[0.24em] lg:justify-start">
              Le classique revisité
            </p>
            <h1 className="mt-2 font-display text-[3.4rem] font-semibold leading-[0.9] tracking-tight text-gold-gradient sm:text-7xl lg:text-[5.3rem]">
              Ludo 3D
            </h1>
            <p className="mx-auto mt-4 max-w-lg text-base leading-relaxed text-ivory/70 sm:text-lg lg:mx-0">
              Un plateau en bois verni, des pions en résine, un dé qui roule au centre. Entre amis en ligne, en famille sur un seul écran ou contre des bots malins.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 lg:justify-start">
              <button type="button" className="btn btn-gold btn-lg" onClick={() => openMode('online')}>
                <Globe2 className="h-5 w-5" /> Jouer en ligne
              </button>
              <a href="#modes" className="btn btn-ghost btn-lg">
                Découvrir les modes <ArrowRight className="h-4 w-4" />
              </a>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-ivory/50 lg:justify-start">
              <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-gold/80" /> 2 à 4 joueurs</span>
              <span className="inline-flex items-center gap-1.5"><Wifi className="h-3.5 w-3.5 text-gold/80" /> En ligne, local, bots</span>
              <span className="inline-flex items-center gap-1.5"><Smartphone className="h-3.5 w-3.5 text-gold/80" /> Mobile & installable</span>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7, delay: 0.1, ease: [0.22, 0.8, 0.24, 1] }}
            className="relative mx-auto h-[270px] w-full max-w-[520px] sm:h-[360px] lg:h-[430px]"
          >
            <div aria-hidden className="absolute left-1/2 top-1/2 h-[78%] w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-gold/15 blur-3xl" />
            <div className="absolute inset-0">
              <HeroScene />
            </div>
            <div className="glass absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full px-3.5 py-1.5 text-[0.68rem] font-bold text-ivory/80 sm:bottom-3">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald" />
              </span>
              {status === 'ready' && profile ? `Bon retour, ${profile.user.name} !` : 'Prêt pour une partie ?'}
            </div>
          </motion.div>
        </section>

        {/* Modes de jeu */}
        <section id="modes" className="mx-auto w-full max-w-6xl scroll-mt-4 px-4 py-6 sm:py-10">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="kicker text-[0.64rem]">Trois façons de jouer</p>
              <h2 className="mt-1.5 font-display text-3xl text-ivory sm:text-4xl">Choisis ton assemblée</h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-ivory/50">
              Ludo classique ou Règles africaines, au choix à la création. Les parties en ligne rapportent XP, pièces, succès et place au classement.{' '}
              <Link href="/regles" className="font-bold text-gold underline underline-offset-2">
                Toutes les règles
              </Link>
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {MODE_CARDS.map((card, index) => {
              const Icon = card.icon;
              return (
                <motion.button
                  key={card.id}
                  type="button"
                  onClick={() => openMode(card.id)}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.45, delay: index * 0.08 }}
                  className="mode-card group"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className="grid h-12 w-12 place-items-center rounded-2xl border shadow-inner"
                      style={{ borderColor: `${card.accent}55`, background: `linear-gradient(145deg, ${card.accent}33, transparent)` }}
                    >
                      <Icon className="h-6 w-6" style={{ color: card.accent }} />
                    </span>
                    <span className="chip">{card.tag}</span>
                  </div>
                  <div>
                    <h3 className="font-display text-2xl text-ivory">{card.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-ivory/60">{card.description}</p>
                  </div>
                  <ul className="mt-auto space-y-1.5 text-xs text-ivory/65">
                    {card.features.map((feature) => (
                      <li key={feature} className="flex items-center gap-1.5">
                        <Check className="h-3.5 w-3.5 shrink-0" style={{ color: card.accent }} /> {feature}
                      </li>
                    ))}
                  </ul>
                  <span className="mt-1 inline-flex items-center gap-1 text-sm font-bold text-gold transition group-hover:gap-2">
                    {card.id === 'online' ? 'Créer ou rejoindre un salon' : card.id === 'local' ? 'Lancer une partie locale' : 'Défier un bot'}
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </motion.button>
              );
            })}
          </div>
        </section>

        {/* Progression et récompenses */}
        <section className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
          <div className="mb-5">
            <p className="kicker text-[0.64rem]">Salon de récompenses</p>
            <h2 className="mt-1.5 font-display text-3xl text-ivory sm:text-4xl">Ta progression, jour après jour</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <RewardCard
              icon={<Gift className="h-5 w-5" />}
              title="Récompense quotidienne"
              value={profile ? `${profile.daily.rewardCoins} pièces` : 'Chaque jour'}
              hint={
                profile
                  ? dailyClaimable
                    ? 'À réclamer aujourd’hui'
                    : `Série de ${profile.stats.currentStreak} jour${profile.stats.currentStreak > 1 ? 's' : ''}`
                  : 'Série de connexions et pièces virtuelles'
              }
              badge={dailyClaimable ? 'À réclamer' : undefined}
              onClick={() => openReward('daily')}
            />
            <RewardCard
              icon={<ShoppingBag className="h-5 w-5" />}
              title="Boutique cosmétique"
              value={profile ? `${formatNumber(profile.stats.coins)} pièces` : 'Pions, dés, plateaux'}
              hint="Uniquement des pièces gagnées en jouant"
              onClick={() => openReward('shop')}
            />
            <RewardCard
              icon={<Trophy className="h-5 w-5" />}
              title="Succès"
              value={profile ? `${unlockedAchievements} / ${ACHIEVEMENTS.length}` : `${ACHIEVEMENTS.length} défis`}
              hint="Première victoire, Chasseur, Intouchable…"
              onClick={() => openReward('achievements')}
            />
            <RewardCard
              icon={<Target className="h-5 w-5" />}
              title="Classement"
              value="Top joueurs"
              hint="XP des parties en ligne uniquement"
              onClick={() => openReward('leaderboard')}
            />
          </div>

          {profile && (
            <div className="glass mt-4 flex flex-col gap-4 rounded-3xl p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-gold to-[#b17e25] font-display text-xl font-bold text-night">
                  {profile.user.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="truncate font-bold text-ivory">
                      {profile.user.name}
                      <span className="ml-2 text-xs font-normal text-ivory/45">{profile.user.isGuest ? 'Invité' : 'Compte synchronisé'}</span>
                    </p>
                    <p className="text-xs font-bold text-gold">
                      Niveau {profile.progress.level} · {formatNumber(profile.progress.xpInLevel)} / {formatNumber(profile.progress.xpForNext)} XP
                    </p>
                  </div>
                  <div className="xp-track mt-2">
                    <div className="xp-fill" style={{ width: `${levelProgress(profile.stats.xp).pct}%` }} />
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="chip px-3 py-1.5"><Coins className="h-3.5 w-3.5" /> {formatNumber(profile.stats.coins)}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => openReward('shop')}>
                  <ShoppingBag className="h-3.5 w-3.5" /> Boutique
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Règles express */}
        <section className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-10">
          <div className="glass overflow-hidden rounded-[1.8rem] p-5 sm:p-7">
            <div className="grid gap-6 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
              <div>
                <p className="kicker text-[0.64rem]">Règles express</p>
                <h2 className="mt-1.5 font-display text-3xl text-ivory sm:text-4xl">Simple à comprendre,<br /> savoureux à maîtriser</h2>
                <p className="mt-3 text-sm leading-relaxed text-ivory/60">
                  Un 6 pour sortir un pion, le nombre exact pour rentrer le dernier, et un dé qui peut tout renverser. Le premier à rentrer ses 4 pions gagne ; la partie continue pour les places suivantes.
                </p>
                <p className="mt-2 text-sm leading-relaxed text-ivory/60">
                  Envie de variété ? Choisis les <strong className="font-bold text-ivory/85">Règles africaines</strong> : deux dés, capture partout, recul pour capturer, couloirs adverses et barrages optionnels.{' '}
                  <Link href="/regles" className="font-bold text-gold underline underline-offset-2">
                    Lire l’écran Règles
                  </Link>
                </p>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {[
                  { icon: <Zap className="h-4 w-4" />, title: 'Un 6 pour sortir', text: 'Puis vous relancez. Trois 6 d’affilée ? Le troisième est annulé.' },
                  { icon: <Shield className="h-4 w-4" />, title: '8 cases refuges', text: 'Départs et étoiles : aucune capture possible. Deux pions de même couleur se protègent.' },
                  { icon: <Target className="h-4 w-4" />, title: 'Capture et bonus', text: 'Tomber sur un pion adverse seul le renvoie à sa base et vous offre un lancer bonus.' },
                  { icon: <Sparkles className="h-4 w-4" />, title: 'Arrivée exacte', text: 'Un pion arrivé donne un lancer bonus. Les couloirs finaux mènent au triplet central.' },
                ].map((rule) => (
                  <div key={rule.title} className="rounded-2xl border border-white/8 bg-white/[0.03] p-3.5">
                    <p className="flex items-center gap-2 text-sm font-bold text-ivory">
                      <span className="text-gold">{rule.icon}</span> {rule.title}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-ivory/55">{rule.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Pied de page */}
        <footer className="mx-auto w-full max-w-6xl px-4 pb-8 pt-2">
          <div className="gold-line mb-5" />
          <div className="flex flex-col items-center justify-between gap-4 text-center text-xs text-ivory/40 sm:flex-row sm:text-left">
            <div>
              <p className="font-display text-base text-ivory/70">Ludo 3D</p>
              <p className="mt-1">Plateau, pions, dé, podium et sons générés en code. Aucun modèle externe, aucune image sous licence payante.</p>
              <p className="mt-1">Technologies libres : Three.js, React Three Fiber, Drei, Postprocessing — licence MIT.</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canInstall && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void install()}>
                  <Download className="h-3.5 w-3.5" /> Installer l’application
                </button>
              )}
              <span className="chip"><Shield className="h-3 w-3" /> Aucun argent réel</span>
            </div>
          </div>
        </footer>
      </main>

      {/* Modales */}
      {modal === 'guest' && (
        <GuestModal
          onClose={() => setModal(null)}
          onSuccess={handleGuestSuccess}
          onOpenAccount={() => {
            afterAuthRef.current = afterAuthRef.current ?? null;
            setModal('account');
          }}
        />
      )}
      {modal === 'account' && (
        <AccountModal
          profile={profile}
          onClose={() => setModal(null)}
          onSuccess={handleGuestSuccess}
          onSignOut={() => {
            afterAuthRef.current = null;
            setModal('guest');
          }}
        />
      )}
      {modal === 'settings' && <SettingsModal onClose={() => setModal(null)} />}
      {modal === 'online' && <OnlineModal onClose={() => setModal(null)} onJoined={handleOnlineJoined} />}
      {modal === 'local' && <SoloModal mode="local" onClose={() => setModal(null)} onStart={handleSoloStart} />}
      {modal === 'bot' && <SoloModal mode="bot" onClose={() => setModal(null)} onStart={handleSoloStart} />}
      {modal === 'daily' && profile && <DailyModal profile={profile} onClose={() => setModal(null)} onRefresh={refreshProfile} />}
      {modal === 'shop' && profile && <ShopModal profile={profile} onClose={() => setModal(null)} onRefresh={refreshProfile} />}
      {modal === 'achievements' && profile && <AchievementsModal profile={profile} onClose={() => setModal(null)} />}
      {modal === 'leaderboard' && <LeaderboardModal onClose={() => setModal(null)} />}

      {/* Si un profil est requis mais que l'API ne répond pas, la modale invitée affiche l'erreur. */}
      {modal === null && status === 'error' && profileError && (
        <div className="fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-2xl border border-gold/25 bg-night/90 px-4 py-2.5 text-center text-xs text-ivory/60 shadow-xl backdrop-blur">
          Mode en ligne indisponible : {profileError} Les parties locale et contre l’ordinateur restent accessibles.
        </div>
      )}
    </div>
  );
}

function RewardCard({
  icon,
  title,
  value,
  hint,
  badge,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  hint: string;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative flex flex-col gap-2 overflow-hidden rounded-3xl border border-gold/18 bg-gradient-to-br from-white/[0.075] to-white/[0.025] p-4 text-left shadow-[0_18px_45px_rgba(4,6,20,.32)] transition hover:-translate-y-1 hover:border-gold/50"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="grid h-10 w-10 place-items-center rounded-2xl border border-gold/25 bg-gold/10 text-gold">{icon}</span>
        {badge && <span className="rounded-full bg-gold px-2 py-0.5 text-[0.62rem] font-black uppercase tracking-wide text-night">{badge}</span>}
      </div>
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-ivory/45">{title}</p>
        <p className="mt-0.5 font-display text-xl leading-tight text-ivory">{value}</p>
        <p className="mt-1 text-xs leading-snug text-ivory/50">{hint}</p>
      </div>
      <span className="mt-auto inline-flex items-center gap-1 text-xs font-bold text-gold/90 transition group-hover:gap-2">
        Ouvrir <ChevronRight className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}
