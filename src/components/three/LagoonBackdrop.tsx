'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LagoonDecor, sunDirectionFor, type DecorCamera } from '@/components/three/LagoonDecor';
import type { QualityProfile } from '@/lib/quality';

const SUN_COLOR = '#ffe8bc';
const SKY_TOP = '#1b2a78';
const SKY_MID = '#a2457f';
const SKY_HORIZON = '#ff9a52';
const WATER_HAZE = '#f39a66';

const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldDir = world.xyz - cameraPosition;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uSun;
  uniform vec3 uSunDir;
  varying vec3 vWorldDir;

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, -0.2, 1.0);
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.16, h));
    col = mix(col, uTop, smoothstep(0.08, 0.55, h));
    float sd = max(dot(dir, normalize(uSunDir)), 0.0);
    // Halo chaud puis disque solaire net, entier au-dessus de l'horizon.
    col += uSun * (pow(sd, 220.0) * 0.55 + pow(sd, 22.0) * 0.16 + pow(sd, 4.0) * 0.035);
    float disc = smoothstep(0.99974, 0.99987, sd);
    col = mix(col, uSun * 2.6, disc);
    // Brume lumineuse juste au-dessus de l'horizon.
    float band = pow(1.0 - clamp(abs(dir.y) * 6.0, 0.0, 1.0), 2.4);
    col += uHorizon * 0.1 * band;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const WATER_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uDetail;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyMid;
  uniform vec3 uSkyHorizon;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uHaze;
  varying vec3 vWorld;

  vec3 skyColor(vec3 dir) {
    float h = clamp(dir.y, -0.2, 1.0);
    vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.16, h));
    col = mix(col, uSkyTop, smoothstep(0.08, 0.55, h));
    float sd = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(sd, 22.0) * 0.3 + pow(sd, 4.0) * 0.07);
    return col;
  }

  // Pente (dh/dx, dh/dz) d'une houle sinueuse.
  vec2 wave(vec2 p, vec2 dir, float freq, float amp, float speed, float t) {
    float phase = dot(p, dir) * freq + t * speed;
    return dir * (amp * freq * cos(phase));
  }

  void main() {
    vec3 toCam = cameraPosition - vWorld;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vWorld.xz;
    float t = uTime;
    // Les vagues s'apaisent avec la distance (évite le scintillement au loin).
    float damp = 0.35 + 0.65 / (1.0 + dist * 0.035);
    float fine = uDetail / (1.0 + dist * 0.08);

    vec2 slope = vec2(0.0);
    slope += wave(p, normalize(vec2(0.9, -0.35)), 0.5, 0.18, 0.8, t);
    slope += wave(p, normalize(vec2(-0.55, -0.8)), 0.85, 0.11, 1.2, t);
    slope += wave(p, normalize(vec2(0.25, -0.95)), 1.7, 0.045 * fine, 1.8, t);
    slope += wave(p, normalize(vec2(0.8, 0.6)), 2.9, 0.02 * fine, 2.5, t);
    slope += wave(p, normalize(vec2(-0.3, 0.95)), 4.8, 0.009 * fine, 3.3, t);
    // Rides croisées pour casser la régularité.
    float a1 = p.x * 6.3 + p.y * 2.1 + t * 2.1;
    float a2 = p.y * 5.9 - p.x * 1.7 - t * 1.6;
    slope += vec2(cos(a1) * 0.45 + cos(a2) * 0.3, -cos(a2) * 0.45 + cos(a1) * 0.28) * 0.012 * fine;
    slope *= damp;

    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
    float NdV = max(dot(N, V), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);

    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 refl = skyColor(R);

    // Reflet du soleil : disque éclatant et longue traînée de scintillements.
    vec3 sunDir = normalize(uSunDir);
    float sd = max(dot(R, sunDir), 0.0);
    refl += uSunColor * (pow(sd, 320.0) * 7.0 + pow(sd, 36.0) * 0.9 + pow(sd, 7.0) * 0.16);

    // Eau : bleu profond, plus clair près du plateau, réchauffé face au couchant.
    vec3 water = mix(uShallow, uDeep, smoothstep(6.0, 110.0, dist));
    float lift = pow(max(dot(N, sunDir), 0.0), 3.0);
    water += uSkyHorizon * 0.22 * lift;

    vec3 col = mix(water, refl, clamp(fresnel + 0.06, 0.0, 1.0));

    // Brume chaude vers l'horizon.
    float haze = smoothstep(70.0, 330.0, dist);
    col = mix(col, uHaze, haze * 0.94);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x1_0000_0000;
  };
}

/** Silhouette de colline : ligne de crête ondulée fermée vers le bas. */
function makeRidgeGeometry(seed: number, width: number, baseY: number, peak: number, detail: number): THREE.BufferGeometry {
  const rng = seeded(seed);
  const shape = new THREE.Shape();
  const step = 6;
  const phases = Array.from({ length: 5 }, () => rng() * Math.PI * 2);
  const amps = [1, 0.55, 0.3, 0.16, 0.09];
  const shapePoints = 6;
  const ridgeY = new Array(shapePoints).fill(0);
  for (let i = 0; i < shapePoints; i += 1) ridgeY[i] = rng();
  shape.moveTo(-width / 2, -6);
  for (let x = -width / 2; x <= width / 2; x += step) {
    const t = (x + width / 2) / width;
    const idx = t * (shapePoints - 1);
    const i0 = Math.floor(idx);
    const i1 = Math.min(shapePoints - 1, i0 + 1);
    const f = idx - i0;
    const smooth = ridgeY[i0]! * (1 - f) + ridgeY[i1]! * f;
    let n = 0;
    for (let o = 0; o < 5; o += 1) {
      n += Math.sin(x * (0.012 * Math.pow(2.05, o)) + phases[o]!) * amps[o]!;
    }
    const envelope = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
    const y = baseY + (peak * (0.45 + 0.4 * smooth) + n * peak * 0.22 * detail) * (0.35 + 0.65 * envelope);
    shape.lineTo(x, Math.max(baseY * 0.4, y));
  }
  shape.lineTo(width / 2, -6);
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape, 12);
  geometry.computeVertexNormals();
  return geometry;
}

interface RidgeProps {
  seed: number;
  z: number;
  width: number;
  peak: number;
  color: string;
  baseY?: number;
  detail?: number;
  emissive?: string;
}

function Ridge({ seed, z, width, peak, color, baseY = -3, detail = 1, emissive = '#000000' }: RidgeProps) {
  const geometry = useMemo(() => makeRidgeGeometry(seed, width, baseY, peak, detail), [seed, width, baseY, peak, detail]);
  return (
    <mesh geometry={geometry} position={[0, 0, z]} frustumCulled={false}>
      <meshStandardMaterial color={color} emissive={emissive} emissiveIntensity={0.45} roughness={0.95} metalness={0} fog />
    </mesh>
  );
}

export interface LagoonBackdropProps {
  quality: QualityProfile;
  reducedMotion: boolean;
  /** Caméra courante : le décor s'adapte au cadrage (paysage ou portrait). */
  camera: DecorCamera;
  aspect: number;
}

/**
 * Fond de lagune au coucher du soleil : ciel en dégradé, soleil entier, collines en silhouette
 * et eau animée (houles, reflets du ciel et du soleil).
 */
export function LagoonBackdrop({ quality, reducedMotion, camera, aspect }: LagoonBackdropProps) {
  const waterRef = useRef<THREE.ShaderMaterial>(null);
  const timeRef = useRef(0);

  const sunDir = useMemo(() => sunDirectionFor(camera, aspect), [camera, aspect]);

  const skyUniforms = useMemo(
    () => ({
      uTop: { value: new THREE.Color(SKY_TOP) },
      uMid: { value: new THREE.Color(SKY_MID) },
      uHorizon: { value: new THREE.Color(SKY_HORIZON) },
      uSun: { value: new THREE.Color(SUN_COLOR) },
      uSunDir: { value: sunDir.clone() },
    }),
    [sunDir],
  );

  const waterGeometry = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(600, 380, 1, 1);
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  }, []);

  const waterUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uDetail: { value: quality.tier === 'low' ? 0.5 : 1 },
      uSunDir: { value: sunDir.clone() },
      uSunColor: { value: new THREE.Color(SUN_COLOR) },
      uSkyTop: { value: new THREE.Color(SKY_TOP) },
      uSkyMid: { value: new THREE.Color(SKY_MID) },
      uSkyHorizon: { value: new THREE.Color(SKY_HORIZON) },
      uDeep: { value: new THREE.Color('#0b1838') },
      uShallow: { value: new THREE.Color('#234a72') },
      uHaze: { value: new THREE.Color(WATER_HAZE) },
    }),
    [quality.tier, sunDir],
  );

  useFrame((_, dt) => {
    if (reducedMotion) return;
    timeRef.current += Math.min(0.05, dt);
    if (waterRef.current) waterRef.current.uniforms.uTime!.value = timeRef.current;
  });

  return (
    <group>
      {/* Ciel : dôme en dégradé avec disque solaire */}
      <mesh renderOrder={-20} frustumCulled={false}>
        <sphereGeometry args={[360, 40, 24]} />
        <shaderMaterial
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          uniforms={skyUniforms}
          vertexShader={SKY_VERTEX}
          fragmentShader={SKY_FRAGMENT}
        />
      </mesh>

      {/* Collines lointaines */}
      <Ridge seed={7} z={-300} width={900} peak={34} detail={0.7} color="#6d407e" emissive="#7a3f6e" />
      <Ridge seed={21} z={-240} width={720} peak={22} detail={0.85} color="#56346f" emissive="#5c2f5c" />
      <Ridge seed={43} z={-185} width={560} peak={13} detail={0.9} color="#3b2959" emissive="#3d2147" />

      {/* Décor : rivage, palmiers, guirlande, pirogue, oiseaux, lucioles, nuages */}
      <LagoonDecor camera={camera} aspect={aspect} quality={quality} reducedMotion={reducedMotion} />

      {/* Eau de la lagune : vagues, reflets du ciel et du soleil */}
      <mesh geometry={waterGeometry} position={[0, -1.6, -170]}>
        <shaderMaterial ref={waterRef} uniforms={waterUniforms} vertexShader={WATER_VERTEX} fragmentShader={WATER_FRAGMENT} />
      </mesh>
    </group>
  );
}
