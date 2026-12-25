'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { QualityProfile } from '@/lib/quality';

/** Position de la caméra, pour placer le décor en fonction du cadrage (paysage ou portrait). */
export interface DecorCamera {
  y: number;
  z: number;
  /** Champ de vision vertical en radians. */
  fov: number;
}

const DEG = Math.PI / 180;
const WATER_Y = -1.6;

/** Le soleil reste à la même place à l'écran (fraction du demi-champ horizontal), quel que soit le format. */
export const SUN_AZ_FRACTION = 0.32;
export const SUN_ELEVATION_DEG = 1.5;

export function sunDirectionFor(camera: DecorCamera, aspect: number): THREE.Vector3 {
  const az = SUN_AZ_FRACTION * halfHfov(camera, aspect);
  const el = SUN_ELEVATION_DEG * DEG;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x1_0000_0000;
  };
}

function halfHfov(camera: DecorCamera, aspect: number): number {
  return Math.atan(Math.tan(camera.fov / 2) * Math.max(0.3, aspect));
}

/** Point placé par azimut (fraction du demi-champ horizontal) et hauteur angulaire au-dessus de l'horizon. */
function atAngle(camera: DecorCamera, aspect: number, sign: number, frac: number, dist: number, elevDeg: number): THREE.Vector3 {
  const az = sign * frac * halfHfov(camera, aspect);
  return new THREE.Vector3(
    dist * Math.sin(az),
    camera.y + dist * Math.tan(elevDeg * DEG),
    camera.z - dist * Math.cos(az),
  );
}

/* -------------------------------------------------------------------------- */
/*  Palmiers                                                                   */
/* -------------------------------------------------------------------------- */

function makeFrondGeometry(length: number, width: number): THREE.BufferGeometry {
  const rows = 14;
  const cols = 3;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let r = 0; r <= rows; r += 1) {
    const t = r / rows;
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.04)), 0.55);
    const half = (width / 2) * env;
    const cx = t * length;
    const cy = Math.sin(Math.PI * Math.pow(t, 0.8)) * length * 0.24 - Math.pow(t, 2.2) * length * 0.62;
    const fold = width * 0.24 * env;
    for (let c = 0; c < cols; c += 1) {
      const s = c - 1;
      positions.push(cx, cy - Math.abs(s) * fold - (s === 0 ? 0.02 : 0), s * half);
    }
  }
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

interface FrondSpec {
  angle: number;
  pitch: number;
  length: number;
  shade: 0 | 1;
  phase: number;
}

function Palm({
  camera,
  aspect,
  side,
  quality,
  reducedMotion,
  phase,
}: {
  camera: DecorCamera;
  aspect: number;
  side: number;
  quality: QualityProfile;
  reducedMotion: boolean;
  phase: number;
}) {
  const crown = useMemo(() => atAngle(camera, aspect, side, 1.0, 58, 2.6), [camera, aspect, side]);
  const baseX = crown.x - side * 1.6;
  const trunkGeo = useMemo(() => {
    const p0 = new THREE.Vector3(baseX, WATER_Y - 8, crown.z);
    const p1 = new THREE.Vector3(baseX + side * 0.5, (WATER_Y - 8 + crown.y) / 2, crown.z);
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, crown.clone());
    return new THREE.TubeGeometry(curve, 14, 0.52, 8, false);
  }, [baseX, crown, side]);

  const frondGeo = useMemo(() => makeFrondGeometry(1, 0.48), []);
  const leafMaterial = useMemo<[THREE.MeshStandardMaterial, THREE.MeshStandardMaterial]>(
    () => [
      new THREE.MeshStandardMaterial({ color: '#1f7a40', emissive: '#0c3520', emissiveIntensity: 0.65, roughness: 0.62, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ color: '#176233', emissive: '#092a19', emissiveIntensity: 0.55, roughness: 0.66, side: THREE.DoubleSide }),
    ],
    [],
  );

  const specs = useMemo<FrondSpec[]>(() => {
    const count = quality.tier === 'low' ? 8 : 11;
    const rng = seeded(side > 0 ? 31 : 67);
    return Array.from({ length: count }, (_, i) => {
      const t = i / (count - 1);
      const angle = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.3;
      const pitch = THREE.MathUtils.lerp(0.62, -0.32, t) + (rng() - 0.5) * 0.12;
      return {
        angle,
        pitch,
        length: THREE.MathUtils.lerp(8.2, 6.9, rng()),
        shade: (i % 2) as 0 | 1,
        phase: rng() * Math.PI * 2,
      };
    });
  }, [quality.tier, side]);

  const frondRefs = useRef<Array<THREE.Mesh | null>>([]);
  const crownRef = useRef<THREE.Group>(null);

  useFrame(() => {
    const group = crownRef.current;
    if (group && !reducedMotion) {
      const t = performance.now() / 1000;
      group.rotation.z = Math.sin(t * 0.85 + phase) * 0.028;
      group.rotation.x = Math.cos(t * 0.6 + phase) * 0.02;
      for (let i = 0; i < specs.length; i += 1) {
        const mesh = frondRefs.current[i];
        if (!mesh) continue;
        mesh.rotation.z = specs[i]!.pitch + Math.sin(t * 1.7 + phase + specs[i]!.phase) * 0.06;
        mesh.rotation.y = Math.sin(t * 0.9 + specs[i]!.phase) * 0.05;
      }
    }
  });

  return (
    <group>
      <mesh geometry={trunkGeo} castShadow={false}>
        <meshStandardMaterial color="#4c2c19" roughness={0.9} metalness={0} />
      </mesh>
      {/* Anneaux du tronc */}
      {[0.25, 0.5, 0.75].map((k, i) => (
        <mesh
          key={i}
          position={[
            THREE.MathUtils.lerp(baseX, crown.x, k) - side * 0.25 * Math.sin(Math.PI * k),
            THREE.MathUtils.lerp(WATER_Y - 8, crown.y, k),
            crown.z,
          ]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <torusGeometry args={[0.55, 0.07, 6, 14]} />
          <meshStandardMaterial color="#3a2012" roughness={0.95} />
        </mesh>
      ))}
      <group ref={crownRef} position={[crown.x, crown.y, crown.z]}>
        {specs.map((spec, i) => (
          <group key={i} rotation={[0, spec.angle, 0]}>
            <mesh
              ref={(el) => {
                frondRefs.current[i] = el;
              }}
              geometry={frondGeo}
              scale={[spec.length, spec.length, spec.length]}
              rotation={[0, 0, spec.pitch]}
            >
              <primitive object={leafMaterial[spec.shade]} attach="material" />
            </mesh>
          </group>
        ))}
        {/* Noix de coco */}
        {[0, 1, 2].map((i) => {
          const a = i * 2.1 + (side > 0 ? 0.4 : 1.7);
          return (
            <mesh key={`coco-${i}`} position={[Math.cos(a) * 0.62, -0.55, Math.sin(a) * 0.62]}>
              <sphereGeometry args={[0.38, 14, 10]} />
              <meshStandardMaterial color="#4a2a14" roughness={0.85} emissive="#2a1508" emissiveIntensity={0.35} />
            </mesh>
          );
        })}
        {/* Cœur du palmier */}
        <mesh position={[0, -0.1, 0]}>
          <sphereGeometry args={[0.5, 12, 10]} />
          <meshStandardMaterial color="#3f2415" roughness={0.9} />
        </mesh>
      </group>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Guirlande                                                                  */
/* -------------------------------------------------------------------------- */

function Garland({
  camera,
  aspect,
  quality,
  reducedMotion,
}: {
  camera: DecorCamera;
  aspect: number;
  quality: QualityProfile;
  reducedMotion: boolean;
}) {
  const { curve, bulbs } = useMemo(() => {
    const left = atAngle(camera, aspect, -1, 0.93, 57, 1.1);
    const right = atAngle(camera, aspect, 1, 0.93, 57, 1.1);
    const mid = atAngle(camera, aspect, 0, 0.93, 57, -1.35);
    const control = mid.clone().multiplyScalar(2).sub(left.clone().add(right).multiplyScalar(0.5));
    const c = new THREE.QuadraticBezierCurve3(left, control, right);
    const count = quality.tier === 'low' ? 10 : 16;
    const positions = Array.from({ length: count }, (_, i) => c.getPoint(THREE.MathUtils.lerp(0.035, 0.965, i / (count - 1))));
    return { curve: c, bulbs: positions };
  }, [camera, aspect, quality.tier]);

  const wireGeo = useMemo(() => new THREE.TubeGeometry(curve, 36, 0.045, 5, false), [curve]);
  const bulbGeo = useMemo(() => new THREE.SphereGeometry(0.3, 12, 10), []);
  const bulbMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.85, 0.9) }), []);
  const bulbRefs = useRef<Array<THREE.Mesh | null>>([]);

  useFrame(() => {
    if (reducedMotion) return;
    const t = performance.now() / 1000;
    for (let i = 0; i < bulbs.length; i += 1) {
      const mesh = bulbRefs.current[i];
      if (!mesh) continue;
      const twinkle = 1 + Math.sin(t * 1.6 + i * 1.3) * 0.12;
      mesh.scale.setScalar(twinkle);
    }
  });

  return (
    <group>
      <mesh geometry={wireGeo}>
        <meshStandardMaterial color="#2a1a12" roughness={0.9} metalness={0} />
      </mesh>
      {bulbs.map((p, i) => (
        <group key={i} position={[p.x, p.y - 0.32, p.z]}>
          <mesh
            ref={(el) => {
              bulbRefs.current[i] = el;
            }}
            geometry={bulbGeo}
            material={bulbMat}
          />
          <mesh position={[0, 0.27, 0]}>
            <cylinderGeometry args={[0.09, 0.12, 0.14, 8]} />
            <meshStandardMaterial color="#241610" roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Pirogue, pêcheur et sillage                                                */
/* -------------------------------------------------------------------------- */

const WAKE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WAKE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    // vUv.x : 0 au bateau, 1 au bout du sillage.
    float along = pow(1.0 - vUv.x, 1.6);
    float across = pow(1.0 - abs(vUv.y - 0.5) * 2.0, 1.8);
    float shimmer = 0.75 + 0.25 * sin(uTime * 1.8 + vUv.x * 14.0);
    float alpha = along * across * uOpacity * shimmer;
    gl_FragColor = vec4(vec3(1.0, 0.86, 0.72), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function Pirogue({
  camera,
  aspect,
  reducedMotion,
}: {
  camera: DecorCamera;
  aspect: number;
  reducedMotion: boolean;
}) {
  const base = useMemo(() => atAngle(camera, aspect, -1, 0.46, 48, 0), [camera, aspect]);
  const boatRef = useRef<THREE.Group>(null);
  const wakeRefs = useRef<Array<THREE.ShaderMaterial | null>>([]);
  const wakeGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(8.5, 1.5, 1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  useFrame(() => {
    const boat = boatRef.current;
    if (!boat || reducedMotion) return;
    const t = performance.now() / 1000;
    const drift = Math.sin(t * 0.14) * 1.6;
    boat.position.x = base.x + drift;
    boat.position.y = WATER_Y + 0.34 + Math.sin(t * 0.9) * 0.05;
    boat.rotation.z = Math.sin(t * 0.75) * 0.035;
    boat.rotation.y = Math.cos(t * 0.14) * 0.05;
    for (const mat of wakeRefs.current) if (mat) mat.uniforms.uTime!.value = t;
  });

  const wakeA = useMemo(() => ({ uTime: { value: 0 }, uOpacity: { value: 0.42 } }), []);
  const wakeB = useMemo(() => ({ uTime: { value: 0 }, uOpacity: { value: 0.3 } }), []);

  return (
    <group>
      {/* Sillage en V derrière la pirogue */}
      <mesh geometry={wakeGeo} position={[base.x + 7.4, WATER_Y + 0.04, base.z + 0.7]} rotation={[0, 0.17, 0]} scale={[1.15, 1, 1.2]}>
        <shaderMaterial
          ref={(el) => {
            wakeRefs.current[0] = el;
          }}
          uniforms={wakeA}
          vertexShader={WAKE_VERTEX}
          fragmentShader={WAKE_FRAGMENT}
          transparent
          depthWrite={false}
        />
      </mesh>
      <mesh geometry={wakeGeo} position={[base.x + 6.9, WATER_Y + 0.035, base.z - 0.6]} rotation={[0, -0.15, 0]} scale={[0.95, 1, 1.0]}>
        <shaderMaterial
          ref={(el) => {
            wakeRefs.current[1] = el;
          }}
          uniforms={wakeB}
          vertexShader={WAKE_VERTEX}
          fragmentShader={WAKE_FRAGMENT}
          transparent
          depthWrite={false}
        />
      </mesh>

      <group ref={boatRef} position={[base.x, WATER_Y + 0.34, base.z]} scale={1.3}>
        {/* Coque */}
        <mesh scale={[3.3, 0.6, 0.82]}>
          <sphereGeometry args={[1, 24, 14]} />
          <meshStandardMaterial color="#3a2314" roughness={0.75} metalness={0.05} />
        </mesh>
        {/* Bordure */}
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.5, 0]} scale={[3.05, 0.74, 1]}>
          <torusGeometry args={[1, 0.075, 8, 44]} />
          <meshStandardMaterial color="#a46c3a" roughness={0.6} emissive="#4a2a12" emissiveIntensity={0.3} />
        </mesh>
        {/* Intérieur sombre */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.49, 0]} scale={[2.95, 0.68, 1]}>
          <circleGeometry args={[1, 36]} />
          <meshStandardMaterial color="#1d120c" roughness={0.95} />
        </mesh>
        {/* Pêcheur assis */}
        <group position={[-1.35, 0.5, 0]}>
          <mesh position={[0, 0.42, 0]}>
            <cylinderGeometry args={[0.2, 0.32, 0.86, 12]} />
            <meshStandardMaterial color="#e0aa3e" roughness={0.7} emissive="#6a4a12" emissiveIntensity={0.25} />
          </mesh>
          <mesh position={[0, 1.0, 0]}>
            <sphereGeometry args={[0.17, 14, 12]} />
            <meshStandardMaterial color="#5b3a22" roughness={0.8} />
          </mesh>
          <mesh position={[0, 1.2, 0]}>
            <coneGeometry args={[0.4, 0.3, 18]} />
            <meshStandardMaterial color="#ecd494" roughness={0.75} emissive="#6a5a2a" emissiveIntensity={0.25} />
          </mesh>
          {/* Pagaie */}
          <mesh position={[0.62, 0.55, 0.2]} rotation={[0, 0, -0.55]}>
            <cylinderGeometry args={[0.035, 0.035, 2.3, 8]} />
            <meshStandardMaterial color="#8a5a2c" roughness={0.7} />
          </mesh>
          {/* Bras */}
          <mesh position={[0.28, 0.62, 0.18]} rotation={[0, 0, -1.05]}>
            <cylinderGeometry args={[0.07, 0.07, 0.7, 8]} />
            <meshStandardMaterial color="#5b3a22" roughness={0.8} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Oiseaux                                                                    */
/* -------------------------------------------------------------------------- */

function Birds({ camera, aspect, quality, reducedMotion }: { camera: DecorCamera; aspect: number; quality: QualityProfile; reducedMotion: boolean }) {
  const count = quality.tier === 'low' ? 2 : 4;
  const birds = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        pos: atAngle(camera, aspect, 1, 0.2 + i * 0.14, 66, 2.5 + (i % 2) * 0.5),
        phase: i * 1.7,
        size: 0.9 + (i % 3) * 0.18,
        speed: 0.5 + (i % 2) * 0.15,
      })),
    [camera, aspect, count],
  );
  const refs = useRef<Array<THREE.Group | null>>([]);
  const wingRefs = useRef<Array<Array<THREE.Mesh | null>>>([]);
  const wingMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#241a3c', side: THREE.DoubleSide }), []);

  useFrame(() => {
    if (reducedMotion) return;
    const t = performance.now() / 1000;
    birds.forEach((b, i) => {
      const group = refs.current[i];
      if (!group) return;
      group.position.x = b.pos.x + Math.sin(t * 0.16 * b.speed + b.phase) * 7;
      group.position.y = b.pos.y + Math.sin(t * 0.7 + b.phase) * 0.25;
      const flap = Math.sin(t * 5.2 * b.speed + b.phase) * 0.55;
      const wings = wingRefs.current[i];
      if (!wings) return;
      if (wings[0]) wings[0].rotation.z = 0.25 + flap;
      if (wings[1]) wings[1].rotation.z = -0.25 - flap;
    });
  });

  return (
    <group>
      {birds.map((b, i) => (
        <group
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          position={b.pos}
          scale={b.size}
        >
          <mesh
            ref={(el) => {
              wingRefs.current[i] = [el, wingRefs.current[i]?.[1] ?? null];
            }}
            position={[0.55, 0, 0]}
            material={wingMat}
          >
            <planeGeometry args={[1.1, 0.26]} />
          </mesh>
          <mesh
            ref={(el) => {
              wingRefs.current[i] = [wingRefs.current[i]?.[0] ?? null, el];
            }}
            position={[-0.55, 0, 0]}
            material={wingMat}
          >
            <planeGeometry args={[1.1, 0.26]} />
          </mesh>
          <mesh material={wingMat}>
            <planeGeometry args={[0.42, 0.24]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Lucioles                                                                   */
/* -------------------------------------------------------------------------- */

const FIREFLY_VERTEX = /* glsl */ `
  attribute vec3 aBase;
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSize;
  varying float vTwinkle;
  void main() {
    vec3 p = aBase;
    p.x += sin(uTime * 0.55 + aPhase) * 1.3;
    p.y += sin(uTime * 0.9 + aPhase * 1.7) * 0.6;
    p.z += cos(uTime * 0.42 + aPhase * 0.7) * 1.1;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * aSize * uPixelRatio * (260.0 / max(4.0, -mv.z));
    vTwinkle = 0.55 + 0.45 * sin(uTime * 2.2 + aPhase * 3.1);
  }
`;

const FIREFLY_FRAGMENT = /* glsl */ `
  varying float vTwinkle;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float core = smoothstep(0.5, 0.05, d);
    float glow = smoothstep(0.5, 0.22, d);
    vec3 col = vec3(1.8, 1.4, 0.5) * (core * 1.0 + glow * 0.35) * vTwinkle;
    gl_FragColor = vec4(col, core * 0.9);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function Fireflies({
  camera,
  aspect,
  quality,
  reducedMotion,
}: {
  camera: DecorCamera;
  aspect: number;
  quality: QualityProfile;
  reducedMotion: boolean;
}) {
  const count = Math.max(6, Math.round(16 * quality.particles));
  const geometry = useMemo(() => {
    const rng = seeded(4242);
    const base = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const side = rng() > 0.5 ? 1 : -1;
      const frac = 0.34 + rng() * 0.64;
      const dist = 44 + rng() * 18;
      const az = side * frac * halfHfov(camera, aspect);
      const x = dist * Math.sin(az);
      const z = camera.z - dist * Math.cos(az);
      const y = WATER_Y + 0.5 + rng() * 3.4;
      base.set([x, y, z], i * 3);
      phase[i] = rng() * Math.PI * 2;
      size[i] = 0.7 + rng() * 0.9;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -30), 200);
    return g;
  }, [camera, aspect, count]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1 },
      uSize: { value: 1.9 },
    }),
    [],
  );
  const matRef = useRef<THREE.ShaderMaterial>(null);

  useFrame(() => {
    if (reducedMotion || !matRef.current) return;
    matRef.current.uniforms.uTime!.value = performance.now() / 1000;
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        ref={matRef}
        uniforms={uniforms}
        vertexShader={FIREFLY_VERTEX}
        fragmentShader={FIREFLY_FRAGMENT}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

/* -------------------------------------------------------------------------- */
/*  Nuages                                                                     */
/* -------------------------------------------------------------------------- */

function Clouds({ camera, aspect, quality, reducedMotion }: { camera: DecorCamera; aspect: number; quality: QualityProfile; reducedMotion: boolean }) {
  const items = useMemo(() => {
    const rng = seeded(909);
    const count = quality.tier === 'low' ? 3 : 5;
    const spots = [
      { frac: -0.82, sign: -1 },
      { frac: -0.46, sign: -1 },
      { frac: 0.62, sign: 1 },
      { frac: 0.9, sign: 1 },
    ];
    return Array.from({ length: count }, (_, i) => {
      const spot = spots[i % spots.length]!;
      const elev = 3.6 + rng() * 2.2;
      const center = atAngle(camera, aspect, spot.sign, spot.frac, 320, elev);
      const puffs = Array.from({ length: 4 }, (_, j) => ({
        dx: (j - 1.5) * (16 + rng() * 6) + (rng() - 0.5) * 10,
        dy: (rng() - 0.5) * 3.4,
        sx: 21 + rng() * 13,
        sy: 3.1 + rng() * 2.2,
        sz: 10 + rng() * 4,
      }));
      return { center, puffs, speed: 0.6 + rng() * 0.8, phase: rng() * 10 };
    });
  }, [camera, aspect, quality.tier]);

  const refs = useRef<Array<THREE.Group | null>>([]);
  const mats = useMemo(
    () => [
      new THREE.MeshBasicMaterial({ color: '#e58aa4', transparent: true, opacity: 0.8, depthWrite: false, fog: false }),
      new THREE.MeshBasicMaterial({ color: '#f9ad86', transparent: true, opacity: 0.7, depthWrite: false, fog: false }),
    ],
    [],
  );
  const geo = useMemo(() => new THREE.SphereGeometry(1, 14, 10), []);

  useFrame(() => {
    if (reducedMotion) return;
    const t = performance.now() / 1000;
    items.forEach((item, i) => {
      const g = refs.current[i];
      if (g) g.position.x = item.center.x + Math.sin(t * 0.035 * item.speed + item.phase) * 34 + t * 0.25 * item.speed;
    });
  });

  return (
    <group>
      {items.map((item, i) => (
        <group
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          position={item.center}
        >
          {item.puffs.map((p, j) => (
            <mesh key={j} geometry={geo} material={mats[j % 2]} position={[p.dx, p.dy, 0]} scale={[p.sx, p.sy, p.sz]} />
          ))}
        </group>
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Rivage : collines proches, végétation et maisons éclairées                 */
/* -------------------------------------------------------------------------- */

const SHORE_Z = -92;
const SHORE_HALF = 138;

const HOUSE_XS = [-112, -86, -62, -38, -14, 62, 86, 110];
function shoreCrest(x: number, sunGapX: number): number {
  const env = Math.pow(Math.max(0, 1 - Math.pow(x / SHORE_HALF, 2)), 1.15);
  // Trouée dans le rivage devant le soleil, pour qu'il reste entier et visible.
  const gap = 1 - 0.88 * Math.exp(-Math.pow((x - sunGapX) / 24, 2));
  const n = Math.sin(x * 0.05 + 0.8) * 2.1 + Math.sin(x * 0.11 + 2.1) * 0.9 + Math.sin(x * 0.023 + 4.0) * 2.3;
  return -1.8 + env * gap * (6.8 + n);
}

function Shore({ quality, sunGapX }: { quality: QualityProfile; sunGapX: number }) {
  const ridgeGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(-SHORE_HALF, -3.2);
    for (let x = -SHORE_HALF; x <= SHORE_HALF; x += 2) shape.lineTo(x, shoreCrest(x, sunGapX));
    shape.lineTo(SHORE_HALF, -3.2);
    shape.closePath();
    return new THREE.ShapeGeometry(shape, 12);
  }, [sunGapX]);

  const treeCount = quality.tier === 'low' ? 16 : 34;
  const treeGeo = useMemo(() => new THREE.ConeGeometry(0.95, 2.9, 7), []);
  const treeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#231c3e', roughness: 1, emissive: '#2a1c3a', emissiveIntensity: 0.4 }), []);
  const treesRef = useRef<THREE.InstancedMesh>(null);
  const treeData = useMemo(() => {
    const rng = seeded(5150);
    const out: Array<{ x: number; y: number; scale: number; rot: number }> = [];
    const clusters = [-104, -74, -50, -26, 4, 44, 74, 98];
    let guard = 0;
    while (out.length < treeCount && guard < 600) {
      guard += 1;
      const cx = clusters[Math.floor(rng() * clusters.length)]!;
      const x = cx + (rng() - 0.5) * 22;
      if (Math.abs(x - sunGapX) < 22) continue;
      if (HOUSE_XS.some((hx) => Math.abs(x - hx) < 8)) continue;
      if (rng() > 0.55 + 0.45 * Math.pow(1 - Math.min(1, Math.abs(x - cx) / 11), 1.5)) continue;
      const scale = 0.5 + rng() * 0.55;
      if (Math.abs(x) > SHORE_HALF - 8) continue;
      out.push({ x, scale, y: shoreCrest(x, sunGapX) + 1.42 * scale, rot: rng() * Math.PI });
    }
    return out;
  }, [treeCount, sunGapX]);

  useLayoutEffect(() => {
    const mesh = treesRef.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    treeData.forEach((t, i) => {
      q.setFromAxisAngle(up, t.rot);
      m.compose(new THREE.Vector3(t.x, t.y, SHORE_Z + 0.4), q, new THREE.Vector3(t.scale, t.scale, t.scale));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [treeData]);

  const houses = useMemo(() => {
    const rng = seeded(777);
    return HOUSE_XS.map((x) => ({
      x: x + (rng() - 0.5) * 5,
      scale: 1.0 + rng() * 0.45,
      y: Math.max(0.2, shoreCrest(x, sunGapX) * (0.32 + rng() * 0.3)),
    }));
  }, [sunGapX]);

  return (
    <group>
      <mesh geometry={ridgeGeo} position={[0, 0, SHORE_Z]} frustumCulled={false}>
        <meshStandardMaterial color="#2e2548" roughness={1} metalness={0} emissive="#3a2340" emissiveIntensity={0.42} fog />
      </mesh>
      <instancedMesh ref={treesRef} args={[treeGeo, treeMat, treeCount]} frustumCulled={false} />
      {houses.map((h, i) => (
        <group key={i} position={[h.x, h.y, SHORE_Z + 1.2]} scale={h.scale}>
          {/* Mur */}
          <mesh position={[0, 1.0, 0]}>
            <boxGeometry args={[2.4, 2.0, 1.8]} />
            <meshStandardMaterial color="#c9977a" roughness={0.85} emissive="#7a4630" emissiveIntensity={0.35} />
          </mesh>
          {/* Toit */}
          <mesh position={[0, 2.5, 0]} rotation={[0, Math.PI / 4, 0]}>
            <coneGeometry args={[2.05, 1.2, 4]} />
            <meshStandardMaterial color="#6b3230" roughness={0.8} emissive="#3d1a1e" emissiveIntensity={0.3} />
          </mesh>
          {/* Fenêtres éclairées */}
          {[-0.58, 0.28].map((wx, wi) => (
            <mesh key={wi} position={[wx, 1.15, 0.92]}>
              <planeGeometry args={[0.42, 0.52]} />
              <meshBasicMaterial color={new THREE.Color(2.9, 1.75, 0.72)} />
            </mesh>
          ))}
          <mesh position={[-0.1, 0.5, 0.92]}>
            <planeGeometry args={[0.34, 0.8]} />
            <meshBasicMaterial color={new THREE.Color(1.9, 1.15, 0.5)} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*  Assemblage                                                                 */
/* -------------------------------------------------------------------------- */

export interface LagoonDecorProps {
  camera: DecorCamera;
  aspect: number;
  quality: QualityProfile;
  reducedMotion: boolean;
}

/** Décor de la lagune : rivage, palmiers, guirlande, pirogue, oiseaux, lucioles et nuages. */
export function LagoonDecor({ camera, aspect, quality, reducedMotion }: LagoonDecorProps) {
  const sunGapX = (camera.z - SHORE_Z) * Math.tan(SUN_AZ_FRACTION * halfHfov(camera, aspect));
  return (
    <group>
      <Clouds camera={camera} aspect={aspect} quality={quality} reducedMotion={reducedMotion} />
      <Shore quality={quality} sunGapX={sunGapX} />
      <Pirogue camera={camera} aspect={aspect} reducedMotion={reducedMotion} />
      <Palm camera={camera} aspect={aspect} side={-1} quality={quality} reducedMotion={reducedMotion} phase={0.4} />
      <Palm camera={camera} aspect={aspect} side={1} quality={quality} reducedMotion={reducedMotion} phase={2.1} />
      <Garland camera={camera} aspect={aspect} quality={quality} reducedMotion={reducedMotion} />
      <Birds camera={camera} aspect={aspect} quality={quality} reducedMotion={reducedMotion} />
      <Fireflies camera={camera} aspect={aspect} quality={quality} reducedMotion={reducedMotion} />
    </group>
  );
}
