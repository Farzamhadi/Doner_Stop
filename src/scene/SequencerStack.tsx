import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import {
  AudioMode,
  bpmToAngularVelocity,
  computeLockedSpeedRatio,
  detectRingCrossings,
  MAX_ANGULAR_VELOCITY,
  NUM_RINGS,
  PLAYHEAD_ANGLES,
  RING_SPECS,
  RingPhysicsState,
  SpinPhysicsMode,
  STEP_ANGLE,
  stepRingPhysics,
  STEPS_PER_RING,
} from '../engine/sequencerMath';
import { synthEngine } from '../audio/synthEngine';
import {
  createPadGeometry,
  createPlatterRingGeometry,
  createSpindleFinialGeometry,
  createTopPillButtonGeometry,
} from './geometries';

export interface SequencerStackProps {
  pads: boolean[][];
  playheads: [boolean, boolean, boolean, boolean];
  isPlaying: boolean;
  bpm: number;
  audioMode: AudioMode;
  spinMode: SpinPhysicsMode;
  ringPhysicsRef: React.MutableRefObject<RingPhysicsState[]>;
  ringSpeedRatiosRef: React.MutableRefObject<number[]>;
  plasticBump: THREE.CanvasTexture;
  brushedSteelMap: THREE.CanvasTexture;
  onTogglePad: (ringIndex: number, stepIndex: number) => void;
  onTogglePlayhead: (playheadIndex: number) => void;
  onDragLockChange: (locked: boolean) => void;
}

const INACTIVE_PAD_COLOR = new THREE.Color('#b4afa4');
const WHITE_COLOR = new THREE.Color('#ffffff');
const _tmpColor = new THREE.Color();

export const SequencerStack: React.FC<SequencerStackProps> = ({
  pads,
  playheads,
  isPlaying,
  bpm,
  audioMode,
  spinMode,
  ringPhysicsRef,
  ringSpeedRatiosRef,
  plasticBump,
  brushedSteelMap,
  onTogglePad,
  onTogglePlayhead,
  onDragLockChange,
}) => {
  // Keep latest props in refs so useFrame & global pointer handlers never go stale
  const padsRef = useRef(pads);
  padsRef.current = pads;
  const playheadsRef = useRef(playheads);
  playheadsRef.current = playheads;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const audioModeRef = useRef(audioMode);
  audioModeRef.current = audioMode;
  const spinModeRef = useRef(spinMode);
  spinModeRef.current = spinMode;

  // Shared procedural geometries
  const platterGeos = useMemo(
    () => RING_SPECS.map((spec) => createPlatterRingGeometry(spec.radius, spec.height)),
    [],
  );
  const padGeos = useMemo(() => RING_SPECS.map((spec) => createPadGeometry(spec.shape)), []);
  const spindleFinialGeo = useMemo(() => createSpindleFinialGeometry(), []);
  const topPillGeo = useMemo(() => createTopPillButtonGeometry(), []);

  useEffect(() => {
    return () => {
      platterGeos.forEach((g) => g.dispose());
      padGeos.forEach((g) => g.dispose());
      spindleFinialGeo.dispose();
      topPillGeo.dispose();
    };
  }, [platterGeos, padGeos, spindleFinialGeo, topPillGeo]);

  // Pre-parsed Three colors for each ring
  const glowColors = useMemo(
    () => RING_SPECS.map((spec) => new THREE.Color(spec.glowColor)),
    [],
  );

  // Refs for zero-GC animation updates
  const ringGroupRefs = useRef<(THREE.Group | null)[]>([null, null, null, null, null]);
  const padMeshRefs = useRef<(THREE.Mesh | null)[][]>(
    Array.from({ length: NUM_RINGS }, () => new Array<THREE.Mesh | null>(STEPS_PER_RING).fill(null)),
  );
  const padPressAnimRef = useRef<number[][]>(
    Array.from({ length: NUM_RINGS }, () => new Array<number>(STEPS_PER_RING).fill(0)),
  );
  const padFlashAnimRef = useRef<number[][]>(
    Array.from({ length: NUM_RINGS }, () => new Array<number>(STEPS_PER_RING).fill(0)),
  );
  const topBtnRefs = useRef<(THREE.Mesh | null)[]>([null, null, null, null]);
  const topBtnAnimRef = useRef<number[]>([0, 0, 0, 0]);

  // Manual Ring Spin / Pad Click Pointer Tracking
  const dragStateRef = useRef<{
    active: boolean;
    ringIndex: number;
    stepIndex: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    totalTravel: number;
    hasMoved: boolean;
    smoothedVelocity: number;
  }>({
    active: false,
    ringIndex: -1,
    stepIndex: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    totalTravel: 0,
    hasMoved: false,
    smoothedVelocity: 0,
  });

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag.active || drag.ringIndex < 0) return;

      const now = performance.now();
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.startY;
      drag.totalTravel = Math.max(drag.totalTravel, Math.hypot(e.clientX - drag.startX, dy));

      const dtSec = Math.max(0.008, (now - drag.lastTime) / 1000);
      drag.lastX = e.clientX;
      drag.lastTime = now;

      // Only start spinning the ring once the user moves past click threshold (5px)
      if (drag.totalTravel >= 5) {
        const ring = ringPhysicsRef.current[drag.ringIndex];
        ring.isDragging = true;

        // Dragging right increases rotationY; dragging left decreases rotationY (accelerates forward playback)
        const dRot = dx * 0.011;
        const prevRot = ring.rotation;
        const nextRot = prevRot + dRot;
        ring.rotation = nextRot;

        const instVel = Math.max(
          -MAX_ANGULAR_VELOCITY,
          Math.min(MAX_ANGULAR_VELOCITY, dRot / dtSec),
        );
        if (!drag.hasMoved) {
          drag.hasMoved = true;
          drag.smoothedVelocity = instVel;
        } else {
          drag.smoothedVelocity = drag.smoothedVelocity * 0.45 + instVel * 0.55;
        }
        ring.angularVelocity = drag.smoothedVelocity;

        // Live turntable scratch triggering while dragging!
        const baseVel = bpmToAngularVelocity(bpmRef.current);
        const triggers = detectRingCrossings(
          drag.ringIndex,
          prevRot,
          nextRot,
          padsRef.current[drag.ringIndex],
          playheadsRef.current,
          drag.smoothedVelocity,
          baseVel,
        );
        for (const trig of triggers) {
          padFlashAnimRef.current[trig.ringIndex][trig.stepIndex] = 1.0;
          synthEngine.triggerVoice(
            trig.ringIndex,
            trig.stepIndex,
            audioModeRef.current,
            trig.velocity,
          );
        }
      }
    };

    const handlePointerUp = () => {
      const drag = dragStateRef.current;
      if (!drag.active) return;

      const rIdx = drag.ringIndex;
      const sIdx = drag.stepIndex;
      const wasClick = drag.totalTravel < 6;
      const releaseVel = drag.smoothedVelocity;

      drag.active = false;
      drag.ringIndex = -1;
      drag.stepIndex = null;
      onDragLockChange(false);
      document.body.style.cursor = 'auto';

      if (rIdx >= 0) {
        const ring = ringPhysicsRef.current[rIdx];
        ring.isDragging = false;

        if (wasClick && sIdx !== null) {
          padPressAnimRef.current[rIdx][sIdx] = 1.0;
          onTogglePad(rIdx, sIdx);
        } else if (!wasClick) {
          // Decay release velocity if the user paused the pointer before releasing (slow/stop drag)
          const idleSinceMoveSec = Math.max(0, (performance.now() - drag.lastTime) / 1000);
          const effectiveVel =
            idleSinceMoveSec > 0.07
              ? releaseVel * Math.exp(-7.5 * (idleSinceMoveSec - 0.07))
              : releaseVel;

          const clampedVel = Math.max(
            -MAX_ANGULAR_VELOCITY,
            Math.min(MAX_ANGULAR_VELOCITY, effectiveVel),
          );
          ring.angularVelocity = clampedVel;
          if (spinModeRef.current === 'lock') {
            ring.lockedSpeedRatio = computeLockedSpeedRatio(clampedVel, bpmRef.current);
          }
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [onDragLockChange, onTogglePad, ringPhysicsRef]);

  const handleRingPointerDown = (
    e: ThreeEvent<PointerEvent>,
    ringIndex: number,
    stepIndex: number | null,
  ) => {
    e.stopPropagation();
    synthEngine.ensureContext();
    dragStateRef.current = {
      active: true,
      ringIndex,
      stepIndex,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      totalTravel: 0,
      hasMoved: false,
      smoothedVelocity: 0,
    };
    onDragLockChange(true);
    document.body.style.cursor = 'grabbing';
  };

  const handleTopPlayheadClick = (e: ThreeEvent<MouseEvent>, idx: number) => {
    e.stopPropagation();
    topBtnAnimRef.current[idx] = 1.0;
    onTogglePlayhead(idx);
  };

  // Core 60Hz (or demand-paced on SwiftShader) Physics & Visual Loop
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.08);
    const baseVel = bpmToAngularVelocity(bpmRef.current);

    for (let r = 0; r < NUM_RINGS; r++) {
      const currentPhys = ringPhysicsRef.current[r];
      const { nextState, triggers } = stepRingPhysics(
        currentPhys,
        r,
        dt,
        bpmRef.current,
        isPlayingRef.current,
        spinModeRef.current,
        padsRef.current[r],
        playheadsRef.current,
      );
      ringPhysicsRef.current[r] = nextState;

      // Update live speed ratio for the 3D OLED screen
      const ratio = Math.abs(baseVel) > 1e-4 ? nextState.angularVelocity / baseVel : 0;
      ringSpeedRatiosRef.current[r] = ratio;

      // Apply rotation directly to Three.js Group (zero React re-renders)
      const group = ringGroupRefs.current[r];
      if (group) {
        group.rotation.y = nextState.rotation;
      }

      // Fire Web Audio triggers + flash animation spikes
      for (const trig of triggers) {
        padFlashAnimRef.current[trig.ringIndex][trig.stepIndex] = 1.0;
        synthEngine.triggerVoice(
          trig.ringIndex,
          trig.stepIndex,
          audioModeRef.current,
          trig.velocity,
        );
      }

      // Animate all 16 pads on this ring (depression spring + emissive flash decay)
      const spec = RING_SPECS[r];
      const glowColor = glowColors[r];

      for (let s = 0; s < STEPS_PER_RING; s++) {
        padPressAnimRef.current[r][s] = THREE.MathUtils.damp(
          padPressAnimRef.current[r][s],
          0,
          16,
          dt,
        );
        padFlashAnimRef.current[r][s] = THREE.MathUtils.damp(
          padFlashAnimRef.current[r][s],
          0,
          9.5,
          dt,
        );

        const padMesh = padMeshRefs.current[r][s];
        if (!padMesh) continue;

        const isActive = padsRef.current[r][s];
        const press = padPressAnimRef.current[r][s];
        const flash = padFlashAnimRef.current[r][s];

        // Radial depression inward when pressed or triggered
        const radialOffset = spec.radius - 0.008 - press * 0.032 + flash * 0.014;
        const theta = s * STEP_ANGLE;
        padMesh.position.x = Math.sin(theta) * radialOffset;
        padMesh.position.z = Math.cos(theta) * radialOffset;

        const mat = padMesh.material as THREE.MeshPhysicalMaterial;
        if (isActive) {
          // Saturated backlit translucent silicone glow + bright trigger flash
          _tmpColor.copy(glowColor).lerp(WHITE_COLOR, flash * 0.48);
          mat.color.copy(_tmpColor);
          mat.emissive.copy(glowColor);
          mat.emissiveIntensity = 1.45 + flash * 2.2;
        } else {
          mat.color.copy(INACTIVE_PAD_COLOR);
          mat.emissive.setRGB(0, 0, 0);
          mat.emissiveIntensity = 0;
        }
      }
    }

    // Animate top-cap 4 playhead pill buttons
    for (let p = 0; p < 4; p++) {
      topBtnAnimRef.current[p] = THREE.MathUtils.damp(topBtnAnimRef.current[p], 0, 15, dt);
      const btn = topBtnRefs.current[p];
      if (btn) {
        btn.position.y = 0.044 - topBtnAnimRef.current[p] * 0.02 - (playheadsRef.current[p] ? 0.006 : 0);
      }
    }
  });

  return (
    <group name="doner-sequencer-stack">
      {/* ==================== CENTRAL BRUSHED STEEL SPINDLE ==================== */}
      <mesh position={[0, 2.75, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.072, 0.072, 3.22, 28]} />
        <meshPhysicalMaterial
          color="#9aa0a8"
          roughness={0.26}
          metalness={0.94}
          anisotropy={0.85}
          bumpMap={brushedSteelMap}
          bumpScale={0.005}
        />
      </mesh>

      {/* Machined Stepped Top Finial + Knurled Collar Nut */}
      <mesh geometry={spindleFinialGeo} position={[0, 4.32, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial
          color="#9aa0a8"
          roughness={0.25}
          metalness={0.94}
          anisotropy={0.85}
          bumpMap={brushedSteelMap}
          bumpScale={0.006}
        />
      </mesh>

      {/* ==================== TOP CAP + 4 PLAYHEAD SELECTOR BUTTONS ==================== */}
      <group position={[0, 4.29, 0]}>
        {/* Main Matte Off-White Top Cap Platter */}
        <mesh castShadow receiveShadow>
          <cylinderGeometry args={[0.98, 1.01, 0.075, 64]} />
          <meshStandardMaterial
            color="#dfdcd3"
            roughness={0.68}
            metalness={0.04}
            bumpMap={plasticBump}
            bumpScale={0.0022}
          />
        </mesh>

        {/* Subtle Concentric Recessed Groove Ring (matching photo) */}
        <mesh position={[0, 0.039, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.84, 0.875, 64]} />
          <meshStandardMaterial color="#b9b4aa" roughness={0.78} />
        </mesh>
        <mesh position={[0, 0.039, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.21, 0.23, 48]} />
          <meshStandardMaterial color="#b5b0a6" roughness={0.78} />
        </mesh>

        {/* 4 Radially Spaced Black Pill Playhead Buttons + Tiny Glowing Red LEDs */}
        {PLAYHEAD_ANGLES.map((angle, idx) => {
          const isActive = playheads[idx];
          const sinA = Math.sin(angle);
          const cosA = Math.cos(angle);
          const btnRadius = 0.61;
          const ledRadius = 0.42;

          return (
            <group key={idx}>
              {/* Black Pill Playhead Selector Button */}
              <mesh
                ref={(el) => {
                  topBtnRefs.current[idx] = el;
                }}
                geometry={topPillGeo}
                position={[sinA * btnRadius, 0.044, cosA * btnRadius]}
                rotation={[0, angle, 0]}
                castShadow
                receiveShadow
                onClick={(e) => handleTopPlayheadClick(e, idx)}
                onPointerOver={() => (document.body.style.cursor = 'pointer')}
                onPointerOut={() => (document.body.style.cursor = 'auto')}
              >
                <meshStandardMaterial
                  color={isActive ? '#171615' : '#353432'}
                  roughness={0.44}
                  metalness={0.18}
                />
              </mesh>

              {/* Tiny Glowing Red Status LED right beside each black pill button */}
              <mesh position={[sinA * ledRadius, 0.042, cosA * ledRadius]}>
                <sphereGeometry args={[0.03, 16, 16]} />
                <meshStandardMaterial
                  color={isActive ? '#ff1f1a' : '#4a2624'}
                  emissive={isActive ? '#ff1a14' : '#000000'}
                  emissiveIntensity={isActive ? 2.6 : 0}
                  roughness={0.22}
                  toneMapped={!isActive}
                />
              </mesh>

              {/* Outer Edge Index Pip on Top Cap Perimeter */}
              <mesh
                position={[sinA * 0.94, 0.041, cosA * 0.94]}
                rotation={[-Math.PI / 2, 0, -angle]}
              >
                <planeGeometry args={[0.028, 0.085]} />
                <meshStandardMaterial
                  color={isActive ? '#e52b22' : '#8f8a80'}
                  emissive={isActive ? '#e52b22' : '#000000'}
                  emissiveIntensity={isActive ? 1.2 : 0}
                />
              </mesh>
            </group>
          );
        })}
      </group>

      {/* ==================== ACTIVE VERTICAL PLAYHEAD LASER / INDICATOR MARKERS ==================== */}
      {PLAYHEAD_ANGLES.map((angle, idx) => {
        const isActive = playheads[idx];
        const sinA = Math.sin(angle);
        const cosA = Math.cos(angle);
        const rMarker = 1.125;

        return (
          <group key={`marker-${idx}`} visible={isActive}>
            {/* Delicate Vertical Trigger Hairline */}
            <mesh position={[sinA * rMarker, 3.08, cosA * rMarker]}>
              <cylinderGeometry args={[0.005, 0.005, 2.42, 8]} />
              <meshStandardMaterial
                color="#e52d25"
                emissive="#ff2a20"
                emissiveIntensity={1.5}
                transparent
                opacity={idx === 0 ? 0.88 : 0.68}
                toneMapped={false}
              />
            </mesh>
            {/* Top Indicator Arrowhead pointing inward toward Ring 1 */}
            <mesh
              position={[sinA * (rMarker - 0.015), 4.3, cosA * (rMarker - 0.015)]}
              rotation={[Math.PI / 2, angle, 0]}
            >
              <coneGeometry args={[0.032, 0.075, 4]} />
              <meshStandardMaterial
                color="#e52d25"
                emissive="#ff2a20"
                emissiveIntensity={1.4}
                roughness={0.3}
                toneMapped={false}
              />
            </mesh>
            {/* Bottom Indicator Pip near Base */}
            <mesh position={[sinA * rMarker, 1.87, cosA * rMarker]}>
              <sphereGeometry args={[0.024, 12, 12]} />
              <meshStandardMaterial
                color="#e52d25"
                emissive="#ff2a20"
                emissiveIntensity={1.4}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* ==================== 5 STACKED ROTATING PLATTER RINGS ==================== */}
      {RING_SPECS.map((spec, rIdx) => (
        <group
          key={spec.index}
          ref={(el) => {
            ringGroupRefs.current[rIdx] = el;
          }}
          position={[0, spec.yCenter, 0]}
        >
          {/* Main Matte Injection-Molded Platter Body (Grab anywhere to spin!) */}
          <mesh
            geometry={platterGeos[rIdx]}
            castShadow
            receiveShadow
            onPointerDown={(e) => handleRingPointerDown(e, rIdx, null)}
            onPointerOver={() => {
              if (!dragStateRef.current.active) document.body.style.cursor = 'grab';
            }}
            onPointerOut={() => {
              if (!dragStateRef.current.active) document.body.style.cursor = 'auto';
            }}
          >
            <meshStandardMaterial
              color={spec.bodyColor}
              roughness={0.68}
              metalness={0.04}
              bumpMap={plasticBump}
              bumpScale={0.0028}
            />
          </mesh>

          {/* Dark Recessed Acoustic / Mechanical Separator Collar underneath each platter */}
          <mesh position={[0, -spec.height * 0.5 - 0.028, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[spec.radius - 0.11, spec.radius - 0.13, 0.072, 48]} />
            <meshStandardMaterial color="#3c3a37" roughness={0.78} metalness={0.18} />
          </mesh>

          {/* 16 Molded Vertical Seam Lines Dividing the Ring Sectors */}
          {Array.from({ length: STEPS_PER_RING }).map((_, sIdx) => {
            const seamAngle = (sIdx + 0.5) * STEP_ANGLE;
            return (
              <mesh
                key={`seam-${sIdx}`}
                position={[
                  Math.sin(seamAngle) * (spec.radius - 0.002),
                  0,
                  Math.cos(seamAngle) * (spec.radius - 0.002),
                ]}
                rotation={[0, seamAngle, 0]}
              >
                <boxGeometry args={[0.008, spec.height * 0.72, 0.012]} />
                <meshStandardMaterial color="#a6a196" roughness={0.85} />
              </mesh>
            );
          })}

          {/* 16 Radially Arranged Interactive Silicone Button Pads */}
          {Array.from({ length: STEPS_PER_RING }).map((_, sIdx) => {
            const theta = sIdx * STEP_ANGLE;
            const px = Math.sin(theta) * (spec.radius - 0.008);
            const pz = Math.cos(theta) * (spec.radius - 0.008);
            const isActive = pads[rIdx][sIdx];

            return (
              <mesh
                key={`pad-${rIdx}-${sIdx}`}
                ref={(el) => {
                  padMeshRefs.current[rIdx][sIdx] = el;
                }}
                geometry={padGeos[rIdx]}
                position={[px, 0, pz]}
                rotation={[0, theta, 0]}
                castShadow
                receiveShadow
                onPointerDown={(e) => handleRingPointerDown(e, rIdx, sIdx)}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  if (!dragStateRef.current.active) document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  if (!dragStateRef.current.active) document.body.style.cursor = 'auto';
                }}
              >
                <meshPhysicalMaterial
                  color={isActive ? spec.glowColor : '#b4afa4'}
                  emissive={isActive ? spec.glowColor : '#000000'}
                  emissiveIntensity={isActive ? 1.45 : 0}
                  roughness={0.38}
                  metalness={0.02}
                  clearcoat={0.14}
                  clearcoatRoughness={0.45}
                />
              </mesh>
            );
          })}
        </group>
      ))}
    </group>
  );
};
