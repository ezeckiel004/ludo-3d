'use client';

import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { PawnModel } from '@/components/three/PawnModel';
import { COLOR_HEX, type Color } from '@/game/constants';
import type { PionSkin } from '@/lib/catalog';

const BASE_Y = 0.12;
const PODIUM_HEIGHT: Record<number, number> = { 1: 2.05, 2: 1.32, 3: 0.92 };
const PODIUM_X: Record<number, number> = { 1: 0, 2: -2.15, 3: 2.15 };
const PODIUM_METAL: Record<number, { color: string; roughness: number; metalness: number; emissive: string }> = {
  1: { color: '#F5C451', roughness: 0.2, metalness: 0.86, emissive: '#4a3208' },
  2: { color: '#D9E2F2', roughness: 0.22, metalness: 0.62, emissive: '#1a2235' },
  3: { color: '#C58052', roughness: 0.26, metalness: 0.74, emissive: '#32190c' },
};

function PodiumColumn({
  rank,
  color,
  skin,
  reducedMotion,
  delay,
}: {
  rank: 1 | 2 | 3;
  color: Color;
  skin: PionSkin;
  reducedMotion: boolean;
  delay: number;
}) {
  const columnRef = useRef<THREE.Mesh>(null);
  const pawnRef = useRef<THREE.Group>(null);
  const started = useRef<number | null>(null);
  const height = PODIUM_HEIGHT[rank]!;
  const x = PODIUM_X[rank]!;
  const metal = PODIUM_METAL[rank]!;

  useFrame(({ clock }) => {
    if (started.current === null) started.current = performance.now();
    const column = columnRef.current;
    const pawn = pawnRef.current;
    if (!column || !pawn) return;
    const elapsed = performance.now() - started.current - (reducedMotion ? 0 : delay);
    const t = Math.max(0, Math.min(1, elapsed / 620));
    const ease = t >= 1 ? 1 : 1 - Math.pow(1 - Math.max(0, t), 3);
    const currentHeight = Math.max(0.04, height * ease);
    column.scale.y = currentHeight;
    column.position.set(x, BASE_Y + currentHeight / 2, 0);
    const bob = reducedMotion || t < 1 ? 0 : Math.sin(clock.elapsedTime * 2.2 + rank * 1.3) * 0.07;
    pawn.position.set(x, BASE_Y + currentHeight + 0.03 + bob, 0.02);
    const pop = t < 1 ? 0.4 + ease * 0.6 : 1;
    pawn.scale.setScalar(pop);
    pawn.rotation.y = reducedMotion ? 0 : Math.sin(clock.elapsedTime * 0.9 + rank) * 0.22;
  });

  return (
    <group>
      <RoundedBox ref={columnRef} args={[1.82, 1, 1.82]} radius={0.14} smoothness={4} position={[x, BASE_Y + 0.5, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={metal.color}
          roughness={metal.roughness}
          metalness={metal.metalness}
          clearcoat={0.45}
          clearcoatRoughness={0.2}
          emissive={metal.emissive}
          emissiveIntensity={0.45}
          envMapIntensity={1.5}
        />
      </RoundedBox>
      <RoundedBox args={[1.92, 0.1, 1.92]} radius={0.08} smoothness={3} position={[x, BASE_Y + 0.02, 0]} receiveShadow>
        <meshPhysicalMaterial color={COLOR_HEX[color]} roughness={0.25} metalness={0.1} clearcoat={0.9} />
      </RoundedBox>
      <group ref={pawnRef} position={[x, BASE_Y + height + 0.05, 0.02]}>
        <PawnModel color={color} skin={skin} scale={0.96} />
      </group>
    </group>
  );
}

function FourthPlace({ color, skin, reducedMotion }: { color: Color; skin: PionSkin; reducedMotion: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.position.y = reducedMotion ? 0.24 : 0.24 + Math.sin(clock.elapsedTime * 1.8 + 2) * 0.03;
  });
  return (
    <group>
      <mesh position={[3.9, 0.17, 1.9]} receiveShadow castShadow>
        <cylinderGeometry args={[0.62, 0.7, 0.14, 28]} />
        <meshPhysicalMaterial color="#4c4a72" roughness={0.4} metalness={0.25} clearcoat={0.4} />
      </mesh>
      <group ref={ref} position={[3.9, 0.24, 1.9]} scale={0.72}>
        <PawnModel color={color} skin={skin} />
      </group>
    </group>
  );
}

function TreasureChest({ open, reducedMotion }: { open: boolean; reducedMotion: boolean }) {
  const lidRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.PointLight>(null);
  useFrame((_, delta) => {
    const lid = lidRef.current;
    if (!lid) return;
    const target = open ? -1.85 : 0;
    lid.rotation.x = reducedMotion ? target : THREE.MathUtils.damp(lid.rotation.x, target, 3.4, delta);
    if (glowRef.current) {
      glowRef.current.intensity = reducedMotion ? (open ? 16 : 2) : THREE.MathUtils.damp(glowRef.current.intensity, open ? 18 : 2, 3, delta);
    }
  });
  const gold = { color: '#F5C451', metalness: 0.86, roughness: 0.22, clearcoat: 0.4 };
  const wood = { color: '#6f3a1f', roughness: 0.38, metalness: 0.02, clearcoat: 0.7, clearcoatRoughness: 0.2 };
  return (
    <group position={[-3.95, BASE_Y, 2.25]} rotation={[0, 0.45, 0]} scale={0.92}>
      <RoundedBox args={[1.25, 0.68, 0.92]} radius={0.09} smoothness={4} position={[0, 0.34, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial {...wood} />
      </RoundedBox>
      {[-0.4, 0.4].map((x) => (
        <mesh key={x} position={[x, 0.34, 0]} castShadow>
          <boxGeometry args={[0.1, 0.7, 0.95]} />
          <meshPhysicalMaterial {...gold} />
        </mesh>
      ))}
      <mesh position={[0, 0.38, 0.47]}>
        <boxGeometry args={[0.2, 0.26, 0.07]} />
        <meshPhysicalMaterial {...gold} />
      </mesh>
      {/* Lueur intérieure */}
      <mesh position={[0, 0.67, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.05, 0.75]} />
        <meshBasicMaterial color="#ffd76a" toneMapped={false} />
      </mesh>
      <pointLight ref={glowRef} position={[0, 1.1, 0.1]} color="#ffd76a" intensity={2} distance={5} />
      <group ref={lidRef} position={[0, 0.68, -0.46]}>
        <RoundedBox args={[1.27, 0.26, 0.94]} radius={0.1} smoothness={4} position={[0, 0.12, 0.46]} castShadow>
          <meshPhysicalMaterial {...wood} />
        </RoundedBox>
        {[-0.4, 0.4].map((x) => (
          <mesh key={x} position={[x, 0.12, 0.46]} castShadow>
            <boxGeometry args={[0.1, 0.28, 0.97]} />
            <meshPhysicalMaterial {...gold} />
          </mesh>
        ))}
        <mesh position={[0, 0.12, 0.94]}>
          <boxGeometry args={[0.2, 0.16, 0.06]} />
          <meshPhysicalMaterial {...gold} />
        </mesh>
      </group>
    </group>
  );
}

function PodiumContents({
  ranking,
  skin,
  reducedMotion,
  chestOpen,
}: {
  ranking: Color[];
  skin: PionSkin;
  reducedMotion: boolean;
  chestOpen: boolean;
}) {
  const top3 = useMemo(() => ranking.slice(0, 3), [ranking]);
  const fourth = ranking[3];

  return (
    <>
      <ambientLight intensity={0.55} color="#ffe6c8" />
      <directionalLight position={[4, 9, 7]} intensity={2.4} color="#ffd7a3" />
      <directionalLight position={[-6, 5, -4]} intensity={0.7} color="#8ea8ff" />
      <pointLight position={[0, 3, 4]} intensity={14} color="#ffc27a" distance={14} />
      <Environment resolution={128} frames={1}>
        <group>
          <Lightformer form="rect" intensity={3.5} color="#ffe0b0" scale={[8, 5, 1]} position={[0, 7, 3]} rotation={[Math.PI / 2, 0, 0]} />
          <Lightformer form="rect" intensity={1.6} color="#ffbf80" scale={[4, 8, 1]} position={[6, 2, 0]} rotation={[0, -Math.PI / 2, 0]} />
          <Lightformer form="rect" intensity={1.4} color="#809cff" scale={[4, 8, 1]} position={[-6, 2, -2]} rotation={[0, Math.PI / 2, 0]} />
        </group>
      </Environment>

      {/* Estrade */}
      <mesh position={[0, 0.02, 0]} receiveShadow>
        <cylinderGeometry args={[5.2, 5.45, 0.24, 64]} />
        <meshPhysicalMaterial color="#1d193f" roughness={0.42} metalness={0.25} clearcoat={0.6} clearcoatRoughness={0.25} />
      </mesh>
      <mesh position={[0, 0.14, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[5.25, 0.055, 12, 96]} />
        <meshPhysicalMaterial color="#F5C451" metalness={0.9} roughness={0.2} envMapIntensity={1.5} />
      </mesh>

      {top3.map((color, index) => {
        const rank = (index + 1) as 1 | 2 | 3;
        return <PodiumColumn key={color} rank={rank} color={color} skin={skin} reducedMotion={reducedMotion} delay={index * 160} />;
      })}
      {fourth !== undefined && <FourthPlace color={fourth} skin={skin} reducedMotion={reducedMotion} />}
      <TreasureChest open={chestOpen} reducedMotion={reducedMotion} />
    </>
  );
}

export default function PodiumScene({
  ranking,
  skin = 'classique',
  reducedMotion = false,
  chestOpen = true,
}: {
  ranking: Color[];
  skin?: PionSkin;
  reducedMotion?: boolean;
  chestOpen?: boolean;
}) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.6]}
      camera={{ position: [0, 3.9, 9.6], fov: 34 }}
      gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
      }}
    >
      <PodiumContents ranking={ranking} skin={skin} reducedMotion={reducedMotion} chestOpen={chestOpen} />
    </Canvas>
  );
}
