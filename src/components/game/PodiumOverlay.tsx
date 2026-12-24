'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import { ArrowLeft, Coins, Medal, RefreshCw, RotateCcw, Sparkles, Star, Trophy } from 'lucide-react';
import { COLOR_HEX, COLOR_NAMES, COLOR_SYMBOLS, type Color } from '@/game/constants';
import { getAchievement, levelProgress, type RewardSummary } from '@/lib/catalog';
import { formatNumber, placementLabel } from '@/lib/format';
import { sound } from '@/lib/sound';
import type { PionSkin } from '@/lib/catalog';

const PodiumScene = dynamic(() => import('@/components/three/PodiumScene'), {
  ssr: false,
  loading: () => (
    <div className="podium-scene grid place-items-center">
      <div className="flex items-center gap-2 text-sm text-ivory/60">
        <RefreshCw className="h-4 w-4 animate-spin" /> Préparation du podium…
      </div>
    </div>
  ),
});

export interface PodiumPlayer {
  color: Color;
  name: string;
  isMe?: boolean;
  isBot?: boolean;
}

export interface PodiumOverlayProps {
  ranking: Color[];
  players: PodiumPlayer[];
  reward: RewardSummary | null;
  mode: 'local' | 'bot' | 'online';
  meColor: Color | null;
  isHost: boolean;
  reducedMotion: boolean;
  pionSkin: PionSkin;
  rematchPending?: boolean;
  onRematch: () => void;
  onLeave: () => void;
  onRefresh?: () => void;
}

function useCountUp(from: number, to: number, duration: number, delay: number, reduced: boolean): number {
  const [value, setValue] = useState(reduced ? to : from);
  useEffect(() => {
    if (reduced) {
      setValue(to);
      return;
    }
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      const ease = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(from + (to - from) * ease));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [from, to, duration, delay, reduced]);
  return value;
}

function Confetti({ active, reduced }: { active: boolean; reduced: boolean }) {
  const pieces = useMemo(() => {
    if (!active || reduced) return [];
    const colors = ['#F5C451', '#E5383B', '#2DBE60', '#FFC22E', '#2F7DF6', '#FFF6E5', '#C39BFF'];
    return Array.from({ length: 86 }, (_, i) => {
      const seed = (i * 9301 + 49297) % 233280;
      const rand = seed / 233280;
      const rand2 = ((i * 4177 + 12345) % 233280) / 233280;
      return {
        id: i,
        left: `${(rand * 100).toFixed(2)}%`,
        background: colors[i % colors.length],
        animationDuration: `${(2.8 + rand2 * 2.4).toFixed(2)}s`,
        animationDelay: `${(rand * 2.2).toFixed(2)}s`,
        drift: `${Math.round((rand2 - 0.5) * 220)}px`,
        spin: `${Math.round(480 + rand * 900)}deg`,
        width: rand2 > 0.6 ? 7 : 9,
        height: rand2 > 0.6 ? 12 : 15,
        borderRadius: i % 4 === 0 ? '999px' : '2px',
      };
    });
  }, [active, reduced]);

  if (!active || reduced) return null;
  return (
    <>
      {pieces.map((p) => (
        <span
          key={p.id}
          className="confetti-piece"
          style={{
            left: p.left,
            background: p.background,
            width: p.width,
            height: p.height,
            borderRadius: p.borderRadius,
            ['--duration' as string]: p.animationDuration,
            ['--delay' as string]: p.animationDelay,
            ['--drift' as string]: p.drift,
            ['--spin' as string]: p.spin,
          }}
        />
      ))}
    </>
  );
}

function RewardPanel({ reward, reduced }: { reward: RewardSummary; reduced: boolean }) {
  const startPct =
    reward.previousLevel === reward.newLevel ? levelProgress(reward.previousXp).pct : 0;
  const endPct = levelProgress(reward.newXp).pct;
  const shownXp = useCountUp(reward.previousXp, reward.newXp, 1700, 600, reduced);
  const shownCoins = useCountUp(Math.max(0, reward.newCoins - reward.coinsEarned), reward.newCoins, 1300, 1200, reduced);

  return (
    <div className="rounded-2xl border border-gold/25 bg-night/50 p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="kicker text-[0.62rem]">Progression</p>
          <p className="mt-1 font-display text-2xl text-ivory">
            Niveau {reward.newLevel}
            {reward.newLevel > reward.previousLevel && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-gold/20 px-2 py-0.5 align-middle text-xs font-sans font-bold text-gold">
                <Sparkles className="h-3 w-3" /> +{reward.newLevel - reward.previousLevel}
              </span>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-ivory/55">
            {formatNumber(shownXp)} / {formatNumber(levelProgress(reward.newXp).xpForNext + reward.newXp - levelProgress(reward.newXp).xpInLevel)} XP
          </p>
          <p className="text-[0.68rem] text-ivory/40">+{formatNumber(reward.xpEarned)} XP cette partie</p>
        </div>
      </div>

      <div className="xp-track mt-3">
        <motion.div
          className="xp-fill"
          initial={{ width: `${startPct}%` }}
          animate={{ width: `${endPct}%` }}
          transition={{ duration: reduced ? 0.01 : 1.7, delay: reduced ? 0 : 0.55, ease: [0.22, 0.8, 0.24, 1] }}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {reward.xpBreakdown.map((item, index) => (
          <span key={index} className="chip text-[0.68rem]">
            {item.label} <strong className="text-gold">+{item.amount}</strong>
          </span>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5 text-sm">
        <div className="flex items-center gap-2 rounded-xl border border-gold/15 bg-white/[0.03] px-3 py-2.5">
          <Coins className="h-4 w-4 shrink-0 text-gold" />
          <div className="min-w-0">
            <p className="text-[0.65rem] uppercase tracking-wider text-ivory/45">Pièces gagnées</p>
            <p className="font-bold text-gold">+{formatNumber(reward.coinsEarned)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-gold/15 bg-white/[0.03] px-3 py-2.5">
          <Coins className="h-4 w-4 shrink-0 text-gold" />
          <div className="min-w-0">
            <p className="text-[0.65rem] uppercase tracking-wider text-ivory/45">Solde</p>
            <p className="font-bold text-ivory">{formatNumber(shownCoins)}</p>
          </div>
        </div>
      </div>

      {reward.levelUps.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {reward.levelUps.map((levelUp) => (
            <div key={levelUp.level} className="flex items-start gap-2 rounded-xl bg-gold/10 px-3 py-2 text-xs text-ivory/85">
              <Star className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" />
              <span>
                Niveau {levelUp.level} atteint : <strong className="text-gold">+{levelUp.coins} pièces</strong>
                {levelUp.unlocks.length > 0 && (
                  <> · {levelUp.unlocks.length} cosmétique{levelUp.unlocks.length > 1 ? 's' : ''} débloqué{levelUp.unlocks.length > 1 ? 's' : ''}</>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {reward.newAchievements.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {reward.newAchievements.map((id) => (
            <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/15 px-3 py-1 text-xs font-bold text-gold">
              <Sparkles className="h-3 w-3" /> Succès : {getAchievement(id)?.name ?? id}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function PodiumOverlay({
  ranking,
  players,
  reward,
  mode,
  meColor,
  isHost,
  reducedMotion,
  pionSkin,
  rematchPending = false,
  onRematch,
  onLeave,
  onRefresh,
}: PodiumOverlayProps) {
  const chestSoundPlayed = useRef(false);
  const myPlacement = meColor !== null ? ranking.indexOf(meColor) + 1 : 0;
  const title =
    mode === 'online'
      ? myPlacement === 1
        ? 'Victoire éclatante !'
        : myPlacement === 2
          ? 'Deuxième place !'
          : myPlacement === 3
            ? 'Sur le podium !'
            : 'Belle partie !'
      : 'Partie terminée !';

  useEffect(() => {
    if (chestSoundPlayed.current) return;
    chestSoundPlayed.current = true;
    const timer = setTimeout(() => sound.play('chest'), reducedMotion ? 150 : 850);
    return () => clearTimeout(timer);
  }, [reducedMotion]);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-night/80 px-3 py-5 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Fin de partie">
      <Confetti active reduced={reducedMotion} />
      <div className="relative mx-auto w-full max-w-3xl animate-fade-up rounded-[1.8rem] border border-gold/30 bg-gradient-to-b from-[#141a3b]/95 to-[#251642]/95 p-4 shadow-[0_30px_100px_rgba(0,0,0,.65)] sm:p-6">
        <div className="text-center">
          <div className="ornament text-xs font-bold uppercase tracking-[0.22em]">
            <Trophy className="h-4 w-4" /> Podium
          </div>
          <h2 className="mt-2 font-display text-3xl leading-tight text-gold-gradient sm:text-4xl">{title}</h2>
          {mode === 'online' && myPlacement > 0 && (
            <p className="mt-1 text-sm text-ivory/60">Tu termines {placementLabel(myPlacement)} de cette partie.</p>
          )}
        </div>

        <div className="podium-scene mt-4">
          <PodiumScene ranking={ranking} skin={pionSkin} reducedMotion={reducedMotion} chestOpen />
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="space-y-2">
            <p className="kicker text-[0.62rem]">Classement</p>
            {ranking.map((color, index) => {
              const player = players.find((p) => p.color === color);
              const place = index + 1;
              return (
                <div
                  key={color}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
                    color === meColor
                      ? 'border-gold/45 bg-gold/10'
                      : 'border-white/8 bg-white/[0.035]'
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-night/60 text-xs font-black text-gold">
                    {place === 1 ? <Medal className="h-4 w-4" /> : place}
                  </span>
                  <span className="color-dot" style={{ background: COLOR_HEX[color] }}>
                    {COLOR_SYMBOLS[color]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ivory">
                      {player?.name ?? COLOR_NAMES[color]}
                      {color === meColor && <span className="ml-1.5 text-[0.65rem] font-bold uppercase tracking-wider text-gold">Toi</span>}
                    </p>
                    <p className="text-[0.68rem] text-ivory/45">
                      {placementLabel(place)} place · {COLOR_NAMES[color]}
                      {player?.isBot ? ' · Bot' : ''}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-3">
            {reward ? (
              <RewardPanel reward={reward} reduced={reducedMotion} />
            ) : (
              <div className="rounded-2xl border border-white/10 bg-night/45 p-4 text-sm leading-relaxed text-ivory/65">
                <p className="font-bold text-ivory/90">Mode hors ligne</p>
                <p className="mt-1">
                  Cette partie ne rapporte ni XP ni pièce. Seules les parties en ligne comptent pour la progression, les succès et le classement.
                </p>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              {mode === 'online' ? (
                isHost ? (
                  <button type="button" className="btn btn-gold flex-1" onClick={onRematch} disabled={rematchPending}>
                    <RotateCcw className="h-4 w-4" /> {rematchPending ? 'Lancement…' : 'Revanche'}
                  </button>
                ) : (
                  <button type="button" className="btn btn-gold flex-1" onClick={onRefresh}>
                    <RefreshCw className="h-4 w-4" /> Rejoindre la revanche
                  </button>
                )
              ) : (
                <button type="button" className="btn btn-gold flex-1" onClick={onRematch}>
                  <RotateCcw className="h-4 w-4" /> Revanche
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={onLeave}>
                <ArrowLeft className="h-4 w-4" /> Retour au menu
              </button>
            </div>
            {mode === 'online' && !isHost && (
              <p className="text-center text-[0.7rem] leading-relaxed text-ivory/45">
                L’hôte peut lancer une revanche depuis cet écran. Touche « Rejoindre la revanche » dès qu’elle est lancée.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
