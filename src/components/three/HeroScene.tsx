'use client';

import { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { PawnModel } from '@/components/three/PawnModel';
import { DiceModel } from '@/components/three/DiceModel';
import { COLOR_HEX, type Color } from '@/game/constants';

const PLACEMENTS: Record<Color, [number, number, number]> = {
  0: [-1.55, 0.2, 0.95],
  1: [-0.72, 0.2, -1.32],
  2: [1.5, 0.2, -0.82],
  3: [0.95, 0.2, 1.32],
};

function Diorama({ reducedMotion }: { reducedMotion: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const dieRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (groupRef.current && !reducedMotion) {
      groupRef.current.rotation.y = Math.sin(t * 0.28) * 0.42 - 0.18;
      groupRef.current.position.y = Math.sin(t * 0.8) * 0.06;
    }
    if (dieRef.current) {
      dieRef.current.position.y = 1.55 + (reducedMotion ? 0 : Math.sin(t * 1.3) * 0.12);
      dieRef.current.rotation.y = reducedMotion ? 0.5 : t * 0.35;
      dieRef.current.rotation.x = reducedMotion ? 0.35 : Math.sin(t * 0.5) * 0.25 + 0.3;
      dieRef.current.rotation.z = reducedMotion ? 0 : Math.sin(t * 0.4) * 0.2;
    }
  });

  return (
    <>
      <ambientLight intensity={0.55} color="#ffe6c8" />
      <directionalLight position={[4, 8, 5]} intensity={2.5} color="#ffd7a3" castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-camera-left={-5} shadow-camera-right={5} shadow-camera-top={5} shadow-camera-bottom={-5} />
      <directionalLight position={[-5, 4, -4]} intensity={0.7} color="#8ea8ff" />
      <pointLight position={[0, 3.5, -3]} intensity={22} color="#ff9e5e" distance={12} />
      <Environment resolution={128} frames={1}>
        <group>
          <Lightformer form="rect" intensity={3.8} color="#ffe0b0" scale={[8, 5, 1]} position={[0, 7, 2]} rotation={[Math.PI / 2, 0, 0]} />
          <Lightformer form="rect" intensity={1.8} color="#ffc27a" scale={[4, 7, 1]} position={[6, 2, 0]} rotation={[0, -Math.PI / 2, 0]} />
          <Lightformer form="rect" intensity={1.5} color="#7e9cff" scale={[4, 7, 1]} position={[-6, 2, -2]} rotation={[0, Math.PI / 2, 0]} />
          <Lightformer form="ring" intensity={1.4} color="#fff1d6" scale={4} position={[0, 5, -6]} rotation={[Math.PI / 2, 0, 0]} />
        </group>
      </Environment>

      <group ref={groupRef} position={[0, 0, 0]}>
        {/* Socle de présentation */}
        <mesh position={[0, -0.28, 0]} receiveShadow>
          <cylinderGeometry args={[2.55, 2.75, 0.3, 64]} />
          <meshPhysicalMaterial color="#2a214f" roughness={0.32} metalness={0.25} clearcoat={0.7} clearcoatRoughness={0.2} />
        </mesh>
        <mesh position={[0, -0.13, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[2.57, 0.055, 12, 96]} />
          <meshPhysicalMaterial color="#F5C451" metalness={0.9} roughness={0.2} envMapIntensity={1.5} />
        </mesh>
        <mesh position={[0, -0.1, 0]} receiveShadow>
          <cylinderGeometry args={[2.38, 2.38, 0.07, 64]} />
          <meshPhysicalMaterial color="#f6ecd8" roughness={0.36} clearcoat={0.5} />
        </mesh>
        {/* Croix décorative en laiton */}
        <RoundedBox args={[0.5, 0.05, 3.8]} radius={0.05} smoothness={3} position={[0, -0.055, 0]} receiveShadow>
          <meshPhysicalMaterial color="#e5b34d" roughness={0.3} metalness={0.55} clearcoat={0.5} />
        </RoundedBox>
        <RoundedBox args={[3.8, 0.05, 0.5]} radius={0.05} smoothness={3} position={[0, -0.055, 0]} receiveShadow>
          <meshPhysicalMaterial color="#e5b34d" roughness={0.3} metalness={0.55} clearcoat={0.5} />
        </RoundedBox>
        <mesh position={[0, -0.03, 0]} receiveShadow>
          <cylinderGeometry args={[0.62, 0.62, 0.06, 40]} />
          <meshPhysicalMaterial color="#2a214f" roughness={0.3} metalness={0.3} clearcoat={0.8} />
        </mesh>

        {([0, 1, 2, 3] as Color[]).map((color) => {
          const pos = PLACEMENTS[color];
          return (
            <group key={color} position={pos}>
              <mesh position={[0, 0.02, 0]} receiveShadow>
                <cylinderGeometry args={[0.48, 0.5, 0.06, 36]} />
                <meshPhysicalMaterial color={COLOR_HEX[color]} roughness={0.24} metalness={0.1} clearcoat={0.9} />
              </mesh>
              <group position={[0, 0.05, 0]} rotation={[0, (color - 1.5) * 0.32, 0]} scale={1.06}>
                <PawnModel color={color} skin="classique" />
              </group>
            </group>
          );
        })}

        <group ref={dieRef} position={[0.05, 1.55, 0.25]} rotation={[0.35, 0.5, 0]}>
          <group scale={0.72}>
            <DiceModel skin="ivoire" />
          </group>
        </group>
      </group>

      {/* Quelques éclats dorés flottants */}
      {([[-2.2, 1.4, -0.4], [2.1, 0.9, 0.3], [1.7, 2.2, -0.8], [-1.5, 2.3, 0.7]] as Array<[number, number, number]>).map(([x, y, z], index) => (
        <mesh key={index} position={[x, y, z]} rotation={[index * 0.7, index * 0.4, 0]}>
          <octahedronGeometry args={[0.075, 0]} />
          <meshBasicMaterial color="#F5C451" toneMapped={false} transparent opacity={0.78} />
        </mesh>
      ))}
    </>
  );
}

export default function HeroScene({ reducedMotion = false }: { reducedMotion?: boolean }) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.7]}
      camera={{ position: [0, 2.9, 6.2], fov: 36 }}
      gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
      }}
    >
      <Diorama reducedMotion={reducedMotion} />
    </Canvas>
  );
}
