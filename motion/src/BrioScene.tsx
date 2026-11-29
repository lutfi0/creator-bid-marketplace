// Brio on a stage: the 3D canvas, the ground shadow and the small movements that make it alive.
import { ThreeCanvas } from '@remotion/three';
import React from 'react';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { Brio3D, Lights, type Mood } from './Brio3D';

/** A blink every few seconds, three frames down and three up. */
function blinkAt(frame: number, fps: number): number {
  const t = frame % Math.round(fps * 2.9);
  return t < 3 ? t / 3 : t < 6 ? (6 - t) / 3 : 0;
}

export interface BrioSceneProps {
  mood: Mood;
  size: number;
  /** Frames since this mood began, for the hop that marks a change. */
  since?: number;
  /** Stands still, for the pictures the app swaps between. */
  still?: boolean;
  shadow?: boolean;
  /** How long the loop this is part of lasts. The movements fit a whole number of times into it. */
  loopSeconds?: number;
}

export function BrioScene({ mood, size, since = 100, still = false, shadow = true, loopSeconds = 8 }: BrioSceneProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seconds = still ? 0 : frame / fps;
  // `times` is how often something happens in eight seconds; rounded to whole turns of this loop,
  // so that its end joins its start without a jump.
  const cycle = (times: number) => Math.sin((seconds / loopSeconds) * Math.max(1, Math.round((times * loopSeconds) / 8)) * Math.PI * 2);
  const hop = still ? 0 : interpolate(since, [0, 5, 11, 15], [0, 0.2, -0.02, 0], { extrapolateRight: 'clamp' });
  const squash = still ? 0 : interpolate(since, [0, 3, 9, 13, 17], [0.07, -0.05, 0, 0.05, 0], { extrapolateRight: 'clamp' }) + 0.008 * cycle(5);
  const lift = hop + 0.045 * cycle(5);
  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      {shadow && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: size * 0.115,
            width: size * (0.44 - lift * 0.35),
            height: size * 0.04,
            transform: 'translateX(-50%)',
            borderRadius: '50%',
            background: 'rgba(16, 32, 26, 0.14)',
            filter: `blur(${size * 0.012}px)`,
          }}
        />
      )}
      <ThreeCanvas width={size} height={size} flat camera={{ position: [0, 0.35, 10.2], fov: 20 }} gl={{ antialias: true, alpha: true }} style={{ position: 'absolute', inset: 0 }} onCreated={({ camera }) => camera.lookAt(0, 0.02, 0)}>
        <Lights />
        <group position={[-0.1, 0, 0]} scale={0.94}>
          <Brio3D
            mood={mood}
            blink={still || mood === 'done' ? 0 : blinkAt(frame, fps)}
            turn={still ? -0.24 : -0.24 + 0.13 * cycle(mood === 'search' ? 3 : 2)}
            lift={lift}
            squash={squash}
            wave={still ? 0 : mood === 'idle' ? Math.max(0, cycle(2)) * Math.abs(Math.sin(seconds * 9)) : cycle(8)}
            spark={still ? 0.1 : (seconds / 2) % 1}
          />
        </group>
      </ThreeCanvas>
    </div>
  );
}
