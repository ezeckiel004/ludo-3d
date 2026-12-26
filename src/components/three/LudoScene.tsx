'use client';

import { ComponentRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls, RoundedBox } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import { BoardModel, BOARD_THEMES } from '@/components/three/BoardModel';
import { clearView, loadView, rotatePoseY, saveView } from '@/lib/cameraViews';
import { DiceModel, faceQuaternion } from '@/components/three/DiceModel';
import { LagoonBackdrop } from '@/components/three/LagoonBackdrop';
import { PawnModel } from '@/components/three/PawnModel';
import type { MoveAnim, RollAnim, SceneAnim } from '@/components/game/anim-types';
import {
  baseSlot,
  cellKey,
  FINISH_ANCHOR,
  stackOffset,
  trackCoordForOffset,
  worldForProgress,
  worldForTrackOffset,
} from '@/game/board';
import { BASE_PATH_POSITION, COLOR_HEX, type Color } from '@/game/constants';
import { currentPlayer, getLegalMoves } from '@/game/engine';
import type { GameState, LegalMove } from '@/game/types';
import type { BoardSkin, DiceSkin, PionSkin } from '@/lib/catalog';
import type { QualityProfile } from '@/lib/quality';

const BASE_Y = 0.14;
const TRACK_Y = 0.085;
const FINISH_Y = 0.062;
/** Pions agrandis pour rester bien lisibles sur le grand plateau. */
const PAWN_SCALE = 1.24;
const DICE_REST: [number, number, number] = [0, 0.58, 0];
const DICE_REST_1: [number, number, number] = [0.42, 0.52, 0.2];
const DICE_REST_2: [number, number, number] = [-0.42, 0.52, -0.2];
const DICE_YAW = 0.32;
/** Demi-largeur du plateau (cadre compris), pour le cadrage de la caméra. */
const BOARD_HALF = 8.35;

type World2 = [number, number];

function finishWorld(color: Color, pawnId: number): World2 {
  const anchor = FINISH_ANCHOR[color];
  const ox = ((pawnId % 2) - 0.5) * 0.36;
  const oz = (Math.floor(pawnId / 2) - 0.5) * 0.36;
  return [anchor[0] + ox, anchor[1] + oz];
}

/** Positions au repos de tous les pions, avec empilement sur les cases communes. */
function computeStaticPositions(state: GameState): Map<string, { x: number; y: number; z: number }> {
  const result = new Map<string, { x: number; y: number; z: number }>();
  // Bases : pions de la couleur + pions capturés retenus par cette couleur.
  const usedBaseSlots = new Map<Color, Set<number>>();
  for (const player of state.players) {
    for (const pawn of player.pawns) {
      if (pawn.pos !== -1 || pawn.capturedBy != null) continue;
      const used = usedBaseSlots.get(player.color) ?? new Set<number>();
      used.add(pawn.id % 4);
      usedBaseSlots.set(player.color, used);
    }
  }
  for (const player of state.players) {
    const groups = new Map<string, Array<{ pawnId: number; pos: number; lane: Color | null; behind: number; order: number }>>();
    for (const pawn of player.pawns) {
      const key = `${player.color}:${pawn.id}`;
      if (pawn.pos === -1) {
        const captor = pawn.capturedBy ?? null;
        const baseColor = captor ?? player.color;
        let slotId = pawn.id % 4;
        if (captor != null) {
          const used = usedBaseSlots.get(captor) ?? new Set<number>();
          for (let candidate = 0; candidate < 4; candidate += 1) {
            if (!used.has(candidate)) {
              slotId = candidate;
              used.add(candidate);
              usedBaseSlots.set(captor, used);
              break;
            }
          }
        }
        const [x, z] = baseSlot(baseColor, slotId);
        result.set(key, { x, y: BASE_Y, z });
      } else if (pawn.pos === 56) {
        const [x, z] = finishWorld(player.color, pawn.id);
        result.set(key, { x, y: FINISH_Y, z });
      } else {
        const lane = pawn.lane ?? null;
        const behind = pawn.behind != null && pawn.behind > 0 ? pawn.behind : 0;
        const behindCoord = behind > 0 ? trackCoordForOffset(player.color, -behind) : null;
        const key =
          behind > 0
            ? behindCoord
              ? `${behindCoord[0]}:${behindCoord[1]}`
              : `behind-${player.color}-${behind}`
            : lane != null
              ? cellKey(lane, pawn.pos)
              : cellKey(player.color, pawn.pos);
        const list = groups.get(key) ?? [];
        list.push({ pawnId: pawn.id, pos: pawn.pos, lane, behind, order: list.length });
        groups.set(key, list);
      }
    }
    for (const list of groups.values()) {
      const count = list.length;
      list.forEach((item, index) => {
        const world =
          item.behind > 0
            ? worldForTrackOffset(player.color, -item.behind)
            : item.lane != null
              ? worldForProgress(item.lane, item.pos)
              : worldForProgress(player.color, item.pos);
        if (!world) return;
        const [ox, oz] = stackOffset(index, count);
        result.set(`${player.color}:${item.pawnId}`, { x: world[0] + ox, y: TRACK_Y, z: world[1] + oz });
      });
    }
  }
  return result;
}

/* -------------------------------------------------------------------------- */
/*  Pions                                                                      */
/* -------------------------------------------------------------------------- */

interface PawnPieceProps {
  color: Color;
  pawnId: number;
  skin: PionSkin;
  playable: boolean;
  reducedMotion: boolean;
  onSelect?: (pawnId: number) => void;
  onPreview?: (pawnId: number | null) => void;
}

function StaticPawn({ color, pawnId, skin, playable, reducedMotion, onSelect, onPreview, position }: PawnPieceProps & { position: [number, number, number] }) {
  const ref = useRef<THREE.Group>(null);
  const [hovered, setHovered] = useState(false);

  useFrame(({ clock }) => {
    const group = ref.current;
    if (!group) return;
    if (playable && !reducedMotion) {
      const t = clock.elapsedTime;
      group.position.y = position[1] + Math.abs(Math.sin(t * 2.4 + pawnId * 0.9)) * 0.085;
      const scale = 1.05 + Math.sin(t * 5 + pawnId) * 0.055 + (hovered ? 0.08 : 0);
      group.scale.setScalar(scale);
      group.rotation.y = Math.sin(t * 1.4 + pawnId) * 0.16;
    } else {
      group.position.y = position[1];
      group.scale.setScalar(hovered && playable ? 1.1 : 1);
      group.rotation.y = 0;
    }
  });

  return (
    <group
      ref={ref}
      position={position}
      onClick={(event) => {
        if (!playable) return;
        event.stopPropagation();
        onSelect?.(pawnId);
      }}
      onPointerOver={(event) => {
        if (!playable) return;
        event.stopPropagation();
        setHovered(true);
        onPreview?.(pawnId);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        onPreview?.(null);
        if (playable) document.body.style.cursor = 'auto';
      }}
    >
      <PawnModel color={color} skin={skin} highlight={playable} scale={PAWN_SCALE} />
    </group>
  );
}

function movePoint(color: Color, pos: number, pawnId: number, lane?: Color | null, capturedFrom?: Color | null): [number, number, number] {
  if (pos === BASE_PATH_POSITION) {
    const [x, z] = baseSlot(capturedFrom ?? color, pawnId);
    return [x, BASE_Y, z];
  }
  if (pos === 56) {
    const [x, z] = finishWorld(color, pawnId);
    return [x, FINISH_Y, z];
  }
  // Positions négatives : cases derrière la case de départ (capture rapide).
  if (pos < 0) {
    const world = worldForTrackOffset(color, pos);
    return world ? [world[0], TRACK_Y, world[1]] : [0, TRACK_Y, 0];
  }
  // Cases 51..55 : couloir adverse quand `lane` est fourni.
  if (pos >= 51 && pos <= 55 && lane != null) {
    const world = worldForProgress(lane, pos);
    return world ? [world[0], TRACK_Y, world[1]] : [0, TRACK_Y, 0];
  }
  const world = worldForProgress(color, pos);
  return world ? [world[0], TRACK_Y, world[1]] : [0, TRACK_Y, 0];
}

function MovingPawn({ anim, skin, reducedMotion }: { anim: MoveAnim; skin: PionSkin; reducedMotion: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const points = useMemo<Array<[number, number, number]>>(() => {
    if (anim.recovered) {
      // Récupération : de la base adverse vers sa propre base.
      const [sx, sz] = baseSlot(anim.capturedFrom ?? anim.color, anim.pawnId);
      const [ex, ez] = baseSlot(anim.color, anim.pawnId);
      return [
        [sx, BASE_Y, sz],
        [ex, BASE_Y, ez],
      ];
    }
    return anim.path.map((pos) => movePoint(anim.color, pos, anim.pawnId, anim.lane ?? null, anim.capturedFrom ?? null));
  }, [anim]);

  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    const elapsed = performance.now() - anim.start;
    const t = elapsed / anim.stepDuration;
    const steps = Math.max(1, points.length - 1);

    if (elapsed <= 0) {
      const p = points[0]!;
      group.position.set(p[0], p[1] + 0.25, p[2]);
      group.scale.setScalar(0.9);
      return;
    }

    if (t < steps) {
      const index = Math.min(steps - 1, Math.floor(t));
      const rawFrac = t - index;
      const frac = Math.max(0, Math.min(1, rawFrac));
      const a = points[index]!;
      const b = points[index + 1]!;
      const hop = (anim.entered || anim.recovered) && index === 0 ? 0.72 : 0.36;
      const arc = Math.sin(frac * Math.PI);
      group.position.set(
        a[0] + (b[0] - a[0]) * frac,
        a[1] + (b[1] - a[1]) * frac + arc * hop,
        a[2] + (b[2] - a[2]) * frac,
      );
      if (reducedMotion) {
        group.scale.setScalar(1);
      } else {
        const stretch = 1 + 0.24 * arc;
        const thin = 1 - 0.075 * arc;
        group.scale.set(thin, stretch, thin);
      }
      group.rotation.y = reducedMotion ? 0 : Math.sin(frac * Math.PI) * 0.3;
      return;
    }

    // Posé sur la case finale : petit écrasement puis retour à la normale.
    const end = points[points.length - 1]!;
    const sinceLanding = elapsed - anim.landingAt;
    group.position.set(end[0], end[1], end[2]);
    if (!reducedMotion && sinceLanding < 190) {
      const squash = Math.sin((Math.min(1, sinceLanding / 190)) * Math.PI);
      group.scale.set(1 + 0.14 * squash, 1 - 0.2 * squash, 1 + 0.14 * squash);
    } else {
      group.scale.setScalar(anim.finished && !reducedMotion ? 1 + 0.08 * Math.sin((sinceLanding / 1000) * Math.PI) : 1);
    }
    group.rotation.y = 0;
  });

  return (
    <group ref={ref}>
      <PawnModel color={anim.color} skin={skin} scale={PAWN_SCALE} />
    </group>
  );
}

function CapturedPawn({
  anim,
  color,
  pawnId,
  skin,
  start,
  reducedMotion,
}: {
  anim: MoveAnim;
  color: Color;
  pawnId: number;
  skin: PionSkin;
  start: { x: number; y: number; z: number };
  reducedMotion: boolean;
}) {
  const ref = useRef<THREE.Group>(null);
  const home = useMemo(() => {
    // Le pion capturé est retenu dans la base du captureur (anim.color).
    const [x, z] = baseSlot(anim.color, pawnId);
    return { x, y: BASE_Y, z };
  }, [anim.color, pawnId]);

  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    const elapsed = performance.now() - anim.start;
    const hitAt = anim.landingAt + 70;
    const flight = 450;
    if (elapsed < hitAt) {
      group.position.set(start.x, start.y, start.z);
      group.rotation.set(0, 0, 0);
      group.scale.setScalar(1);
      return;
    }
    const t = Math.min(1, (elapsed - hitAt) / flight);
    const ease = t * t * (3 - 2 * t);
    const arc = Math.sin(t * Math.PI) * (reducedMotion ? 0.35 : 1.7);
    group.position.set(
      start.x + (home.x - start.x) * ease,
      start.y + (home.y - start.y) * ease + arc,
      start.z + (home.z - start.z) * ease,
    );
    group.rotation.y = reducedMotion ? 0 : t * Math.PI * 4;
    const s = 1 + Math.sin(t * Math.PI) * 0.16;
    group.scale.setScalar(s);
  });

  return (
    <group ref={ref} position={[start.x, start.y, start.z]}>
      <PawnModel color={color} skin={skin} scale={PAWN_SCALE} />
    </group>
  );
}

/** Flèche flottante au-dessus d'un pion qui peut reculer pour capturer (règle africaine 8). */
function BackArrow({ position, color, reducedMotion }: { position: [number, number, number]; color: Color; reducedMotion: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const group = ref.current;
    if (!group) return;
    const t = clock.elapsedTime;
    group.position.y = position[1] + (reducedMotion ? 0 : Math.sin(t * 4) * 0.07);
    group.rotation.y = reducedMotion ? 0 : Math.sin(t * 2) * 0.25;
  });
  return (
    <group ref={ref} position={position}>
      <mesh position={[0, 0.3, 0]}>
        <cylinderGeometry args={[0.055, 0.055, 0.28, 12]} />
        <meshBasicMaterial color="#F5C451" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.05, 0]} rotation={[0, 0, Math.PI]}>
        <coneGeometry args={[0.16, 0.28, 20]} />
        <meshBasicMaterial color={COLOR_HEX[color]} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Cadenas flottant au-dessus d'un pion bloqué dans un couloir adverse (règle africaine 9). */
function LockMarker({ position, reducedMotion }: { position: [number, number, number]; reducedMotion: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const group = ref.current;
    if (!group) return;
    group.position.y = position[1] + (reducedMotion ? 0 : Math.sin(clock.elapsedTime * 3.4) * 0.06);
  });
  return (
    <group ref={ref} position={position}>
      <mesh position={[0, 0.14, 0]} castShadow>
        <boxGeometry args={[0.36, 0.3, 0.16]} />
        <meshStandardMaterial color="#F5C451" metalness={0.85} roughness={0.25} emissive="#5c3f00" emissiveIntensity={0.45} />
      </mesh>
      <mesh position={[0, 0.31, 0]}>
        <torusGeometry args={[0.13, 0.045, 10, 24, Math.PI]} />
        <meshStandardMaterial color="#F5C451" metalness={0.85} roughness={0.25} emissive="#5c3f00" emissiveIntensity={0.45} />
      </mesh>
      <mesh position={[0, 0.14, 0.085]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.045, 0.02, 12]} />
        <meshBasicMaterial color="#1c1228" toneMapped={false} />
      </mesh>
    </group>
  );
}

function PawnLayer({
  state,
  anim,
  pionSkin,
  interactiveColor,
  reducedMotion,
  onSelectPawn,
}: {
  state: GameState;
  anim: SceneAnim;
  pionSkin: PionSkin;
  interactiveColor: Color | null;
  reducedMotion: boolean;
  onSelectPawn?: (pawnId: number, moveId?: string) => void;
}) {
  const [previewPawn, setPreviewPawn] = useState<number | null>(null);
  const staticPositions = useMemo(() => computeStaticPositions(state), [state]);
  const current = state.phase === 'move' ? currentPlayer(state).color : null;
  const legalMoves = useMemo<LegalMove[]>(
    () => (state.phase === 'move' ? getLegalMoves(state) : []),
    [state],
  );
  const canInteract = interactiveColor !== null && current === interactiveColor && !anim;
  const playableIds = new Set(canInteract ? legalMoves.map((m) => m.pawnId) : []);
  const backwardIds = new Set(canInteract ? legalMoves.filter((m) => m.backward).map((m) => m.pawnId) : []);
  const firstMoveByPawn = new Map<number, string>();
  const moveCountByPawn = new Map<number, number>();
  if (canInteract) {
    for (const move of legalMoves) {
      if (!firstMoveByPawn.has(move.pawnId)) firstMoveByPawn.set(move.pawnId, move.id);
      moveCountByPawn.set(move.pawnId, (moveCountByPawn.get(move.pawnId) ?? 0) + 1);
    }
  }
  const moveAnim = anim?.kind === 'move' ? anim : null;

  useEffect(() => {
    setPreviewPawn(null);
  }, [anim?.nonce, current, state.phase, state.turnNumber]);

  const previewMove =
    canInteract && previewPawn !== null
      ? legalMoves.find((m) => m.pawnId === previewPawn && m.laneTarget == null && !m.backward && !m.recovered)
      : undefined;
  const previewWorld = previewMove
    ? previewMove.to === 56
      ? finishWorld(previewMove.color, previewMove.pawnId)
      : previewMove.to < 0
        ? worldForTrackOffset(previewMove.color, previewMove.to)
        : worldForProgress(previewMove.color, previewMove.to)
    : null;

  // Plusieurs coups possibles pour ce pion (avancer ou capturer par derrière) :
  // on le sélectionne pour laisser le choix dans la barre « Coups possibles ».
  const selectPawn = (pawnId: number) => {
    if ((moveCountByPawn.get(pawnId) ?? 0) === 1) onSelectPawn?.(pawnId, firstMoveByPawn.get(pawnId));
    else onSelectPawn?.(pawnId);
  };

  return (
    <group>
      {state.players.map((player) =>
        player.pawns.map((pawn) => {
          const key = `${player.color}:${pawn.id}`;
          const pos = staticPositions.get(key);
          if (!pos) return null;
          const isMoving = moveAnim && moveAnim.color === player.color && moveAnim.pawnId === pawn.id;
          const isCaptured = moveAnim?.captures.some((c) => c.color === player.color && c.pawnId === pawn.id);
          if (isMoving && moveAnim) {
            return <MovingPawn key={key} anim={moveAnim} skin={pionSkin} reducedMotion={reducedMotion} />;
          }
          if (isCaptured && moveAnim) {
            return (
              <CapturedPawn
                key={key}
                anim={moveAnim}
                color={player.color}
                pawnId={pawn.id}
                skin={pionSkin}
                start={pos}
                reducedMotion={reducedMotion}
              />
            );
          }
          const playable = playableIds.has(pawn.id);
          return (
            <group key={key}>
              <StaticPawn
                color={player.color}
                pawnId={pawn.id}
                skin={pionSkin}
                playable={playable}
                reducedMotion={reducedMotion}
                onSelect={selectPawn}
                onPreview={setPreviewPawn}
                position={[pos.x, pos.y, pos.z]}
              />
              {playable && backwardIds.has(pawn.id) && (
                <BackArrow position={[pos.x, pos.y + 1.35, pos.z]} color={player.color} reducedMotion={reducedMotion} />
              )}
              {pawn.lane != null && <LockMarker position={[pos.x, pos.y + 1.3, pos.z]} reducedMotion={reducedMotion} />}
            </group>
          );
        }),
      )}

      {previewWorld && previewMove && (
        <DestinationPreview
          x={previewWorld[0]}
          z={previewWorld[1]}
          color={previewMove.color}
          reducedMotion={reducedMotion}
        />
      )}
    </group>
  );
}

function DestinationPreview({ x, z, color, reducedMotion }: { x: number; z: number; color: Color; reducedMotion: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current && !reducedMotion) {
      const s = 1 + Math.sin(clock.elapsedTime * 5) * 0.09;
      ref.current.scale.set(s, 1, s);
      ref.current.rotation.y = clock.elapsedTime * 0.7;
    }
  });
  return (
    <group ref={ref} position={[x, 0.13, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.4, 0.53, 40]} />
        <meshBasicMaterial color="#f5c451" transparent opacity={0.95} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <ringGeometry args={[0.2, 0.29, 32]} />
        <meshBasicMaterial color={COLOR_HEX[color]} transparent opacity={0.85} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.5, 0]} renderOrder={2}>
        <cylinderGeometry args={[0.11, 0.24, 0.9, 20, 1, true]} />
        <meshBasicMaterial
          color={COLOR_HEX[color]}
          transparent
          opacity={0.2}
          side={THREE.DoubleSide}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Dé 3D                                                                      */
/* -------------------------------------------------------------------------- */

function Dice3D({
  skin,
  face,
  anim,
  reducedMotion,
  which = 1,
  rest = DICE_REST,
  dieScale = 0.86,
}: {
  skin: DiceSkin;
  face: number;
  anim: RollAnim | null;
  reducedMotion: boolean;
  which?: 1 | 2;
  rest?: [number, number, number];
  dieScale?: number;
}) {
  const ref = useRef<THREE.Group>(null);
  const animFace = anim ? (which === 2 ? (anim.face2 ?? anim.face) : anim.face) : face;
  const baseQuat = useMemo(() => faceQuaternion(face, DICE_YAW), [face]);
  const targetQuat = useMemo(() => faceQuaternion(animFace, DICE_YAW), [animFace]);

  useEffect(() => {
    if (!anim && ref.current) {
      ref.current.position.set(rest[0], rest[1], rest[2]);
      ref.current.quaternion.copy(baseQuat);
    }
  }, [anim, baseQuat, rest]);

  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    if (!anim) return;
    const elapsed = performance.now() - anim.start;
    if (elapsed <= 0) {
      group.position.set(1.2 * which, rest[1] + 2.3, 1.4 * which);
      group.quaternion.setFromEuler(new THREE.Euler(0.4, 0.8, 0.3));
      return;
    }
    const t = Math.max(0, Math.min(1, elapsed / anim.duration));
    const easeOut = 1 - Math.pow(1 - t, 3);
    const dir = (anim.nonce % 2 === 0 ? 1 : -1) * (which === 2 ? -1 : 1);
    const startX = 1.5 * dir;
    const startZ = 1.35 * dir;
    const bounce = reducedMotion ? 0 : Math.pow(1 - t, 1.25) * Math.abs(Math.sin(t * Math.PI * 3.2)) * 1.7;
    group.position.set(
      startX + (rest[0] - startX) * easeOut,
      rest[1] + Math.max(0, (1 - easeOut) * 1.8) + bounce,
      startZ + (rest[2] - startZ) * easeOut,
    );
    if (reducedMotion) {
      group.quaternion.copy(targetQuat);
      return;
    }
    const settleStart = 0.58;
    if (t < settleStart) {
      group.quaternion.setFromEuler(new THREE.Euler(t * 15.5 * dir, t * 12.5, t * 10.5 * dir));
    } else {
      const k = Math.min(1, (t - settleStart) / (1 - settleStart));
      const ease = k * k * (3 - 2 * k);
      const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler(t * 15.5 * dir, t * 12.5, t * 10.5 * dir));
      spin.slerp(targetQuat, ease);
      group.quaternion.copy(spin);
    }
  });

  return (
    <group ref={ref} position={rest}>
      <group scale={dieScale}>
        <DiceModel skin={skin} />
      </group>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Particules, feux d'artifice et secousse                                    */
/* -------------------------------------------------------------------------- */

function ParticleBurst({
  origin,
  color,
  start,
  duration,
  count,
  spread,
  speed = 1,
  gravity = 2.4,
  size = 0.11,
  seed = 1,
}: {
  origin: [number, number, number];
  color: string;
  start: number;
  duration: number;
  count: number;
  spread: number;
  speed?: number;
  gravity?: number;
  size?: number;
  seed?: number;
}) {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => new Float32Array(count * 3), [count]);
  const dirs = useMemo(() => {
    const rngSeed = (() => {
      let v = seed >>> 0;
      return () => {
        v = (v * 1664525 + 1013904223) >>> 0;
        return v / 0x1_0000_0000;
      };
    })();
    return Array.from({ length: count }, (_, i) => {
      const theta = i * 2.399963 + rngSeed() * 0.6;
      const u = 1 - (2 * (i + 0.5)) / count;
      const phi = Math.acos(Math.max(-1, Math.min(1, u)));
      const s = 0.45 + rngSeed() * 0.75;
      return [Math.sin(phi) * Math.cos(theta) * s, (Math.abs(Math.cos(phi)) * 0.85 + 0.25) * s, Math.sin(phi) * Math.sin(theta) * s] as const;
    });
  }, [count, seed]);

  useFrame(() => {
    const points = ref.current;
    if (!points) return;
    const elapsed = performance.now() - start;
    const t = elapsed / duration;
    if (t < 0 || t > 1) {
      points.visible = false;
      return;
    }
    points.visible = true;
    const material = points.material as THREE.PointsMaterial;
    material.opacity = Math.pow(1 - t, 1.35);
    const ease = 1 - Math.pow(1 - t, 2.4);
    for (let i = 0; i < count; i += 1) {
      const dir = dirs[i]!;
      const radius = ease * spread * speed;
      positions[i * 3] = dir[0] * radius;
      positions[i * 3 + 1] = dir[1] * radius - gravity * t * t;
      positions[i * 3 + 2] = dir[2] * radius;
    }
    const attr = points.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  });

  return (
    <points ref={ref} position={origin} frustumCulled={false} visible={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        color={color}
        size={size}
        transparent
        opacity={0}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
        sizeAttenuation
      />
    </points>
  );
}

function Fireworks({ state, quality, reducedMotion }: { state: GameState; quality: QualityProfile; reducedMotion: boolean }) {
  if (state.phase !== 'finished' || reducedMotion) return null;
  const colors = ['#F5C451', '#FF6B6B', '#58E08A', '#7FB2FF', '#FFE08A', '#C39BFF'];
  const count = quality.tier === 'low' ? 3 : 6;
  return (
    <group>
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + 0.4;
        const x = Math.cos(angle) * (3.5 + (i % 3) * 1.7);
        const z = Math.sin(angle) * 2.8 - 0.6;
        const y = 4.2 + (i % 3) * 1.3;
        return (
          <FireworkBurst
            key={i}
            origin={[x, y, z]}
            color={colors[i % colors.length]!}
            delay={i * 420}
            seed={i + 3}
            particleCount={quality.tier === 'low' ? 34 : 64}
          />
        );
      })}
    </group>
  );
}

function FireworkBurst({
  origin,
  color,
  delay,
  seed,
  particleCount,
}: {
  origin: [number, number, number];
  color: string;
  delay: number;
  seed: number;
  particleCount: number;
}) {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => new Float32Array(particleCount * 3), [particleCount]);
  const dirs = useMemo(
    () =>
      Array.from({ length: particleCount }, (_, i) => {
        const theta = i * 2.399963 + seed * 0.7;
        const phi = Math.acos(1 - (2 * (i + 0.5)) / particleCount);
        const speed = 0.55 + ((i * 37 + seed * 13) % 100) / 160;
        return [Math.sin(phi) * Math.cos(theta) * speed, Math.cos(phi) * speed, Math.sin(phi) * Math.sin(theta) * speed] as const;
      }),
    [particleCount, seed],
  );
  const startRef = useRef<number | null>(null);

  useFrame(() => {
    const points = ref.current;
    if (!points) return;
    if (startRef.current === null) startRef.current = performance.now();
    const cycle = 2600;
    const elapsed = performance.now() - startRef.current - delay;
    const local = ((elapsed % (cycle * 1.7)) + cycle * 1.7) % (cycle * 1.7);
    const duration = 1700;
    if (elapsed < 0 || local > duration) {
      points.visible = false;
      return;
    }
    points.visible = true;
    const t = local / duration;
    const material = points.material as THREE.PointsMaterial;
    material.opacity = Math.pow(1 - t, 1.5);
    const ease = 1 - Math.pow(1 - t, 2.8);
    for (let i = 0; i < particleCount; i += 1) {
      const dir = dirs[i]!;
      positions[i * 3] = dir[0] * ease * 3.4;
      positions[i * 3 + 1] = dir[1] * ease * 3.4 - 1.35 * t * t;
      positions[i * 3 + 2] = dir[2] * ease * 3.4;
    }
    const attr = points.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  });

  return (
    <points ref={ref} position={origin} frustumCulled={false} visible={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        color={color}
        size={0.13}
        transparent
        opacity={0}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
}

function ShakeGroup({ anim, reducedMotion, children }: { anim: SceneAnim; reducedMotion: boolean; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    if (!anim || anim.kind !== 'move' || reducedMotion) {
      group.position.set(0, 0, 0);
      return;
    }
    const elapsed = performance.now() - anim.start - anim.landingAt;
    const impact = anim.captures.length > 0 || anim.finished;
    if (!impact || elapsed < 0 || elapsed > 420) {
      group.position.set(0, 0, 0);
      return;
    }
    const k = 1 - elapsed / 420;
    const amp = (anim.captures.length > 0 ? 0.055 : 0.03) * k;
    group.position.set(
      Math.sin(elapsed * 0.09) * amp,
      Math.cos(elapsed * 0.13) * amp * 0.6,
      Math.sin(elapsed * 0.07 + 1) * amp * 0.6,
    );
  });
  return <group ref={ref}>{children}</group>;
}

/* -------------------------------------------------------------------------- */
/*  Caméra, éclairage et scène                                                 */
/* -------------------------------------------------------------------------- */

/** Marges occupées par le HUD (en pixels), pour que le plateau ne soit jamais caché. */
export interface HudInsets {
  top: number;
  bottom: number;
}

const FRAME_POINTS: Array<[number, number, number]> = (() => {
  const pts: Array<[number, number, number]> = [];
  for (const x of [-BOARD_HALF, BOARD_HALF]) {
    for (const z of [-BOARD_HALF, BOARD_HALF]) {
      for (const y of [0.16, -0.6]) pts.push([x, y, z]);
    }
  }
  return pts;
})();

/** Projette les coins du plateau en pixels écran (0 = haut). */
function projectBoard(camY: number, camZ: number, delta: number, tanHalf: number, aspect: number, W: number, H: number) {
  const sinD = Math.sin(delta);
  const cosD = Math.cos(delta);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y, z] of FRAME_POINTS) {
    const vx = x;
    const vy = y - camY;
    const vz = z - camZ;
    const depth = -(vy * sinD + vz * cosD);
    const yv = vy * cosD - vz * sinD;
    const ndcX = vx / depth / (aspect * tanHalf);
    const ndcY = yv / depth / tanHalf;
    const px = (ndcX * 0.5 + 0.5) * W;
    const py = (1 - (ndcY * 0.5 + 0.5)) * H;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  return { minX, maxX, minY, maxY };
}

interface CameraPreset {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

/**
 * Cadrage : le plateau occupe la plus grande place possible entre le HUD haut et le HUD bas.
 * En paysage il remplit la hauteur utile (environ 70 % de l'écran), avec le ciel et le paysage au-dessus.
 * En portrait il occupe presque toute la largeur.
 */
function solveFraming(opts: {
  W: number;
  H: number;
  topInset: number;
  bottomInset: number;
  topView: boolean;
}): CameraPreset {
  const { W, H, topInset, bottomInset, topView } = opts;
  const aspect = W / Math.max(1, H);
  const portrait = aspect < 0.85;
  // Objectif normal : le plateau carré garde une vraie perspective 3D, sans déformation.
  const fovDeg = topView ? 30 : portrait ? 86 : 66;
  const fov = THREE.MathUtils.degToRad(fovDeg);
  const tanHalf = Math.tan(fov / 2);
  const gap = Math.max(5, Math.min(W, H) * 0.012);
  const safeTop = topInset + gap;
  const safeBottom = H - bottomInset - gap;
  const sideMargin = portrait ? Math.max(4, W * 0.018) : Math.max(14, W * 0.03);
  const maxW = Math.max(60, W - sideMargin * 2);

  let delta: number;
  let maxH: number;
  let alignY: number;
  if (topView) {
    delta = THREE.MathUtils.degToRad(78);
    maxH = Math.max(60, safeBottom - safeTop);
    alignY = (safeTop + safeBottom) / 2;
  } else if (portrait) {
    // Portrait : horizon juste sous le HUD, le soleil, le rivage et les palmiers restent visibles.
    const horizonPx = safeTop + Math.max(6, H * 0.024);
    const ndcH = Math.max(0.12, 1 - (2 * horizonPx) / H);
    delta = Math.atan(ndcH * tanHalf);
    maxH = Math.max(40, safeBottom - (horizonPx + Math.max(6, H * 0.024)));
    alignY = safeBottom;
  } else {
    // Paysage : caméra haute avec un objectif normal ; le plateau occupe la hauteur utile
    // et garde ses quatre côtés bien cadrés.
    delta = THREE.MathUtils.degToRad(38);
    maxH = Math.max(40, safeBottom - safeTop - 8);
    alignY = safeBottom;
  }

  const bboxFor = (camZ: number, r: number) => projectBoard(r * camZ, camZ, delta, tanHalf, aspect, W, H);

  // Pour une distance donnée, règle la hauteur de caméra pour poser le plateau à la bonne place verticale.
  const solveRatio = (camZ: number) => {
    let lo = Math.tan(delta) * 0.1;
    let hi = 9;
    for (let i = 0; i < 44; i += 1) {
      const mid = (lo + hi) / 2;
      const b = bboxFor(camZ, mid);
      const ref = topView ? (b.minY + b.maxY) / 2 : b.maxY;
      if (ref < alignY) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };

  let loZ = 6;
  let hiZ = 420;
  for (let i = 0; i < 60; i += 1) {
    const mid = (loZ + hiZ) / 2;
    const r = solveRatio(mid);
    const b = bboxFor(mid, r);
    const fits = b.maxX - b.minX <= maxW && b.maxY - b.minY <= maxH;
    if (fits) hiZ = mid;
    else loZ = mid;
  }
  const camZ = hiZ;
  const r = solveRatio(camZ);
  const camY = r * camZ;
  const position = new THREE.Vector3(0, camY, camZ);
  const target = new THREE.Vector3(0, camY - 10 * Math.sin(delta), camZ - 10 * Math.cos(delta));
  return { position, target, fov };
}

/**
 * Caméra du joueur : cadrage par défaut, ou la vue que le joueur a réglée à la main.
 * Chaque joueur (couleur de base) garde sa vue : elle revient à son tour et au prochain lancement.
 * Ma base est toujours en bas (le plateau pivote d'un demi-tour pour les couleurs du fond).
 */
function CameraRig({
  preset,
  recenterNonce,
  reducedMotion,
  viewKey,
  rotation,
  topView,
}: {
  preset: CameraPreset;
  recenterNonce: number;
  reducedMotion: boolean;
  viewKey: string;
  rotation: number;
  topView: boolean;
}) {
  const camera = useThree((s) => s.camera);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const transitionRef = useRef<{
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    start: number;
    duration: number;
  } | null>(null);
  const firstRef = useRef(true);
  const lastRecenterRef = useRef(recenterNonce);
  const seatRef = useRef({ viewKey, rotation, topView });

  useEffect(() => {
    seatRef.current = { viewKey, rotation, topView };
  }, [viewKey, rotation, topView]);

  useEffect(() => {
    const controls = controlsRef.current;
    const persp = camera as THREE.PerspectiveCamera;
    const fovDeg = THREE.MathUtils.radToDeg(preset.fov);
    if (Math.abs(persp.fov - fovDeg) > 0.01) {
      persp.fov = fovDeg;
      persp.updateProjectionMatrix();
    }
    if (!controls) return;

    const recentered = recenterNonce !== lastRecenterRef.current;
    lastRecenterRef.current = recenterNonce;
    // « Recentrer » efface la vue enregistrée du joueur et remet le cadrage par défaut.
    if (recentered) clearView(viewKey);

    let toPos = preset.position.clone();
    let toTarget = preset.target.clone();
    if (!topView && !recentered) {
      const saved = loadView(viewKey);
      if (saved) {
        const world = rotatePoseY(saved, rotation);
        toPos = new THREE.Vector3(world.position[0], world.position[1], world.position[2]);
        toTarget = new THREE.Vector3(world.target[0], world.target[1], world.target[2]);
      }
    }

    if (firstRef.current || reducedMotion) {
      firstRef.current = false;
      camera.position.copy(toPos);
      controls.target.copy(toTarget);
      controls.update();
      transitionRef.current = null;
    } else {
      transitionRef.current = {
        fromPos: camera.position.clone(),
        toPos,
        fromTarget: controls.target.clone(),
        toTarget,
        start: performance.now(),
        duration: 520,
      };
    }
    // recenterNonce force le retour à la vue du joueur même si le preset n'a pas changé.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, camera, reducedMotion, recenterNonce, viewKey, topView]);

  // Fin d'un geste sur la caméra (souris ou doigt) : la vue du joueur est enregistrée.
  const rememberView = useCallback(() => {
    const controls = controlsRef.current;
    const seat = seatRef.current;
    if (!controls || seat.topView) return;
    saveView(
      seat.viewKey,
      rotatePoseY(
        {
          position: [camera.position.x, camera.position.y, camera.position.z],
          target: [controls.target.x, controls.target.y, controls.target.z],
        },
        -seat.rotation,
      ),
    );
  }, [camera]);

  useFrame(() => {
    const controls = controlsRef.current;
    const tr = transitionRef.current;
    if (!controls || !tr) return;
    const t = Math.min(1, (performance.now() - tr.start) / tr.duration);
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    camera.position.lerpVectors(tr.fromPos, tr.toPos, ease);
    controls.target.lerpVectors(tr.fromTarget, tr.toTarget, ease);
    if (t >= 1) transitionRef.current = null;
  });

  const dx = preset.position.x - preset.target.x;
  const dz = preset.position.z - preset.target.z;
  const polar = Math.atan2(Math.hypot(dx, dz), preset.position.y - preset.target.y);
  const dist = preset.position.distanceTo(preset.target);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.45}
      zoomSpeed={0.6}
      minDistance={dist * 0.6}
      maxDistance={dist * 1.5}
      minPolarAngle={Math.max(0.1, polar - 0.42)}
      maxPolarAngle={Math.min(1.48, polar + 0.3)}
      onEnd={rememberView}
    />
  );
}

/** Oriente le plateau pour que la base du joueur soit en bas, sans bouger le décor. */
function BoardOrientation({
  rotation,
  reducedMotion,
  children,
}: {
  rotation: number;
  reducedMotion: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.rotation.y = rotation;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useFrame((_, dt) => {
    const group = ref.current;
    if (!group) return;
    if (reducedMotion) {
      group.rotation.y = rotation;
      return;
    }
    const k = 1 - Math.exp(-7 * Math.min(0.05, dt));
    group.rotation.y += (rotation - group.rotation.y) * k;
  });
  return <group ref={ref}>{children}</group>;
}

function FpsProbe({ onSample }: { onSample?: (fps: number) => void }) {
  const frames = useRef(0);
  const last = useRef(performance.now());
  const warmup = useRef(performance.now() + 4000);
  useFrame(() => {
    frames.current += 1;
    const now = performance.now();
    if (now - last.current >= 2800) {
      const fps = (frames.current * 1000) / (now - last.current);
      frames.current = 0;
      last.current = now;
      if (now > warmup.current) onSample?.(fps);
    }
  });
  return null;
}

function SceneContents({
  state,
  anim,
  topView,
  viewColor,
  recenterNonce,
  quality,
  pionSkin,
  diceSkin,
  boardSkin,
  interactiveColor,
  reducedMotion,
  onSelectPawn,
  onFps,
  hudInsets = { top: 0, bottom: 0 },
}: LudoSceneProps) {
  const { size } = useThree();
  const preset = useMemo(
    () => solveFraming({ W: size.width, H: size.height, topInset: hudInsets.top, bottomInset: hudInsets.bottom, topView }),
    [size.width, size.height, hudInsets.top, hudInsets.bottom, topView],
  );
  const aspect = size.width / Math.max(1, size.height);
  const african = state.rules?.mode === 'african';
  const theme = BOARD_THEMES[boardSkin];
  // Le plateau pivote d'un demi-tour pour les couleurs du fond : leur base passe en bas.
  const boardRotation = viewColor === 1 || viewColor === 2 ? Math.PI : 0;
  // Une vue enregistrée par joueur (couleur de base) ; « free » pour la vue neutre.
  const viewKey = viewColor != null ? `p${viewColor}` : 'free';

  const moveAnim = anim?.kind === 'move' ? anim : null;
  // Visage des dés au repos : le lancer en cours, le déplacement, sinon la dernière paire.
  const rollFaces: [number, number] | null =
    anim?.kind === 'roll'
      ? [anim.face, anim.face2 ?? anim.face]
      : anim?.kind === 'move' && anim.dice != null
        ? [anim.dice, anim.dice2 ?? anim.dice]
        : null;
  const pair = state.lastPair ?? null;
  const die1 = rollFaces ? rollFaces[0] : african ? (pair?.[0] ?? 1) : (state.lastRoll ?? 1);
  const die2 = rollFaces ? rollFaces[1] : african ? (pair?.[1] ?? 1) : 1;

  const burstPoints = useMemo(() => {
    if (!moveAnim) return [];
    const landing = movePoint(moveAnim.color, moveAnim.to, moveAnim.pawnId);
    const bursts: Array<{ origin: [number, number, number]; color: string; start: number; duration: number; count: number; spread: number; seed: number; size: number }> = [];
    for (const capture of moveAnim.captures) {
      bursts.push({
        origin: [landing[0], 0.3, landing[2]],
        color: COLOR_HEX[capture.color],
        start: moveAnim.start + moveAnim.landingAt,
        duration: 620,
        count: Math.max(14, Math.round(34 * quality.particles)),
        spread: 1.5,
        seed: capture.pawnId + capture.color * 5 + moveAnim.nonce,
        size: 0.12,
      });
    }
    if (moveAnim.finished) {
      const [fx, fz] = finishWorld(moveAnim.color, moveAnim.pawnId);
      bursts.push({
        origin: [fx, 0.35, fz],
        color: '#F5C451',
        start: moveAnim.start + moveAnim.landingAt,
        duration: 820,
        count: Math.max(20, Math.round(56 * quality.particles)),
        spread: 2.1,
        seed: moveAnim.nonce + 17,
        size: 0.13,
      });
      bursts.push({
        origin: [fx, 0.35, fz],
        color: COLOR_HEX[moveAnim.color],
        start: moveAnim.start + moveAnim.landingAt + 40,
        duration: 760,
        count: Math.max(14, Math.round(36 * quality.particles)),
        spread: 1.6,
        seed: moveAnim.nonce + 31,
        size: 0.12,
      });
    }
    return bursts;
  }, [moveAnim, quality.particles]);

  return (
    <>
      <color attach="background" args={['#241b45']} />
      <fog attach="fog" args={['#e6936f', 70, 330]} />

      <LagoonBackdrop quality={quality} reducedMotion={reducedMotion} camera={{ y: preset.position.y, z: preset.position.z, fov: preset.fov }} aspect={aspect} />

      {/* Lumière de coucher de soleil : soleil bas derrière le plateau, appoint bleu doux devant */}
      <hemisphereLight args={['#ffd9b0', '#3a2342', 0.5]} />
      <ambientLight intensity={0.1} color="#ffe6cc" />
      <directionalLight
        castShadow={quality.shadows}
        position={[20, 30, 14]}
        target-position={[0, 0, 0]}
        intensity={1.9}
        color="#ffd3a4"
        shadow-mapSize-width={quality.shadowMapSize}
        shadow-mapSize-height={quality.shadowMapSize}
        shadow-camera-left={-13.5}
        shadow-camera-right={13.5}
        shadow-camera-top={13.5}
        shadow-camera-bottom={-13.5}
        shadow-camera-near={1}
        shadow-camera-far={90}
        shadow-bias={-0.0004}
        shadow-normalBias={0.035}
      />
      <directionalLight position={[-14, 9, -10]} intensity={0.38} color="#9fb6ff" />
      <Environment resolution={quality.envResolution} frames={1}>
        <group>
          <Lightformer form="rect" intensity={1.4} color="#ffe2b8" scale={[14, 8, 1]} position={[0, 10, 4]} rotation={[Math.PI / 2, 0, 0]} />
          <Lightformer form="circle" intensity={1.5} color="#ffd08a" scale={4.5} position={[5, 3.4, -14]} />
          <Lightformer form="rect" intensity={0.8} color="#ffb86e" scale={[14, 3.4, 1]} position={[0, 2.2, -14]} />
          <Lightformer form="rect" intensity={0.6} color="#7e9cff" scale={[6, 12, 1]} position={[-12, 3, 2]} rotation={[0, Math.PI / 2, 0]} />
          <Lightformer form="rect" intensity={0.55} color="#c78cff" scale={[6, 12, 1]} position={[12, 3, 2]} rotation={[0, -Math.PI / 2, 0]} />
        </group>
      </Environment>

      <CameraRig
        preset={preset}
        recenterNonce={recenterNonce ?? 0}
        reducedMotion={reducedMotion}
        viewKey={viewKey}
        rotation={boardRotation}
        topView={topView}
      />
      <FpsProbe onSample={onFps} />

      <ShakeGroup anim={anim} reducedMotion={reducedMotion}>
        <BoardOrientation rotation={boardRotation} reducedMotion={reducedMotion}>
          <BoardModel skin={boardSkin} showSafe={!african} />

          {/* Anneau doré autour des dés, au centre du plateau */}
          <mesh position={[0, 0.088, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[african ? 0.95 : 0.72, 0.03, 12, 64]} />
            <meshPhysicalMaterial color={theme.gold} metalness={0.9} roughness={0.2} envMapIntensity={1.5} />
          </mesh>

          <PawnLayer
            state={state}
            anim={anim}
            pionSkin={pionSkin}
            interactiveColor={interactiveColor}
            reducedMotion={reducedMotion}
            onSelectPawn={onSelectPawn}
          />

          <Dice3D
            skin={diceSkin}
            face={die1}
            anim={anim?.kind === 'roll' ? anim : null}
            reducedMotion={reducedMotion}
            which={1}
            rest={african ? DICE_REST_1 : DICE_REST}
            dieScale={african ? 0.8 : 0.9}
          />
          {african && (
            <Dice3D
              skin={diceSkin}
              face={die2}
              anim={anim?.kind === 'roll' ? anim : null}
              reducedMotion={reducedMotion}
              which={2}
              rest={DICE_REST_2}
              dieScale={0.8}
            />
          )}

          {burstPoints.map((burst, index) => (
            <ParticleBurst
              key={`${moveAnim?.nonce}-${index}`}
              origin={burst.origin}
              color={burst.color}
              start={burst.start}
              duration={burst.duration}
              count={burst.count}
              spread={burst.spread}
              seed={burst.seed}
              size={burst.size}
            />
          ))}
        </BoardOrientation>
      </ShakeGroup>

      <Fireworks state={state} quality={quality} reducedMotion={reducedMotion} />

      {quality.bloom && !reducedMotion && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur luminanceThreshold={1.12} intensity={0.22} radius={0.55} />
        </EffectComposer>
      )}
    </>
  );
}

export interface LudoSceneProps {
  state: GameState;
  anim: SceneAnim;
  topView: boolean;
  /** Couleur du joueur : sa base est placée en bas de l'écran. null = vue neutre. */
  viewColor?: Color | null;
  recenterNonce?: number;
  quality: QualityProfile;
  pionSkin: PionSkin;
  diceSkin: DiceSkin;
  boardSkin: BoardSkin;
  interactiveColor: Color | null;
  reducedMotion: boolean;
  onSelectPawn?: (pawnId: number, moveId?: string) => void;
  onFps?: (fps: number) => void;
  /** Hauteur du HUD en haut et en bas (px) : le plateau se cadre entre les deux. */
  hudInsets?: HudInsets;
}

/** Scène 3D complète du Ludo. À charger en dynamic import avec ssr: false. */
export default function LudoScene(props: LudoSceneProps) {
  const { quality } = props;
  return (
    <Canvas
      shadows={quality.shadows ? 'percentage' : false}
      dpr={quality.dpr}
      camera={{ fov: 34, near: 0.2, far: 900, position: [0, 10, 26] }}
      gl={{
        antialias: quality.tier !== 'low',
        alpha: false,
        powerPreference: 'high-performance',
        stencil: false,
      }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 0.94;
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
      style={{ touchAction: 'none' }}
    >
      <SceneContents {...props} />
    </Canvas>
  );
}
