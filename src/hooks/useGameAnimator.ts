'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameEvent, GameState } from '@/game/types';
import type { MoveAnim, SceneAnim } from '@/components/game/anim-types';
import type { SfxName } from '@/lib/sound';

interface AnimatorOptions {
  initial: GameState;
  reducedMotion: boolean;
  onSettled?: (state: GameState) => void;
  onSfx?: (name: SfxName) => void;
}

interface AnimatorApi {
  display: GameState;
  anim: SceneAnim;
  isAnimating: boolean;
  ingest: (next: GameState) => void;
  reset: (next: GameState) => void;
}

function isMoveEvent(event: GameEvent): event is Extract<GameEvent, { type: 'move' }> {
  return event.type === 'move';
}

function isRollEvent(event: GameEvent): event is Extract<GameEvent, { type: 'roll' }> {
  return event.type === 'roll';
}

/**
 * Orchestre les animations à partir des événements du moteur.
 * L'état affiché reste l'état précédent jusqu'à la fin de l'animation, puis devient l'état reçu.
 */
export function useGameAnimator(options: AnimatorOptions): AnimatorApi {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [display, setDisplay] = useState<GameState>(options.initial);
  const [anim, setAnim] = useState<SceneAnim>(null);
  const [isAnimating, setIsAnimating] = useState(false);

  const displayRef = useRef(options.initial);
  const seenSeqRef = useRef(options.initial.nextEventSeq);
  const acceptedSeqRef = useRef(options.initial.nextEventSeq);
  const queueRef = useRef<GameState[]>([]);
  const busyRef = useRef(false);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const tokenRef = useRef(0);
  const processRef = useRef<() => void>(() => undefined);

  const clearTimers = useCallback(() => {
    for (const timer of timersRef.current) clearTimeout(timer);
    timersRef.current.clear();
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      fn();
    }, Math.max(0, ms));
    timersRef.current.add(timer);
  }, []);

  const commit = useCallback(
    (next: GameState, token: number) => {
      if (tokenRef.current !== token) return;
      displayRef.current = next;
      seenSeqRef.current = next.nextEventSeq;
      acceptedSeqRef.current = Math.max(acceptedSeqRef.current, next.nextEventSeq);
      setDisplay(next);
      setAnim(null);
      setIsAnimating(false);
      busyRef.current = false;
      optionsRef.current.onSettled?.(next);
      processRef.current();
    },
    [],
  );

  const process = useCallback(() => {
    if (busyRef.current) return;
    const next = queueRef.current.shift();
    if (!next) return;

    busyRef.current = true;
    setIsAnimating(true);
    const token = tokenRef.current + 1;
    tokenRef.current = token;
    const reduced = optionsRef.current.reducedMotion;
    const sfx = (name: SfxName) => optionsRef.current.onSfx?.(name);
    const events = next.events.filter((event) => event.seq >= seenSeqRef.current);

    const moveEvent = events.find(isMoveEvent);
    const rollEvent = events.find(isRollEvent);
    const hasBonus = events.some((event) => event.type === 'bonus');
    const hasTripleSix = events.some((event) => event.type === 'triple_six');

    if (moveEvent) {
      const steps = Math.max(1, moveEvent.path.length - 1);
      const stepDuration = reduced ? 55 : steps <= 2 ? 175 : 140;
      const landingAt = steps * stepDuration;
      const tail = moveEvent.captures.length > 0 ? (reduced ? 90 : 480) : moveEvent.finished ? (reduced ? 110 : 460) : reduced ? 40 : 140;
      const duration = landingAt + tail;
      const start = performance.now() + 40;
      const moveAnim: MoveAnim = {
        kind: 'move',
        color: moveEvent.color,
        pawnId: moveEvent.pawnId,
        from: moveEvent.from,
        to: moveEvent.to,
        path: [...moveEvent.path],
        dice: rollEvent?.dice ?? next.lastRoll,
        dice2: moveEvent.dice2 ?? rollEvent?.dice2 ?? null,
        lane: moveEvent.lane ?? null,
        captures: moveEvent.captures.map((c) => ({ ...c })),
        finished: moveEvent.finished,
        entered: moveEvent.entered,
        capturedFrom: moveEvent.capturedFrom ?? null,
        recovered: moveEvent.recovered ?? false,
        start,
        stepDuration,
        landingAt,
        duration,
        nonce: moveEvent.seq,
      };
      setAnim(moveAnim);
      for (let i = 1; i <= steps; i += 1) {
        schedule(() => sfx('step'), 40 + i * stepDuration - (reduced ? 10 : 35));
      }
      if (moveEvent.captures.length > 0) {
        schedule(() => sfx('capture'), 40 + landingAt + 20);
      } else if (moveEvent.finished) {
        schedule(() => sfx('finish'), 40 + landingAt + 10);
      }
      if (hasBonus) schedule(() => sfx('bonus'), 40 + landingAt + Math.min(tail, 260));
      if (next.phase === 'finished') schedule(() => sfx('victory'), 40 + duration + 60);
      schedule(() => commit(next, token), 40 + duration + 50);
      return;
    }

    if (rollEvent) {
      const duration = reduced ? 220 : 1020;
      const start = performance.now() + 20;
      setAnim({ kind: 'roll', face: rollEvent.dice, face2: rollEvent.dice2, start, duration, nonce: rollEvent.seq });
      sfx('dice');
      if (hasTripleSix) schedule(() => sfx('error'), 20 + duration * 0.82);
      schedule(() => commit(next, token), 20 + duration + 40);
      return;
    }

    // Événements sans animation (passage de tour, coup unique automatique…)
    const delay = events.length > 0 ? (reduced ? 70 : 420) : 0;
    if (delay === 0) commit(next, token);
    else schedule(() => commit(next, token), delay);
  }, [commit, schedule]);

  processRef.current = process;

  const ingest = useCallback(
    (next: GameState) => {
      if (next.nextEventSeq <= acceptedSeqRef.current) return;
      acceptedSeqRef.current = next.nextEventSeq;
      queueRef.current.push(next);
      processRef.current();
    },
    [],
  );

  const reset = useCallback(
    (next: GameState) => {
      tokenRef.current += 1;
      clearTimers();
      queueRef.current = [];
      busyRef.current = false;
      displayRef.current = next;
      seenSeqRef.current = next.nextEventSeq;
      acceptedSeqRef.current = next.nextEventSeq;
      setDisplay(next);
      setAnim(null);
      setIsAnimating(false);
    },
    [clearTimers],
  );

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      clearTimers();
    };
  }, [clearTimers]);

  return { display, anim, isAnimating, ingest, reset };
}
