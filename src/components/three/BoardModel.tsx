'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import {
  HOME_LANE_COORDS,
  TRACK_COORDS,
  gridToWorld,
  type GridCoord,
} from '@/game/board';
import { COLOR_HEX, STAR_CELLS, type Color } from '@/game/constants';
import type { BoardSkin } from '@/lib/catalog';

interface BoardTheme {
  woodBase: string;
  woodDark: string;
  woodLight: string;
  woodGrain: string;
  plate: string;
  plateInner: string;
  cellA: string;
  cellB: string;
  gold: string;
  goldDeep: string;
  table: string;
  centerBase: string;
}

const THEMES: Record<BoardSkin, BoardTheme> = {
  bois: {
    woodBase: '#78411f',
    woodDark: '#3f1e0c',
    woodLight: '#a35f30',
    woodGrain: '#2f1407',
    plate: '#f1e3c9',
    plateInner: '#fff8ea',
    cellA: '#faf1df',
    cellB: '#f0e2c8',
    gold: '#dfad4b',
    goldDeep: '#9e701f',
    table: '#1c1228',
    centerBase: '#f6ead4',
  },
  nuit: {
    woodBase: '#171f4c',
    woodDark: '#080c22',
    woodLight: '#2a3670',
    woodGrain: '#050816',
    plate: '#232b5a',
    plateInner: '#303b73',
    cellA: '#3e4a86',
    cellB: '#343f77',
    gold: '#f5c451',
    goldDeep: '#b17e25',
    table: '#100e22',
    centerBase: '#1b2450',
  },
  ivoire_or: {
    woodBase: '#dcc8a2',
    woodDark: '#a38354',
    woodLight: '#f8ecd3',
    woodGrain: '#947244',
    plate: '#f7ecd8',
    plateInner: '#fffaf0',
    cellA: '#fff9ec',
    cellB: '#f2e4cd',
    gold: '#d3a13d',
    goldDeep: '#9a6c1e',
    table: '#1a1327',
    centerBase: '#efe1c8',
  },
};

const START_COLORS: Record<number, Color> = { 0: 0, 13: 1, 26: 2, 39: 3 };
const HOME_AREA_CENTERS: Array<[number, number]> = [
  [-4.3, 4.3],
  [-4.3, -4.3],
  [4.3, -4.3],
  [4.3, 4.3],
];

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x1_0000_0000;
  };
}

/** Texture de bois procédurale : aucune image externe, aucun droit tiers. */
function makeWoodTexture(theme: BoardTheme): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rng = seeded(1337);

  const gradient = ctx.createLinearGradient(0, 0, 512, 512);
  gradient.addColorStop(0, theme.woodLight);
  gradient.addColorStop(0.45, theme.woodBase);
  gradient.addColorStop(1, theme.woodDark);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);

  // Quatre planches horizontales légèrement différentes.
  for (let plank = 0; plank < 4; plank += 1) {
    ctx.fillStyle = `rgba(0,0,0,${0.035 + rng() * 0.05})`;
    ctx.fillRect(0, plank * 128, 512, 126);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, plank * 128 + 127, 512, 1.5);
  }

  // Veines sinueuses.
  for (let i = 0; i < 120; i += 1) {
    const yBase = rng() * 512;
    const amp = 2 + rng() * 10;
    const freq = 0.006 + rng() * 0.014;
    const phase = rng() * Math.PI * 2;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 8) {
      const y = yBase + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 3.1 + phase) * amp * 0.25;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = theme.woodGrain;
    ctx.globalAlpha = 0.05 + rng() * 0.16;
    ctx.lineWidth = 0.6 + rng() * 2.2;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Quelques nœuds discrets.
  for (let i = 0; i < 5; i += 1) {
    const x = rng() * 512;
    const y = rng() * 512;
    const radius = 5 + rng() * 8;
    const knot = ctx.createRadialGradient(x, y, 1, x, y, radius * 2.4);
    knot.addColorStop(0, theme.woodGrain);
    knot.addColorStop(0.45, 'rgba(0,0,0,0.12)');
    knot.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = knot;
    ctx.beginPath();
    ctx.ellipse(x, y, radius * 2.5, radius, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1.3, 1.3);
  texture.anisotropy = 4;
  return texture;
}

function makeStarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? 0.28 : 0.12;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function makeTriangleGeometry(ax: number, az: number, bx: number, bz: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([ax, 0, az, bx, 0, bz, 0, 0, 0], 3),
  );
  geometry.computeVertexNormals();
  return geometry;
}

function Star({ x, z, color, metalness = 0.75, rotation = 0 }: { x: number; z: number; color: string; metalness?: number; rotation?: number }) {
  const geometry = useMemo(() => makeStarGeometry(), []);
  return (
    <mesh geometry={geometry} position={[x, 0.073, z]} rotation={[-Math.PI / 2, 0, rotation]} receiveShadow>
      <meshStandardMaterial
        color={color}
        metalness={metalness}
        roughness={0.26}
        side={THREE.DoubleSide}
        envMapIntensity={1.2}
      />
    </mesh>
  );
}

function YardSymbol({ color, x, z, y, gold }: { color: Color; x: number; z: number; y: number; gold: string }) {
  const material = (
    <meshStandardMaterial color={gold} metalness={0.8} roughness={0.25} envMapIntensity={1.3} />
  );
  if (color === 0) {
    return (
      <mesh position={[x, y, z]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <boxGeometry args={[0.34, 0.035, 0.34]} />
        {material}
      </mesh>
    );
  }
  if (color === 1) {
    return (
      <mesh position={[x, y, z]} rotation={[0, Math.PI, 0]} castShadow>
        <cylinderGeometry args={[0.27, 0.27, 0.035, 3]} />
        {material}
      </mesh>
    );
  }
  if (color === 2) {
    return (
      <mesh position={[x, y, z]} castShadow>
        <cylinderGeometry args={[0.23, 0.23, 0.035, 28]} />
        {material}
      </mesh>
    );
  }
  return (
    <mesh position={[x, y, z]} castShadow>
      <boxGeometry args={[0.38, 0.035, 0.38]} />
      {material}
    </mesh>
  );
}

export interface BoardModelProps {
  skin: BoardSkin;
  /** Affiche les étoiles des cases sûres (masqué en règles africaines où tout est capturable). */
  showSafe?: boolean;
}

/** Plateau de Ludo premium : bois verni, ivoire, dorures, symboes et étoiles. */
export function BoardModel({ skin, showSafe = true }: BoardModelProps) {
  const theme = THEMES[skin];
  const woodTexture = useMemo(() => makeWoodTexture(theme), [theme]);
  const triangles = useMemo(
    () => ({
      0: makeTriangleGeometry(-1.48, 1.48, 1.48, 1.48),
      2: makeTriangleGeometry(1.48, -1.48, -1.48, -1.48),
      3: makeTriangleGeometry(1.48, 1.48, 1.48, -1.48),
      1: makeTriangleGeometry(-1.48, -1.48, -1.48, 1.48),
    }),
    [],
  );

  const goldProps = {
    color: theme.gold,
    metalness: 0.88,
    roughness: 0.22,
    clearcoat: 0.4,
    envMapIntensity: 1.5,
  };

  return (
    <group>
      {/* Table et halo doré */}
      <mesh position={[0, -1.1, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[36, 64]} />
        <meshStandardMaterial color={theme.table} roughness={0.86} metalness={0.08} />
      </mesh>
      <mesh position={[0, -1.08, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[12.3, 0.04, 8, 120]} />
        <meshStandardMaterial color={theme.gold} metalness={0.85} roughness={0.3} transparent opacity={0.42} />
      </mesh>

      {/* Socle doré, plateau en bois verni, incrustation ivoire */}
      <RoundedBox args={[17.5, 0.42, 17.5]} radius={0.5} smoothness={4} position={[0, -0.85, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial {...goldProps} color={theme.goldDeep} metalness={0.82} roughness={0.3} />
      </RoundedBox>
      <RoundedBox args={[17.1, 0.55, 17.1]} radius={0.38} smoothness={5} position={[0, -0.5, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial
          map={woodTexture ?? undefined}
          color={woodTexture ? '#ffffff' : theme.woodBase}
          roughness={0.34}
          metalness={0.02}
          clearcoat={0.9}
          clearcoatRoughness={0.14}
          envMapIntensity={1.15}
        />
      </RoundedBox>
      <RoundedBox args={[15.55, 0.16, 15.55]} radius={0.18} smoothness={4} position={[0, -0.14, 0]} receiveShadow>
        <meshPhysicalMaterial color={theme.plate} roughness={0.48} metalness={0.02} clearcoat={0.35} clearcoatRoughness={0.35} />
      </RoundedBox>

      {/* Cadre en laiton */}
      {([
        [7.72, 0.02, 0, 0.17, 0.16, 15.3],
        [-7.72, 0.02, 0, 0.17, 0.16, 15.3],
        [0, 0.02, 7.72, 15.3, 0.16, 0.17],
        [0, 0.02, -7.72, 15.3, 0.16, 0.17],
      ] as Array<[number, number, number, number, number, number]>).map(([x, y, z, w, h, d], index) => (
        <RoundedBox key={index} args={[w, h, d]} radius={0.06} smoothness={3} position={[x, y, z]} castShadow>
          <meshPhysicalMaterial {...goldProps} />
        </RoundedBox>
      ))}
      {([
        [7.72, 7.72],
        [7.72, -7.72],
        [-7.72, 7.72],
        [-7.72, -7.72],
      ] as Array<[number, number]>).map(([x, z], index) => (
        <mesh key={index} position={[x, 0.07, z]} castShadow>
          <sphereGeometry args={[0.17, 20, 16]} />
          <meshPhysicalMaterial {...goldProps} />
        </mesh>
      ))}

      {/* Zones de base */}
      {([0, 1, 2, 3] as Color[]).map((color) => {
        const [cx, cz] = HOME_AREA_CENTERS[color]!;
        return (
          <group key={`base-${color}`} position={[cx, 0, cz]}>
            <RoundedBox args={[5.35, 0.11, 5.35]} radius={0.4} smoothness={5} position={[0, 0.01, 0]} receiveShadow castShadow>
              <meshPhysicalMaterial
                color={COLOR_HEX[color]}
                roughness={0.26}
                metalness={0.08}
                clearcoat={0.85}
                clearcoatRoughness={0.16}
                envMapIntensity={1.1}
              />
            </RoundedBox>
            <mesh position={[0, 0.085, 0]} receiveShadow>
              <cylinderGeometry args={[2.05, 2.05, 0.05, 56]} />
              <meshPhysicalMaterial color={theme.plateInner} roughness={0.38} clearcoat={0.45} clearcoatRoughness={0.3} />
            </mesh>
            <mesh position={[0, 0.105, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[2.06, 0.05, 12, 64]} />
              <meshPhysicalMaterial {...goldProps} />
            </mesh>
            <YardSymbol color={color} x={0} z={0} y={0.145} gold={theme.gold} />
          </group>
        );
      })}

      {/* Piste commune : 52 cases */}
      {TRACK_COORDS.map((coord, index) => {
        const [x, z] = gridToWorld(coord);
        const startColor = START_COLORS[index];
        const isStar = showSafe && STAR_CELLS.includes(index);
        const isStart = startColor !== undefined;
        const color = isStart ? COLOR_HEX[startColor] : index % 2 === 0 ? theme.cellA : theme.cellB;
        return (
          <group key={`track-${index}`}>
            <RoundedBox
              args={[0.86, isStart ? 0.1 : 0.075, 0.86]}
              radius={0.15}
              smoothness={3}
              position={[x, isStart ? 0.005 : -0.005, z]}
              receiveShadow
            >
              <meshPhysicalMaterial
                color={color}
                roughness={isStart ? 0.24 : 0.36}
                metalness={isStart ? 0.1 : 0.02}
                clearcoat={isStart ? 0.85 : 0.4}
                clearcoatRoughness={0.22}
                envMapIntensity={1.05}
              />
            </RoundedBox>
            {isStar && (
              <Star x={x} z={z} color={theme.gold} rotation={index * 0.6} />
            )}
            {isStart && showSafe && (
              <Star
                x={x}
                z={z}
                color={theme.plateInner}
                metalness={0.25}
                rotation={index * 0.35}
              />
            )}
          </group>
        );
      })}

      {/* Couloirs finaux colorés */}
      {([0, 1, 2, 3] as Color[]).map((color) =>
        HOME_LANE_COORDS[color].map((coord: GridCoord, laneIndex) => {
          const [x, z] = gridToWorld(coord);
          return (
            <RoundedBox
              key={`lane-${color}-${laneIndex}`}
              args={[0.86, 0.085, 0.86]}
              radius={0.15}
              smoothness={3}
              position={[x, 0.0, z]}
              receiveShadow
            >
              <meshPhysicalMaterial
                color={COLOR_HEX[color]}
                roughness={0.24}
                metalness={0.08}
                clearcoat={0.85}
                clearcoatRoughness={0.18}
                envMapIntensity={1.1}
              />
            </RoundedBox>
          );
        }),
      )}

      {/* Centre : base dorée et quatre flèches colorées */}
      <RoundedBox args={[3.12, 0.09, 3.12]} radius={0.1} smoothness={4} position={[0, -0.01, 0]} receiveShadow>
        <meshPhysicalMaterial color={theme.centerBase} roughness={0.4} clearcoat={0.5} />
      </RoundedBox>
      {[0, 1, 2, 3].map((index) => (
        <RoundedBox
          key={`center-frame-${index}`}
          args={index < 2 ? [3.2, 0.14, 0.09] : [0.09, 0.14, 3.2]}
          radius={0.03}
          smoothness={2}
          position={[index === 1 ? 0 : index === 0 ? 0 : index === 3 ? 1.58 : -1.58, 0.03, index === 0 ? 1.58 : index === 1 ? -1.58 : 0]}
        >
          <meshPhysicalMaterial {...goldProps} />
        </RoundedBox>
      ))}
      {([0, 1, 2, 3] as Color[]).map((color) => (
        <mesh key={`center-${color}`} geometry={triangles[color]} position={[0, 0.045, 0]} receiveShadow>
          <meshPhysicalMaterial
            color={COLOR_HEX[color]}
            roughness={0.24}
            metalness={0.08}
            clearcoat={0.85}
            clearcoatRoughness={0.16}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
      <mesh position={[0, 0.075, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.13, 0.07, 24]} />
        <meshPhysicalMaterial {...goldProps} />
      </mesh>
    </group>
  );
}

export { THEMES as BOARD_THEMES };
