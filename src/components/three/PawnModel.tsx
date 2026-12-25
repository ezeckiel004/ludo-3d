'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import { COLOR_HEX, type Color } from '@/game/constants';
import type { PionSkin } from '@/lib/catalog';

const LIGHT = new THREE.Color('#fff6e5');

function mixHex(hex: string, target: THREE.Color, amount: number): string {
  return new THREE.Color(hex).lerp(target, amount).getStyle();
}

export interface PawnMaterial {
  color: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
  emissive: string;
  emissiveIntensity: number;
  iridescence: number;
  sheen: number;
  sheenColor: string;
  transmission: number;
  thickness: number;
  ior: number;
  transparent: boolean;
  opacity: number;
}

export function pawnMaterial(skin: PionSkin, color: Color): PawnMaterial {
  const base = COLOR_HEX[color];
  const common = {
    color: base,
    roughness: 0.18,
    metalness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.55,
    // Légère auto-illumination de la couleur : le pion reste vif même dans l'ombre.
    emissive: base,
    emissiveIntensity: 0.16,
    iridescence: 0,
    sheen: 0.35,
    sheenColor: mixHex(base, LIGHT, 0.55),
    transmission: 0,
    thickness: 0,
    ior: 1.5,
    transparent: false,
    opacity: 1,
  };

  switch (skin) {
    case 'nacre':
      return {
        ...common,
        color: mixHex(base, LIGHT, 0.42),
        roughness: 0.1,
        metalness: 0.18,
        iridescence: 0.9,
        sheen: 1,
        sheenColor: '#ffffff',
        envMapIntensity: 1.6,
      };
    case 'or_royal':
      return {
        ...common,
        color: mixHex(base, new THREE.Color('#f5c451'), 0.22),
        roughness: 0.17,
        metalness: 0.82,
        clearcoat: 0.55,
        envMapIntensity: 1.8,
        emissive: base,
        emissiveIntensity: 0.06,
        sheen: 0.2,
      };
    case 'neon':
      return {
        ...common,
        color: mixHex(base, LIGHT, 0.12),
        roughness: 0.26,
        metalness: 0.0,
        clearcoat: 0.8,
        emissive: base,
        emissiveIntensity: 1.15,
        envMapIntensity: 1.1,
        sheen: 0.7,
      };
    case 'glace':
      return {
        ...common,
        color: mixHex(base, LIGHT, 0.6),
        roughness: 0.05,
        metalness: 0.0,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        envMapIntensity: 2,
        transmission: 0.68,
        thickness: 0.9,
        ior: 1.45,
        transparent: true,
        opacity: 0.94,
        sheen: 0.5,
      };
    case 'classique':
    default:
      return common;
  }
}

const PAWN_POINTS: THREE.Vector2[] = [
  new THREE.Vector2(0.005, 0.0),
  new THREE.Vector2(0.32, 0.0),
  new THREE.Vector2(0.33, 0.07),
  new THREE.Vector2(0.28, 0.12),
  new THREE.Vector2(0.2, 0.2),
  new THREE.Vector2(0.14, 0.34),
  new THREE.Vector2(0.115, 0.46),
  new THREE.Vector2(0.16, 0.53),
  new THREE.Vector2(0.13, 0.58),
  new THREE.Vector2(0.08, 0.61),
  new THREE.Vector2(0.005, 0.62),
];

export interface PawnModelProps {
  color: Color;
  skin: PionSkin;
  /** Multiplie la taille du pion (podium, aperçu). */
  scale?: number;
  /** Léger éclat doré pour le pion jouable. */
  highlight?: boolean;
}

/** Pion en résine généré entièrement en code (aucun modèle externe). */
export function PawnModel({ color, skin, scale = 1, highlight = false }: PawnModelProps) {
  const m = useMemo(() => pawnMaterial(skin, color), [skin, color]);
  const points = useMemo(() => PAWN_POINTS, []);

  return (
    <group scale={scale}>
      <mesh castShadow receiveShadow position={[0, 0.04, 0]}>
        <cylinderGeometry args={[0.33, 0.36, 0.09, 32]} />
        <meshPhysicalMaterial {...m} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.05, 0]}>
        <latheGeometry args={[points, 36]} />
        <meshPhysicalMaterial {...m} />
      </mesh>
      <mesh castShadow position={[0, 0.78, 0]}>
        <sphereGeometry args={[0.205, 32, 24]} />
        <meshPhysicalMaterial {...m} />
      </mesh>
      <mesh castShadow position={[0, 0.585, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.155, 0.035, 16, 36]} />
        <meshPhysicalMaterial {...m} metalness={Math.max(m.metalness, 0.55)} roughness={0.22} />
      </mesh>
      {highlight && (
        <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.42, 0.5, 36]} />
          <meshBasicMaterial color="#f5c451" transparent opacity={0.78} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}
