import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { AudioMode, MAX_BPM, MIN_BPM, SpinPhysicsMode } from '../engine/sequencerMath';
import { synthEngine } from '../audio/synthEngine';
import { createBaseChassisGeometry, createBaseFlangeGeometry } from './geometries';
import {
  createMetallicFlakeBumpTexture,
  createTopDeckDecalTexture,
  drawOledCanvas,
} from './textures';

export interface BaseUnitProps {
  isPlaying: boolean;
  bpm: number;
  audioMode: AudioMode;
  spinMode: SpinPhysicsMode;
  activePlayheadCount: number;
  isRecording: boolean;
  recordRemaining: number;
  ringSpeedRatiosRef: React.MutableRefObject<number[]>;
  plasticBump: THREE.CanvasTexture;
  brushedSteelMap: THREE.CanvasTexture;
  onTogglePlay: () => void;
  onToggleMode: () => void;
  onToggleRecord: () => void;
  onChangeBpm: (nextBpm: number) => void;
  onDragLockChange: (locked: boolean) => void;
}

const SIDE_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2] as const;

export const BaseUnit: React.FC<BaseUnitProps> = ({
  isPlaying,
  bpm,
  audioMode,
  spinMode,
  activePlayheadCount,
  isRecording,
  recordRemaining,
  ringSpeedRatiosRef,
  brushedSteelMap,
  onTogglePlay,
  onToggleMode,
  onToggleRecord,
  onChangeBpm,
  onDragLockChange,
}) => {
  const { gl } = useThree();

  // Geometries & procedural surface maps
  const chassisGeo = useMemo(() => createBaseChassisGeometry(2.48, 2.48, 1.12, 0.14), []);
  const flangeGeo = useMemo(() => createBaseFlangeGeometry(), []);
  const metallicFlakeBump = useMemo(() => createMetallicFlakeBumpTexture(), []);
  const topDecalTex = useMemo(() => createTopDeckDecalTexture(), []);

  // OLED dynamic canvas texture
  const { oledCtx, oledTex } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 340;
    canvas.height = 172;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return { oledCtx: ctx, oledTex: tex };
  }, []);

  useEffect(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    topDecalTex.anisotropy = maxAniso;
    oledTex.anisotropy = maxAniso;
    metallicFlakeBump.anisotropy = maxAniso;
  }, [gl, topDecalTex, oledTex, metallicFlakeBump]);

  useEffect(() => {
    return () => {
      chassisGeo.dispose();
      flangeGeo.dispose();
      metallicFlakeBump.dispose();
      topDecalTex.dispose();
      oledTex.dispose();
    };
  }, [chassisGeo, flangeGeo, metallicFlakeBump, topDecalTex, oledTex]);

  // Identical compact speaker grille InstancedMesh on all 4 vertical sides of the base box
  const grilleRef = useRef<THREE.InstancedMesh>(null);
  const grillePositions = useMemo(() => {
    const mats: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const rotYMat = new THREE.Matrix4();
    const localPos = new THREE.Vector3();

    // Centered 13 cols x 5 rows perforated speaker grille on each of the 4 vertical sides
    const cols = 13;
    const rows = 5;
    const spacing = 0.074;
    const centerY = 0.56;
    for (const angle of SIDE_ANGLES) {
      rotYMat.makeRotationY(angle);
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const lx = (col - (cols - 1) / 2) * spacing;
          const ly = centerY + (row - (rows - 1) / 2) * spacing;
          const lz = 1.242;

          localPos.set(lx, ly, lz).applyMatrix4(rotYMat);
          dummy.position.copy(localPos);
          // Orient cylinder axis outward along the face normal
          dummy.rotation.set(0, angle, 0);
          dummy.rotateX(Math.PI / 2);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          mats.push(dummy.matrix.clone());
        }
      }
    }

    return mats;
  }, []);

  useEffect(() => {
    const mesh = grilleRef.current;
    if (!mesh) return;
    for (let i = 0; i < grillePositions.length; i++) {
      mesh.setMatrixAt(i, grillePositions[i]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [grillePositions]);

  // Top-deck & central flange stainless screws InstancedMesh (clean vertical sides with zero clutter)
  const screwRef = useRef<THREE.InstancedMesh>(null);
  const screwMatrices = useMemo(() => {
    const mats: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    // 4 top-deck corner screws
    const topOffset = 1.07;
    for (const sx of [-topOffset, topOffset]) {
      for (const sz of [-topOffset, topOffset]) {
        dummy.position.set(sx, 1.158, sz);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        mats.push(dummy.matrix.clone());
      }
    }

    // 4 central flange hex screws
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      dummy.position.set(Math.cos(a) * 0.36, 1.21, Math.sin(a) * 0.36);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mats.push(dummy.matrix.clone());
    }

    return mats;
  }, []);

  useEffect(() => {
    const mesh = screwRef.current;
    if (!mesh) return;
    for (let i = 0; i < screwMatrices.length; i++) {
      mesh.setMatrixAt(i, screwMatrices[i]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [screwMatrices]);

  // Animated top-deck control refs
  const topPlayBtnRef = useRef<THREE.Group>(null);
  const recBtnRef = useRef<THREE.Group>(null);
  const modeTogglePivotRef = useRef<THREE.Group>(null);
  const encoderKnobRef = useRef<THREE.Group>(null);

  const playPressAnimRef = useRef(0);
  const recPressAnimRef = useRef(0);
  const oledTimerRef = useRef(0);

  // Encoder drag state
  const encoderDragRef = useRef<{ active: boolean; startY: number; startBpm: number }>({
    active: false,
    startY: 0,
    startBpm: bpm,
  });

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!encoderDragRef.current.active) return;
      const dy = encoderDragRef.current.startY - e.clientY;
      const nextBpm = Math.round(
        Math.max(MIN_BPM, Math.min(MAX_BPM, encoderDragRef.current.startBpm + dy * 0.5)),
      );
      onChangeBpm(nextBpm);
    };
    const handlePointerUp = () => {
      if (encoderDragRef.current.active) {
        encoderDragRef.current.active = false;
        onDragLockChange(false);
      }
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [onChangeBpm, onDragLockChange]);

  // Immediate OLED redraw when discrete state props change
  useEffect(() => {
    drawOledCanvas(oledCtx, {
      isPlaying,
      bpm,
      audioMode,
      spinMode,
      activePlayheadCount,
      isRecording,
      recordRemaining,
      meterLevels: synthEngine.getMeterLevels(),
      ringSpeedRatios: ringSpeedRatiosRef.current,
    });
    oledTex.needsUpdate = true;
  }, [
    isPlaying,
    bpm,
    audioMode,
    spinMode,
    activePlayheadCount,
    isRecording,
    recordRemaining,
    oledCtx,
    oledTex,
    ringSpeedRatiosRef,
  ]);

  // Per-frame smooth tactile animations + ~10Hz OLED live meter refresh
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);

    playPressAnimRef.current = THREE.MathUtils.damp(playPressAnimRef.current, 0, 14, dt);
    recPressAnimRef.current = THREE.MathUtils.damp(recPressAnimRef.current, 0, 14, dt);

    if (topPlayBtnRef.current) {
      topPlayBtnRef.current.position.y =
        1.168 - playPressAnimRef.current * 0.032 - (isPlaying ? 0.008 : 0);
    }
    if (recBtnRef.current) {
      recBtnRef.current.position.y =
        1.168 - recPressAnimRef.current * 0.032 - (isRecording ? 0.008 : 0);
    }
    if (modeTogglePivotRef.current) {
      const targetTilt = audioMode === 1 ? -0.44 : 0.44;
      modeTogglePivotRef.current.rotation.z = THREE.MathUtils.damp(
        modeTogglePivotRef.current.rotation.z,
        targetTilt,
        14,
        dt,
      );
    }
    if (encoderKnobRef.current) {
      const normalized = (bpm - MIN_BPM) / (MAX_BPM - MIN_BPM);
      const targetRot = -normalized * Math.PI * 1.65 + Math.PI * 0.82;
      encoderKnobRef.current.rotation.y = THREE.MathUtils.damp(
        encoderKnobRef.current.rotation.y,
        targetRot,
        12,
        dt,
      );
    }

    // Refresh OLED live meter/speeds at ~10Hz during playback or recording
    oledTimerRef.current += dt;
    if ((isPlaying || isRecording) && oledTimerRef.current >= 0.1) {
      oledTimerRef.current = 0;
      drawOledCanvas(oledCtx, {
        isPlaying,
        bpm,
        audioMode,
        spinMode,
        activePlayheadCount,
        isRecording,
        recordRemaining,
        meterLevels: synthEngine.getMeterLevels(),
        ringSpeedRatios: ringSpeedRatiosRef.current,
      });
      oledTex.needsUpdate = true;
    }
  });

  const handlePlayClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    playPressAnimRef.current = 1;
    onTogglePlay();
  };

  const handleModeClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onToggleMode();
  };

  const handleRecordClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    recPressAnimRef.current = 1;
    onToggleRecord();
  };

  const handleEncoderDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    encoderDragRef.current = {
      active: true,
      startY: e.clientY,
      startBpm: bpm,
    };
    onDragLockChange(true);
  };

  return (
    <group name="doner-base-unit" position={[0, 0.04, 0]}>
      {/* 4 Low-Profile Charcoal Rubber Feet */}
      {[
        [-1.02, -0.02, -1.02],
        [1.02, -0.02, -1.02],
        [-1.02, -0.02, 1.02],
        [1.02, -0.02, 1.02],
      ].map((pos, i) => (
        <mesh key={i} position={pos as [number, number, number]} castShadow receiveShadow>
          <cylinderGeometry args={[0.12, 0.13, 0.045, 20]} />
          <meshStandardMaterial color="#1f1e1c" roughness={0.88} metalness={0.05} />
        </mesh>
      ))}

      {/* Main Beveled Metallic Persian Deep Red Chassis (#7A121D / #8B1522) */}
      <mesh geometry={chassisGeo} castShadow receiveShadow>
        <meshPhysicalMaterial
          color="#831420"
          roughness={0.32}
          metalness={0.65}
          clearcoat={0.85}
          clearcoatRoughness={0.14}
          bumpMap={metallicFlakeBump}
          bumpScale={0.0024}
        />
      </mesh>

      {/* Recessed Top Deck Architectural Hairline & Front Playhead Chevron (No Text) */}
      <mesh position={[0, 1.122, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2.36, 2.36]} />
        <meshStandardMaterial
          map={topDecalTex}
          transparent
          roughness={0.4}
          metalness={0.1}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {/* Identical Centered Perforated Speaker Grilles on All 4 Vertical Sides (InstancedMesh) */}
      <instancedMesh
        ref={grilleRef}
        args={[undefined, undefined, grillePositions.length]}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.021, 0.021, 0.012, 12]} />
        <meshStandardMaterial color="#14090b" roughness={0.88} metalness={0.15} />
      </instancedMesh>

      {/* Top-Deck & Central Flange Brushed Stainless Screws (InstancedMesh) */}
      <instancedMesh
        ref={screwRef}
        args={[undefined, undefined, screwMatrices.length]}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.032, 0.032, 0.016, 12]} />
        <meshStandardMaterial color="#a6abb2" roughness={0.28} metalness={0.9} />
      </instancedMesh>

      {/* Central Stainless-Steel Mounting Flange */}
      <mesh geometry={flangeGeo} position={[0, 1.12, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial
          color="#a6acb4"
          roughness={0.26}
          metalness={0.94}
          anisotropy={0.75}
          bumpMap={brushedSteelMap}
          bumpScale={0.005}
        />
      </mesh>

      {/* ==================== TOP DECK: PLAY BUTTON ==================== */}
      <group position={[-0.66, 0, 0.74]}>
        {/* Recessed Dark Metallic Crimson Bezel */}
        <mesh position={[0, 1.132, 0]} receiveShadow>
          <cylinderGeometry args={[0.275, 0.285, 0.025, 32]} />
          <meshStandardMaterial color="#420a10" roughness={0.42} metalness={0.55} />
        </mesh>
        {/* Interactive Red Circular Button */}
        <group
          ref={topPlayBtnRef}
          position={[0, 1.168, 0]}
          onClick={handlePlayClick}
          onPointerOver={() => (document.body.style.cursor = 'pointer')}
          onPointerOut={() => (document.body.style.cursor = 'auto')}
        >
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.24, 0.248, 0.075, 36]} />
            <meshPhysicalMaterial
              color="#e6352b"
              emissive={isPlaying ? '#ff3b2f' : '#000000'}
              emissiveIntensity={isPlaying ? 0.28 : 0}
              roughness={0.34}
              metalness={0.06}
              clearcoat={0.26}
              clearcoatRoughness={0.3}
            />
          </mesh>
          {/* Embossed Crisp White Play Triangle */}
          <mesh position={[0.015, 0.04, 0]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]}>
            <circleGeometry args={[0.095, 3]} />
            <meshStandardMaterial color="#f8f7f2" roughness={0.4} metalness={0.0} />
          </mesh>
        </group>
      </group>

      {/* ==================== TOP DECK: MODE TOGGLE SWITCH (TOP-LEFT) ==================== */}
      <group
        position={[-0.82, 1.12, -0.78]}
        onClick={handleModeClick}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = 'auto')}
      >
        {/* Circular Metal Washer Bezel */}
        <mesh position={[0, 0.018, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.145, 0.16, 0.036, 24]} />
          <meshStandardMaterial color="#b4b8be" roughness={0.28} metalness={0.88} />
        </mesh>
        {/* Dark Housing Well */}
        <mesh position={[0, 0.04, 0]}>
          <cylinderGeometry args={[0.09, 0.09, 0.03, 20]} />
          <meshStandardMaterial color="#232220" roughness={0.75} metalness={0.2} />
        </mesh>
        {/* Tilting Mechanical Lever */}
        <group ref={modeTogglePivotRef} position={[0, 0.045, 0]}>
          <mesh position={[0, 0.095, 0]} castShadow>
            <boxGeometry args={[0.068, 0.18, 0.095]} />
            <meshStandardMaterial color="#3c3a37" roughness={0.45} metalness={0.42} />
          </mesh>
          {/* Tip indicator stripe */}
          <mesh position={[0, 0.186, 0]}>
            <boxGeometry args={[0.056, 0.012, 0.082]} />
            <meshStandardMaterial
              color={audioMode === 1 ? '#ffb84d' : '#38bdf8'}
              emissive={audioMode === 1 ? '#ffb84d' : '#38bdf8'}
              emissiveIntensity={0.85}
            />
          </mesh>
        </group>
      </group>

      {/* ==================== TOP DECK: RECORD BUTTON + STATUS LED ==================== */}
      <group position={[0.82, 0, -0.78]}>
        {/* Dark Machined Outer Rim */}
        <mesh position={[0, 1.135, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.205, 0.215, 0.035, 32]} />
          <meshStandardMaterial color="#22211f" roughness={0.42} metalness={0.42} />
        </mesh>
        {/* Tactile Crimson Record Cap */}
        <group
          ref={recBtnRef}
          position={[0, 1.168, 0]}
          onClick={handleRecordClick}
          onPointerOver={() => (document.body.style.cursor = 'pointer')}
          onPointerOut={() => (document.body.style.cursor = 'auto')}
        >
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.165, 0.172, 0.068, 32]} />
            <meshPhysicalMaterial
              color="#d42b24"
              emissive={isRecording ? '#ff2c24' : '#000000'}
              emissiveIntensity={isRecording ? 0.6 : 0}
              roughness={0.34}
              metalness={0.06}
              clearcoat={0.28}
            />
          </mesh>
          {/* Subtle central white record dot */}
          <mesh position={[0, 0.036, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.044, 20]} />
            <meshStandardMaterial color="#f5f3ed" roughness={0.4} />
          </mesh>
        </group>
        {/* Glowing Red Record Status LED beside button */}
        <mesh position={[-0.27, 1.136, 0]}>
          <sphereGeometry args={[0.034, 16, 16]} />
          <meshStandardMaterial
            color={isRecording ? '#ff2a22' : '#3a1416'}
            emissive={isRecording ? '#ff2219' : '#000000'}
            emissiveIntensity={isRecording ? 2.6 : 0}
            roughness={0.22}
          />
        </mesh>
      </group>

      {/* ==================== TOP DECK: RECESSED 3D OLED SCREEN ==================== */}
      <group position={[0.02, 1.124, 0.72]}>
        {/* Dark Recessed Bezel */}
        <mesh position={[0, 0.008, 0]} receiveShadow>
          <boxGeometry args={[0.66, 0.02, 0.35]} />
          <meshStandardMaterial color="#141618" roughness={0.32} metalness={0.3} />
        </mesh>
        {/* Live Emissive OLED Canvas Plane */}
        <mesh position={[0, 0.0195, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.6, 0.3]} />
          <meshStandardMaterial
            map={oledTex}
            emissiveMap={oledTex}
            emissive="#ffffff"
            emissiveIntensity={0.94}
            roughness={0.14}
            metalness={0.05}
            polygonOffset
            polygonOffsetFactor={-2}
          />
        </mesh>
      </group>

      {/* ==================== TOP DECK: KNURLED ALUMINUM BPM ENCODER ==================== */}
      <group
        position={[0.78, 1.12, 0.68]}
        onPointerDown={handleEncoderDown}
        onPointerOver={() => (document.body.style.cursor = 'ns-resize')}
        onPointerOut={() => (document.body.style.cursor = 'auto')}
      >
        {/* Collar */}
        <mesh position={[0, 0.015, 0]}>
          <cylinderGeometry args={[0.175, 0.185, 0.03, 28]} />
          <meshStandardMaterial color="#9ea4ac" roughness={0.38} metalness={0.78} />
        </mesh>
        {/* Rotatable Knurled Metal Knob */}
        <group ref={encoderKnobRef} position={[0, 0.125, 0]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.142, 0.148, 0.2, 32]} />
            <meshPhysicalMaterial
              color="#b4bac2"
              roughness={0.25}
              metalness={0.94}
              anisotropy={0.75}
              bumpMap={brushedSteelMap}
              bumpScale={0.006}
            />
          </mesh>
          {/* Dark machined index notch */}
          <mesh position={[0, 0.102, 0.075]}>
            <boxGeometry args={[0.022, 0.01, 0.08]} />
            <meshStandardMaterial color="#1e1d1b" roughness={0.6} />
          </mesh>
        </group>
      </group>
    </group>
  );
};
