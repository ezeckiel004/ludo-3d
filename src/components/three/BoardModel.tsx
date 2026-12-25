'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBox } from '@react-three/drei';
import {
  BASE_SLOTS,
  HOME_AREAS,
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
  tableWood: string;
  tableDark: string;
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
    woodBase: '#8c4a22',
    woodDark: '#3c1c0b',
    woodLight: '#c8823f',
    woodGrain: '#2a1206',
    tableWood: '#7a3f1c',
    tableDark: '#2f1609',
    plate: '#efd9b6',
    plateInner: '#fdf8ee',
    cellA: '#fffaf0',
    cellB: '#f1e0c2',
    gold: '#ecb955',
    goldDeep: '#a87a2a',
    table: '#1c1228',
    centerBase: '#fbf1e0',
  },
  nuit: {
    woodBase: '#1b2454',
    woodDark: '#080c22',
    woodLight: '#33417f',
    woodGrain: '#050816',
    tableWood: '#202a5c',
    tableDark: '#0a0f28',
    plate: '#20285a',
    plateInner: '#2f3a74',
    cellA: '#41508f',
    cellB: '#36427d',
    gold: '#f5c451',
    goldDeep: '#b17e25',
    table: '#100e22',
    centerBase: '#1b2450',
  },
  ivoire_or: {
    woodBase: '#dcc8a2',
    woodDark: '#9c7c4d',
    woodLight: '#f8ecd3',
    woodGrain: '#8a6a3d',
    tableWood: '#cbb388',
    tableDark: '#8a6f46',
    plate: '#f8eedb',
    plateInner: '#fffaf0',
    cellA: '#fffaf0',
    cellB: '#f1e2c8',
    gold: '#d8a63f',
    goldDeep: '#9a6c1e',
    table: '#1a1327',
    centerBase: '#efe1c8',
  },
};

const START_COLORS: Record<number, Color> = { 0: 0, 13: 1, 26: 2, 39: 3 };

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x1_0000_0000;
  };
}

function shade(hex: string, amount: number): string {
  const color = new THREE.Color(hex);
  const target = amount >= 0 ? new THREE.Color('#ffffff') : new THREE.Color('#000000');
  return '#' + color.lerp(target, Math.abs(amount)).getHexString();
}

interface WoodOptions {
  size?: number;
  planks?: number;
  seed?: number;
  repeat?: number;
  /** Contraste des veines (0..1). */
  grain?: number;
}

/** Texture de bois verni procédurale : planches, veines sinueuses et nœuds (aucune image externe). */
function makeWoodTexture(theme: BoardTheme, opts: WoodOptions = {}): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = opts.size ?? 1024;
  const planks = opts.planks ?? 4;
  const grainStrength = opts.grain ?? 1;
  const rng = seeded(opts.seed ?? 1337);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = theme.woodBase;
  ctx.fillRect(0, 0, size, size);
  // Modelé doux (pas de dégradé périodique) : lumière en haut, ombre en bas.
  const sheen = ctx.createLinearGradient(0, 0, 0, size);
  sheen.addColorStop(0, 'rgba(255,236,205,0.12)');
  sheen.addColorStop(0.5, 'rgba(0,0,0,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);

  // Planches : teinte légèrement différente et rainure sombre entre elles.
  const plankH = size / planks;
  for (let plank = 0; plank < planks; plank += 1) {
    const y0 = plank * plankH;
    const tint = rng();
    ctx.fillStyle = tint > 0.5 ? `rgba(255,236,205,${(tint - 0.5) * 0.16})` : `rgba(0,0,0,${(0.5 - tint) * 0.24})`;
    ctx.fillRect(0, y0, size, plankH);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(0, y0 + plankH - 4, size, 4);
    ctx.fillStyle = 'rgba(255,240,214,0.08)';
    ctx.fillRect(0, y0 + plankH, size, 1.2);
  }

  // Veines longues et sinueuses, dans les deux sens de luminosité.
  const lines = Math.round(150 * grainStrength);
  for (let i = 0; i < lines; i += 1) {
    const yBase = rng() * size;
    const amp = 2 + rng() * 13;
    const freq = 0.004 + rng() * 0.012;
    const phase = rng() * Math.PI * 2;
    const light = rng() > 0.72;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 6) {
      const y =
        yBase +
        Math.sin(x * freq + phase) * amp +
        Math.sin(x * freq * 3.3 + phase * 1.7) * amp * 0.28 +
        Math.sin(x * freq * 0.45 + phase) * amp * 0.7;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = light ? shade(theme.woodLight, 0.35) : theme.woodGrain;
    ctx.globalAlpha = (light ? 0.07 : 0.12) + rng() * (light ? 0.1 : 0.22) * grainStrength;
    ctx.lineWidth = 1 + rng() * 3.4;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Fines stries pour la finesse du grain.
  const fine = Math.round(360 * grainStrength);
  for (let i = 0; i < fine; i += 1) {
    const y = rng() * size;
    const x0 = rng() * size;
    const len = size * (0.15 + rng() * 0.7);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.bezierCurveTo(x0 + len * 0.33, y + (rng() - 0.5) * 6, x0 + len * 0.66, y + (rng() - 0.5) * 6, x0 + len, y + (rng() - 0.5) * 4);
    ctx.strokeStyle = rng() > 0.5 ? theme.woodLight : theme.woodGrain;
    ctx.globalAlpha = 0.06 + rng() * 0.14;
    ctx.lineWidth = 0.7 + rng() * 1.6;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Quelques nœuds discrets.
  const knots = Math.round(7 * grainStrength);
  for (let i = 0; i < knots; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = 6 + rng() * 10;
    const knot = ctx.createRadialGradient(x, y, 1, x, y, radius * 2.6);
    knot.addColorStop(0, theme.woodGrain);
    knot.addColorStop(0.4, 'rgba(0,0,0,0.2)');
    knot.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = knot;
    ctx.beginPath();
    ctx.ellipse(x, y, radius * 2.8, radius * 1.05, 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  const repeat = opts.repeat ?? 1;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 8;
  return texture;
}

/** Boîte dont les UV sont exprimées en unités monde (1 tuile de texture = uUnit × vUnit). */
function woodBox(w: number, h: number, d: number, uUnit: number, vUnit: number, vSide = vUnit): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  // Ordre des faces : +x, -x, +y, -y, +z, -z (4 sommets chacune).
  const dims: Array<[number, number]> = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let face = 0; face < 6; face += 1) {
    const [du, dv] = dims[face]!;
    const vScale = face === 2 || face === 3 ? vUnit : vSide;
    for (let i = 0; i < 4; i += 1) {
      const k = face * 4 + i;
      uv.setXY(k, (uv.getX(k) * du) / uUnit, (uv.getY(k) * dv) / vScale);
    }
  }
  uv.needsUpdate = true;
  return geometry;
}

function makeStarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? 0.3 : 0.13;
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
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([ax, 0, az, bx, 0, bz, 0, 0, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
  geometry.computeVertexNormals();
  return geometry;
}

function Star({ x, y, z, color, metalness = 0.7, rotation = 0 }: { x: number; y: number; z: number; color: string; metalness?: number; rotation?: number }) {
  const geometry = useMemo(() => makeStarGeometry(), []);
  return (
    <mesh geometry={geometry} position={[x, y, z]} rotation={[-Math.PI / 2, 0, rotation]} receiveShadow>
      <meshStandardMaterial color={color} metalness={metalness} roughness={0.28} side={THREE.DoubleSide} envMapIntensity={1.2} />
    </mesh>
  );
}

function YardSymbol({ color, x, z, y, gold }: { color: Color; x: number; z: number; y: number; gold: string }) {
  const material = <meshStandardMaterial color={gold} metalness={0.8} roughness={0.24} envMapIntensity={1.4} />;
  if (color === 0) {
    return (
      <mesh position={[x, y, z]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <boxGeometry args={[0.36, 0.04, 0.36]} />
        {material}
      </mesh>
    );
  }
  if (color === 1) {
    return (
      <mesh position={[x, y, z]} rotation={[0, Math.PI, 0]} castShadow>
        <cylinderGeometry args={[0.29, 0.29, 0.04, 3]} />
        {material}
      </mesh>
    );
  }
  if (color === 2) {
    return (
      <mesh position={[x, y, z]} castShadow>
        <cylinderGeometry args={[0.25, 0.25, 0.04, 32]} />
        {material}
      </mesh>
    );
  }
  return (
    <mesh position={[x, y, z]} castShadow>
      <boxGeometry args={[0.4, 0.04, 0.4]} />
      {material}
    </mesh>
  );
}

const GOLD_TRIM: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [
  { pos: [7.88, 0.105, 0], size: [0.1, 0.04, 15.1] },
  { pos: [-7.88, 0.105, 0], size: [0.1, 0.04, 15.1] },
  { pos: [0, 0.105, 7.88], size: [15.1, 0.04, 0.1] },
  { pos: [0, 0.105, -7.88], size: [15.1, 0.04, 0.1] },
];

const GOLD_CORNERS: Array<[number, number]> = [
  [7.99, 7.99],
  [7.99, -7.99],
  [-7.99, 7.99],
  [-7.99, -7.99],
];

export interface BoardModelProps {
  skin: BoardSkin;
  /** Affiche les étoiles des cases sûres (masqué en règles africaines où tout est capturable). */
  showSafe?: boolean;
}

/** Plateau de Ludo sur table en bois verni : cadre à veines visibles, coins dorés, ivoire et couleurs vives. */
export function BoardModel({ skin, showSafe = true }: BoardModelProps) {
  const theme = THEMES[skin];

  const textures = useMemo(
    () => ({
      frame: makeWoodTexture(theme, { size: 1024, planks: 2, seed: 1337, repeat: 1, grain: 1.3 }),
      table: makeWoodTexture(theme, { size: 1024, planks: 4, seed: 90210, repeat: 1, grain: 1.5 }),
    }),
    [theme],
  );

  const frameWood = useMemo(
    () => ({
      map: textures.frame ?? undefined,
      bumpMap: textures.frame ?? undefined,
      bumpScale: 0.045,
      color: textures.frame ? '#ffffff' : theme.woodBase,
      roughness: 0.3,
      metalness: 0.03,
      clearcoat: 0.8,
      clearcoatRoughness: 0.16,
      envMapIntensity: 0.85,
      reflectivity: 0.6,
    }),
    [theme, textures.frame],
  );

  const tableWood = useMemo(
    () => ({
      map: textures.table ?? undefined,
      bumpMap: textures.table ?? undefined,
      bumpScale: 0.04,
      color: textures.table ? shade('#ffffff', 0) : theme.tableWood,
      roughness: 0.74,
      metalness: 0.02,
      clearcoat: 0.05,
      clearcoatRoughness: 0.7,
      envMapIntensity: 0.12,
    }),
    [theme, textures.table],
  );

  // Teinte de la table : plus sombre que le cadre pour faire ressortir le plateau.
  const tableTint = useMemo(() => new THREE.Color('#ffffff'), []);

  // Géométries à UV monde : veines et planches visibles à la bonne échelle.
  const tableGeo = useMemo(() => woodBox(30, 0.5, 24.6, 4.2, 14, 5), []);
  const frameGeos = useMemo(
    () => ({
      long: woodBox(16.6, 0.36, 0.62, 2.8, 3.3, 3.3),
      side: woodBox(0.62, 0.36, 15.36, 2.8, 3.3, 3.3),
    }),
    [],
  );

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
    metalness: 0.9,
    roughness: 0.24,
    clearcoat: 0.5,
    envMapIntensity: 0.7,
  };

  return (
    <group>
      {/* Table en bois verni (planches visibles) */}
      <mesh geometry={tableGeo} position={[0, -0.75, 2.7]} castShadow receiveShadow>
        <meshPhysicalMaterial {...tableWood} color={textures.table ? tableTint : theme.tableWood} />
      </mesh>
      {/* Tablier de la table, plonge vers l'eau */}
      <mesh position={[0, -1.95, 2.7]} receiveShadow>
        <boxGeometry args={[29.2, 2.0, 23.8]} />
        <meshStandardMaterial color={shade(theme.tableDark, -0.1)} roughness={0.82} metalness={0.04} />
      </mesh>
      <mesh position={[0, -0.52, 2.7]}>
        <boxGeometry args={[29.9, 0.06, 24.5]} />
        <meshPhysicalMaterial color={theme.goldDeep} metalness={0.85} roughness={0.3} envMapIntensity={1.3} />
      </mesh>

      {/* Surface de jeu en ivoire */}
      <RoundedBox args={[15.56, 0.3, 15.56]} radius={0.1} smoothness={4} position={[0, -0.15, 0]} receiveShadow>
        <meshPhysicalMaterial color={theme.plate} roughness={0.42} metalness={0.02} clearcoat={0.45} clearcoatRoughness={0.3} envMapIntensity={0.9} />
      </RoundedBox>

      {/* Cadre du plateau : quatre barres en bois verni autour de la surface (rien ne couvre les cases) */}
      {([0, 1, 2, 3] as const).map((side) => {
        const horizontal = side < 2;
        const sign = side % 2 === 0 ? 1 : -1;
        return (
          <mesh
            key={`frame-${side}`}
            geometry={horizontal ? frameGeos.long : frameGeos.side}
            position={horizontal ? [0, -0.08, sign * 7.99] : [sign * 7.99, -0.08, 0]}
            castShadow
            receiveShadow
          >
            <meshPhysicalMaterial {...frameWood} />
          </mesh>
        );
      })}

      {/* Filet doré sur le cadre et coins dorés */}
      {GOLD_TRIM.map((trim, index) => (
        <RoundedBox key={`trim-${index}`} args={trim.size} radius={0.02} smoothness={2} position={trim.pos} castShadow>
          <meshPhysicalMaterial {...goldProps} />
        </RoundedBox>
      ))}
      {GOLD_CORNERS.map(([x, z], index) => (
        <group key={`corner-${index}`}>
          <RoundedBox args={[0.92, 0.14, 0.92]} radius={0.06} smoothness={4} position={[x, 0.03, z]} castShadow>
            <meshPhysicalMaterial {...goldProps} />
          </RoundedBox>
          <mesh position={[x, 0.17, z]} castShadow>
            <sphereGeometry args={[0.14, 24, 18]} />
            <meshPhysicalMaterial {...goldProps} />
          </mesh>
        </group>
      ))}

      {/* Zones de base : fond coloré, disque ivoire, anneau doré, emplacements des pions */}
      {([0, 1, 2, 3] as Color[]).map((color) => {
        const area = HOME_AREAS[color];
        const cx = (area.minX + area.maxX) / 2;
        const cz = (area.minZ + area.maxZ) / 2;
        return (
          <group key={`base-${color}`} position={[cx, 0, cz]}>
            <RoundedBox args={[5.4, 0.08, 5.4]} radius={0.035} smoothness={4} position={[0, 0.04, 0]} receiveShadow castShadow>
              <meshPhysicalMaterial
                color={COLOR_HEX[color]}
                roughness={0.24}
                metalness={0.06}
                clearcoat={0.9}
                clearcoatRoughness={0.14}
                envMapIntensity={1.15}
              />
            </RoundedBox>
            <mesh position={[0, 0.086, 0]} receiveShadow>
              <cylinderGeometry args={[2.1, 2.1, 0.02, 64]} />
              <meshPhysicalMaterial color={theme.plateInner} roughness={0.36} clearcoat={0.5} clearcoatRoughness={0.28} envMapIntensity={0.9} />
            </mesh>
            <mesh position={[0, 0.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[2.12, 0.05, 12, 72]} />
              <meshPhysicalMaterial {...goldProps} />
            </mesh>
            {BASE_SLOTS[color].map(([sx, sz], slotIndex) => (
              <mesh key={`slot-${slotIndex}`} position={[sx - cx, 0.102, sz - cz]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.43, 0.028, 10, 40]} />
                <meshPhysicalMaterial {...goldProps} roughness={0.3} />
              </mesh>
            ))}
            <YardSymbol color={color} x={0} z={0} y={0.104} gold={theme.gold} />
          </group>
        );
      })}

      {/* Piste commune : 52 cases nettes et bien séparées */}
      {TRACK_COORDS.map((coord, index) => {
        const [x, z] = gridToWorld(coord);
        const startColor = START_COLORS[index];
        const isStar = showSafe && STAR_CELLS.includes(index);
        const isStart = startColor !== undefined;
        const color = isStart ? COLOR_HEX[startColor] : index % 2 === 0 ? theme.cellA : theme.cellB;
        const height = isStart ? 0.1 : 0.07;
        return (
          <group key={`track-${index}`}>
            <RoundedBox
              args={[0.88, height, 0.88]}
              radius={height * 0.42}
              smoothness={3}
              position={[x, height / 2, z]}
              receiveShadow
            >
              <meshPhysicalMaterial
                color={color}
                roughness={isStart ? 0.2 : 0.34}
                metalness={isStart ? 0.08 : 0.02}
                clearcoat={isStart ? 0.95 : 0.45}
                clearcoatRoughness={0.2}
                envMapIntensity={isStart ? 1.25 : 1.0}
              />
            </RoundedBox>
            {isStar && <Star x={x} y={0.072} z={z} color={theme.gold} rotation={index * 0.6} />}
            {isStart && showSafe && <Star x={x} y={0.102} z={z} color={theme.plateInner} metalness={0.25} rotation={index * 0.35} />}
            {isStart && !showSafe && (
              <mesh position={[x, 0.102, z]} rotation={[-Math.PI / 2, 0, index * 0.35]}>
                <ringGeometry args={[0.2, 0.3, 32]} />
                <meshBasicMaterial color="#fff6e5" toneMapped={false} transparent opacity={0.92} />
              </mesh>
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
              args={[0.88, 0.07, 0.88]}
              radius={0.03}
              smoothness={3}
              position={[x, 0.035, z]}
              receiveShadow
            >
              <meshPhysicalMaterial
                color={COLOR_HEX[color]}
                roughness={0.22}
                metalness={0.06}
                clearcoat={0.9}
                clearcoatRoughness={0.16}
                envMapIntensity={1.2}
              />
            </RoundedBox>
          );
        }),
      )}

      {/* Centre : base dorée, cadre et quatre flèches colorées */}
      <RoundedBox args={[3.12, 0.08, 3.12]} radius={0.03} smoothness={3} position={[0, 0.04, 0]} receiveShadow>
        <meshPhysicalMaterial color={theme.centerBase} roughness={0.38} clearcoat={0.5} envMapIntensity={0.9} />
      </RoundedBox>
      {([0, 1, 2, 3] as Color[]).map((color) => (
        <mesh key={`center-${color}`} geometry={triangles[color]} position={[0, 0.084, 0]}>
          <meshPhysicalMaterial
            color={COLOR_HEX[color]}
            roughness={0.22}
            metalness={0.06}
            clearcoat={0.9}
            clearcoatRoughness={0.15}
            envMapIntensity={1.2}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
      {[0, 1, 2, 3].map((index) => (
        <RoundedBox
          key={`center-frame-${index}`}
          args={index < 2 ? [3.2, 0.1, 0.09] : [0.09, 0.1, 3.2]}
          radius={0.03}
          smoothness={2}
          position={[
            index === 3 ? 1.58 : index === 2 ? -1.58 : 0,
            0.06,
            index === 0 ? 1.58 : index === 1 ? -1.58 : 0,
          ]}
          castShadow
        >
          <meshPhysicalMaterial {...goldProps} />
        </RoundedBox>
      ))}
      <mesh position={[0, 0.1, 0]} castShadow>
        <cylinderGeometry args={[0.135, 0.135, 0.06, 28]} />
        <meshPhysicalMaterial {...goldProps} />
      </mesh>
    </group>
  );
}

export { THEMES as BOARD_THEMES };
