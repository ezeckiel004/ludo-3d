'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import type { DiceSkin } from '@/lib/catalog';

interface DiceTheme {
  color: string;
  pip: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  emissive: string;
  emissiveIntensity: number;
  envMapIntensity: number;
}

export const DICE_THEMES: Record<DiceSkin, DiceTheme> = {
  ivoire: {
    color: '#FFFFFF',
    pip: '#0d1230',
    roughness: 0.2,
    metalness: 0.02,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    emissive: '#000000',
    emissiveIntensity: 0,
    envMapIntensity: 1.25,
  },
  rubis: {
    color: '#B71F2A',
    pip: '#F5C451',
    roughness: 0.16,
    metalness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    emissive: '#3c080c',
    emissiveIntensity: 0.25,
    envMapIntensity: 1.45,
  },
  or: {
    color: '#F5C451',
    pip: '#4a3006',
    roughness: 0.2,
    metalness: 0.86,
    clearcoat: 0.4,
    clearcoatRoughness: 0.15,
    emissive: '#3a2600',
    emissiveIntensity: 0.1,
    envMapIntensity: 1.8,
  },
  cosmique: {
    color: '#1C1650',
    pip: '#FFF6E5',
    roughness: 0.18,
    metalness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    emissive: '#4433b8',
    emissiveIntensity: 0.55,
    envMapIntensity: 1.6,
  },
  menthe: {
    color: '#9BE8C5',
    pip: '#0F5132',
    roughness: 0.18,
    metalness: 0.03,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
    emissive: '#0f5132',
    emissiveIntensity: 0.08,
    envMapIntensity: 1.3,
  },
};

const PIP_LAYOUTS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [-1, 1],
    [0, 0],
    [1, -1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [1, -1],
    [1, 0],
    [1, 1],
  ],
};

/** Faces locales : 1 en haut, 6 en bas, 2 devant, 5 derrière, 3 à droite, 4 à gauche. */
const FACES: Array<{ value: number; position: [number, number, number]; rotation: [number, number, number] }> = [
  { value: 1, position: [0, 0.5, 0], rotation: [-Math.PI / 2, 0, 0] },
  { value: 6, position: [0, -0.5, 0], rotation: [Math.PI / 2, 0, 0] },
  { value: 2, position: [0, 0, 0.5], rotation: [0, 0, 0] },
  { value: 5, position: [0, 0, -0.5], rotation: [0, Math.PI, 0] },
  { value: 3, position: [0.5, 0, 0], rotation: [0, Math.PI / 2, 0] },
  { value: 4, position: [-0.5, 0, 0], rotation: [0, -Math.PI / 2, 0] },
];

/** Orientation locale permettant d'afficher une face vers le haut. */
export function faceQuaternion(face: number, yaw = 0): THREE.Quaternion {
  const euler = new THREE.Euler(0, 0, 0);
  switch (face) {
    case 1:
      euler.set(0, 0, 0);
      break;
    case 6:
      euler.set(Math.PI, 0, 0);
      break;
    case 2:
      euler.set(-Math.PI / 2, 0, 0);
      break;
    case 5:
      euler.set(Math.PI / 2, 0, 0);
      break;
    case 3:
      euler.set(0, 0, Math.PI / 2);
      break;
    case 4:
      euler.set(0, 0, -Math.PI / 2);
      break;
    default:
      euler.set(0, 0, 0);
  }
  const qFace = new THREE.Quaternion().setFromEuler(euler);
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  return qYaw.multiply(qFace);
}

export interface DiceModelProps {
  skin: DiceSkin;
  size?: number;
}

/** Dé à coins arrondis avec points en relief, généré en code. */
export function DiceModel({ skin, size = 1 }: DiceModelProps) {
  const theme = DICE_THEMES[skin];
  const pipMaterial = useMemo(
    () => ({
      color: theme.pip,
      roughness: 0.32,
      metalness: theme.metalness > 0.5 ? 0.4 : 0.05,
      emissive: theme.emissiveIntensity > 0.3 ? theme.pip : '#000000',
      emissiveIntensity: theme.emissiveIntensity > 0.3 ? 0.25 : 0,
    }),
    [theme],
  );

  return (
    <group scale={size}>
      <RoundedBox args={[1, 1, 1]} radius={0.16} smoothness={5} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={theme.color}
          roughness={theme.roughness}
          metalness={theme.metalness}
          clearcoat={theme.clearcoat}
          clearcoatRoughness={theme.clearcoatRoughness}
          emissive={theme.emissive}
          emissiveIntensity={theme.emissiveIntensity}
          envMapIntensity={theme.envMapIntensity}
        />
      </RoundedBox>
      {FACES.map((face) => (
        <group key={face.value} position={face.position} rotation={face.rotation}>
          {PIP_LAYOUTS[face.value]!.map(([px, py], index) => (
            <mesh key={index} position={[px * 0.235, py * 0.235, 0.008]}>
              <circleGeometry args={[0.092, 24]} />
              <meshStandardMaterial {...pipMaterial} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
