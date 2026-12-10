import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioMode, RingPhysicsState, SpinPhysicsMode } from '../engine/sequencerMath';
import { BaseUnit } from './BaseUnit';
import { SequencerStack } from './SequencerStack';
import {
  createBrushedSteelTexture,
  createConcreteFloorTextures,
  createContactShadowTexture,
  createMattePlasticBumpTexture,
} from './textures';

/**
 * Probes WebGL2 renderer string once to detect CPU/Software WebGL (SwiftShader, llvmpipe, etc.).
 * Frees the temporary probe context cleanly.
 */
function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * Software-WebGL frame pacer: waits for GPU command fence completion + 80ms breathing pause
 * before calling invalidate(), ensuring smooth headless Chromium rendering without starving DOM events.
 */
const SoftwareGlPacer: React.FC<{ active: boolean }> = ({ active }) => {
  const { gl, invalidate } = useThree();

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timerId = 0;

    const scheduleNext = () => {
      if (cancelled) return;
      const ctx = gl.getContext();
      if (ctx && 'fenceSync' in ctx) {
        const gl2 = ctx as WebGL2RenderingContext;
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl2.flush();
        const poll = () => {
          if (cancelled) {
            if (sync) gl2.deleteSync(sync);
            return;
          }
          const status = sync ? gl2.getSyncParameter(sync, gl2.SYNC_STATUS) : gl2.SIGNALED;
          if (status === gl2.UNSIGNALED) {
            timerId = window.setTimeout(poll, 8);
          } else {
            if (sync) gl2.deleteSync(sync);
            timerId = window.setTimeout(() => {
              if (!cancelled) {
                invalidate();
                scheduleNext();
              }
            }, 80);
          }
        };
        timerId = window.setTimeout(poll, 8);
      } else {
        timerId = window.setTimeout(() => {
          if (!cancelled) {
            invalidate();
            scheduleNext();
          }
        }, 90);
      }
    };

    invalidate();
    scheduleNext();

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [active, gl, invalidate]);

  return null;
};

/**
 * Responsive camera framer: adjusts camera distance on narrow mobile viewports so the entire
 * DÖNER-1 tower + base unit fits cleanly without clipping.
 */
const ResponsiveCameraFramer: React.FC = () => {
  const { camera, size } = useThree();
  const initializedRef = useRef(false);

  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    if (aspect < 0.78) {
      // Portrait mobile framing: step back cleanly to frame elevated tower & base
      camera.position.set(-4.95, 5.75, 12.2);
    } else if (!initializedRef.current || aspect >= 0.78) {
      // Iconic reference 3/4 product framing on desktop & tablet
      camera.position.set(-3.65, 5.1, 8.85);
    }
    initializedRef.current = true;
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);

  return null;
};

/**
 * Zero-dependency procedural RoomEnvironment IBL + warm concrete studio tabletop + grounded contact shadow.
 */
const StudioEnvironment: React.FC<{ isSoftwareGl: boolean }> = ({ isSoftwareGl }) => {
  const { gl, scene } = useThree();

  const floorTex = useMemo(() => createConcreteFloorTextures(), []);
  const shadowTex = useMemo(() => createContactShadowTexture(), []);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.52;
    roomEnv.dispose();
    pmrem.dispose();

    const maxAniso = gl.capabilities.getMaxAnisotropy();
    floorTex.map.anisotropy = maxAniso;
    floorTex.bumpMap.anisotropy = maxAniso;

    return () => {
      scene.environment = null;
      envTarget.dispose();
      floorTex.map.dispose();
      floorTex.bumpMap.dispose();
      shadowTex.dispose();
    };
  }, [gl, scene, floorTex, shadowTex]);

  return (
    <>
      <color attach="background" args={['#aba497']} />
      <fog attach="fog" args={['#aba497', 12, 30]} />

      {/* Calibrated Studio 3-Point Rig (Warm Key, Cool Fill, Sculptural Rim) */}
      <hemisphereLight args={['#eceae4', '#7a7266', 0.44]} />

      {/* Primary Soft Studio Key Light (Warm Daylight from Upper-Right-Front matching photo) */}
      <directionalLight
        position={[6.5, 9.6, 5.8]}
        intensity={1.22}
        color="#fff4e2"
        castShadow={!isSoftwareGl}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={1}
        shadow-camera-far={26}
        shadow-camera-left={-4.8}
        shadow-camera-right={4.8}
        shadow-camera-top={6.2}
        shadow-camera-bottom={-3.5}
        shadow-bias={-0.0005}
        shadow-normalBias={0.025}
      />

      {/* Subtle Cool Fill Light from Left */}
      <directionalLight position={[-6.5, 4.5, 2.8]} intensity={0.34} color="#d6e4f5" />

      {/* Crisp Studio Rim Light from Rear-Top to Accent Brushed Steel & Chamfers */}
      <directionalLight position={[1.2, 6.8, -6.5]} intensity={0.58} color="#fff9ee" />

      {/* Architectural Matte Concrete Studio Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[52, 52]} />
        <meshStandardMaterial
          map={floorTex.map}
          bumpMap={floorTex.bumpMap}
          bumpScale={0.018}
          color="#cfc9be"
          roughness={0.94}
          metalness={0.02}
        />
      </mesh>

      {/* Soft Radial Contact Shadow Plane Grounded Beneath the Base Chassis */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-0.22, 0.014, -0.06]}>
        <planeGeometry args={[4.8, 4.8]} />
        <meshBasicMaterial
          map={shadowTex}
          transparent
          opacity={0.78}
          depthWrite={false}
        />
      </mesh>
    </>
  );
};

export interface DonerSceneProps {
  pads: boolean[][];
  playheads: [boolean, boolean, boolean, boolean];
  isPlaying: boolean;
  bpm: number;
  audioMode: AudioMode;
  spinMode: SpinPhysicsMode;
  isRecording: boolean;
  recordRemaining: number;
  ringPhysicsRef: React.MutableRefObject<RingPhysicsState[]>;
  ringSpeedRatiosRef: React.MutableRefObject<number[]>;
  onTogglePlay: () => void;
  onToggleMode: () => void;
  onToggleRecord: () => void;
  onChangeBpm: (bpm: number) => void;
  onTogglePad: (ringIndex: number, stepIndex: number) => void;
  onTogglePlayhead: (playheadIndex: number) => void;
}

export const DonerScene: React.FC<DonerSceneProps> = ({
  pads,
  playheads,
  isPlaying,
  bpm,
  audioMode,
  spinMode,
  isRecording,
  recordRemaining,
  ringPhysicsRef,
  ringSpeedRatiosRef,
  onTogglePlay,
  onToggleMode,
  onToggleRecord,
  onChangeBpm,
  onTogglePad,
  onTogglePlayhead,
}) => {
  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const [orbitLocked, setOrbitLocked] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Shared procedural PBR micro-textures
  const plasticBump = useMemo(() => createMattePlasticBumpTexture(), []);
  const brushedSteelMap = useMemo(() => createBrushedSteelTexture(), []);

  useEffect(() => {
    return () => {
      plasticBump.dispose();
      brushedSteelMap.dispose();
    };
  }, [plasticBump, brushedSteelMap]);

  const activePlayheadCount = useMemo(
    () => playheads.filter(Boolean).length,
    [playheads],
  );

  const containerRef = useRef<HTMLDivElement>(null);

  if (contextLost) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#aba497] text-[#282622]">
        <div className="text-center space-y-2">
          <p className="text-base font-medium">3D Viewport Context Interrupted</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 text-sm bg-[#242320] text-[#f4f2ec] rounded-md"
          >
            Reload Viewport
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="doner-canvas-container"
      className="w-full h-full relative"
    >
      <Canvas
        frameloop={isSoftwareGl ? 'demand' : 'always'}
        shadows={!isSoftwareGl}
        dpr={isSoftwareGl ? 1 : [1, 2]}
        camera={{
          position: [-3.65, 5.1, 8.85],
          fov: 33,
          near: 0.1,
          far: 80,
        }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.9,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        onCreated={({ gl }) => {
          const dom = gl.domElement;
          dom.addEventListener('webglcontextlost', (ev) => {
            ev.preventDefault();
            setContextLost(true);
          });
          dom.addEventListener('webglcontextrestored', () => {
            setContextLost(false);
          });
        }}
      >
        <SoftwareGlPacer active={isSoftwareGl} />
        <ResponsiveCameraFramer />
        <StudioEnvironment isSoftwareGl={isSoftwareGl} />

        {/* Complete DÖNER-1 Hardware Assembly */}
        <group position={[0, 0, 0]} rotation={[0, 0.14, 0]}>
          <BaseUnit
            isPlaying={isPlaying}
            bpm={bpm}
            audioMode={audioMode}
            spinMode={spinMode}
            activePlayheadCount={activePlayheadCount}
            isRecording={isRecording}
            recordRemaining={recordRemaining}
            ringSpeedRatiosRef={ringSpeedRatiosRef}
            plasticBump={plasticBump}
            brushedSteelMap={brushedSteelMap}
            onTogglePlay={onTogglePlay}
            onToggleMode={onToggleMode}
            onToggleRecord={onToggleRecord}
            onChangeBpm={onChangeBpm}
            onDragLockChange={setOrbitLocked}
          />
          <SequencerStack
            pads={pads}
            playheads={playheads}
            isPlaying={isPlaying}
            bpm={bpm}
            audioMode={audioMode}
            spinMode={spinMode}
            ringPhysicsRef={ringPhysicsRef}
            ringSpeedRatiosRef={ringSpeedRatiosRef}
            plasticBump={plasticBump}
            brushedSteelMap={brushedSteelMap}
            onTogglePad={onTogglePad}
            onTogglePlayhead={onTogglePlayhead}
            onDragLockChange={setOrbitLocked}
          />
        </group>

        <OrbitControls
          makeDefault
          enabled={!orbitLocked}
          target={[0, 2.54, 0]}
          enablePan={false}
          enableDamping={!isSoftwareGl}
          dampingFactor={0.07}
          minDistance={4.4}
          maxDistance={15.5}
          minPolarAngle={0.16}
          maxPolarAngle={Math.PI / 2 - 0.04}
        />
      </Canvas>
    </div>
  );
};
