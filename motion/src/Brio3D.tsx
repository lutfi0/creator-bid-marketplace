// Brio, built from the same shapes as the logo: the offer bowl, given thickness, a face and limbs.
// Every part is a plain geometry, so the colours are exactly the product's and every part can move.
import React, { useMemo } from 'react';
import * as THREE from 'three';

export const COLORS = {
  ink: '#10201a',
  body: '#10301f',
  iris: '#5f9c22',
  lime: '#c9f26b',
  apricot: '#ffc9a3',
  paper: '#f5f4ef',
  light: '#f2ffd6',
};

export type Mood = 'idle' | 'thinking' | 'search' | 'done';

export interface Pose {
  mood: Mood;
  /** 0 open, 1 closed. */
  blink?: number;
  /** Radians the whole character is turned. */
  turn?: number;
  /** Height above the ground. */
  lift?: number;
  /** Sideways squash and stretch, 0 none. */
  squash?: number;
  /** -1..1, a swing of the free arm. */
  wave?: number;
  /** 0..1, turns the sparks and makes them breathe. */
  spark?: number;
}

const DEPTH = 0.62;
const BEVEL = 0.1;
const FRONT = DEPTH / 2 + BEVEL;

/** The flat-left, round-right outline. */
function bodyShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.98, 1.02);
  s.lineTo(-0.08, 1.02);
  s.bezierCurveTo(0.62, 1.02, 1.03, 0.55, 1.03, -0.02);
  s.bezierCurveTo(1.03, -0.6, 0.6, -0.98, -0.02, -0.98);
  s.lineTo(-0.98, -0.98);
  s.quadraticCurveTo(-1.04, -0.98, -1.04, -0.92);
  s.lineTo(-1.04, 0.96);
  s.quadraticCurveTo(-1.04, 1.02, -0.98, 1.02);
  return s;
}

function starShape(r: number): THREE.Shape {
  const s = new THREE.Shape();
  const k = r * 0.16;
  s.moveTo(0, r);
  s.quadraticCurveTo(k, k, r, 0);
  s.quadraticCurveTo(k, -k, 0, -r);
  s.quadraticCurveTo(-k, -k, -r, 0);
  s.quadraticCurveTo(-k, k, 0, r);
  return s;
}

const solid = (color: string, glow = 0, roughness = 0.82) => (
  <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow} roughness={roughness} metalness={0} />
);

/** A rounded bar between two points: arms, legs, handles and the strokes of the check mark. */
function Limb({ from, to, radius, color, glow = 0 }: { from: [number, number, number]; to: [number, number, number]; radius: number; color: string; glow?: number }) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const middle = a.clone().add(b).multiplyScalar(0.5);
  const direction = b.clone().sub(a);
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
  return (
    <mesh position={middle} quaternion={rotation}>
      <capsuleGeometry args={[radius, direction.length(), 12, 32]} />
      {solid(color, glow)}
    </mesh>
  );
}

/** A soft round light, drawn once and used behind the eyes and the sparks. */
function useHalo(color: string): THREE.Texture {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d')!;
    const gradient = context.createRadialGradient(64, 64, 6, 64, 64, 64);
    gradient.addColorStop(0, `${color}cc`);
    gradient.addColorStop(0.35, `${color}55`);
    gradient.addColorStop(1, `${color}00`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }, [color]);
}

function Eye({ x, y, mood, blink }: { x: number; y: number; mood: Mood; blink: number }) {
  const halo = useHalo(COLORS.lime);
  const happy = mood === 'done';
  return (
    <group position={[x, y, FRONT + 0.02]}>
      <sprite scale={[0.55, 0.55, 1]} position={[0, 0, 0.16]}>
        <spriteMaterial map={halo} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={(happy ? 0.12 : 0.42) * (1 - blink)} />
      </sprite>
      {happy ? (
        <mesh position={[0, -0.04, 0.04]}>
          <torusGeometry args={[0.125, 0.042, 16, 40, Math.PI]} />
          <meshBasicMaterial color={COLORS.light} />
        </mesh>
      ) : (
        <group scale={[1, Math.max(0.08, 1 - blink), 1]}>
          <mesh scale={[1, 1.1, 0.42]}>
            <sphereGeometry args={[0.145, 48, 48]} />
            <meshBasicMaterial color={COLORS.light} />
          </mesh>
          <mesh position={[0.022, mood === 'thinking' ? 0.045 : 0.028, 0.05]} scale={[1, 1.08, 0.35]}>
            <sphereGeometry args={[0.092, 40, 40]} />
            <meshBasicMaterial color={COLORS.iris} />
          </mesh>
          <mesh position={[0.058, mood === 'thinking' ? 0.085 : 0.07, 0.092]}>
            <sphereGeometry args={[0.032, 20, 20]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        </group>
      )}
    </group>
  );
}

export function Brio3D({ mood, blink = 0, turn = -0.22, lift = 0, squash = 0, wave = 0, spark = 0 }: Pose) {
  const shape = useMemo(bodyShape, []);
  const star = useMemo(() => starShape(0.24), []);
  const smallStar = useMemo(() => starShape(0.12), []);
  const halo = useHalo(COLORS.lime);
  const belly = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-0.66, 0);
    s.lineTo(0.66, 0);
    s.absarc(0, 0, 0.66, 0, Math.PI, true);
    return s;
  }, []);
  // The lit edge follows the round side of the body.
  const edge = useMemo(() => {
    const points = bodyShape()
      .getSpacedPoints(400)
      .filter((p) => p.x > 0.38 && p.y > -0.9 && p.y < 0.94)
      .sort((a, b) => b.y - a.y)
      .map((p) => new THREE.Vector3(p.x * 1.062, p.y * 1.045, -0.2));
    return new THREE.CatmullRomCurve3(points);
  }, []);

  const eyeLift = mood === 'thinking' ? 0.07 : 0;
  const eyeShift = mood === 'thinking' ? 0.08 : mood === 'search' ? 0.05 : 0;
  const breathe = 1 + 0.12 * Math.sin(spark * Math.PI * 2);

  return (
    <group position={[0, lift, 0]} rotation={[0, turn, 0]} scale={[1 + squash, 1 - squash, 1]}>
      <mesh position={[0, 0, -DEPTH / 2]}>
        <extrudeGeometry args={[shape, { depth: DEPTH, bevelEnabled: true, bevelSize: 0.06, bevelThickness: BEVEL, bevelSegments: 12, curveSegments: 96 }]} />
        {solid(COLORS.body, 0, 0.78)}
      </mesh>
      <mesh>
        <tubeGeometry args={[edge, 160, 0.022, 12, false]} />
        <meshBasicMaterial color={COLORS.lime} transparent opacity={0.9} />
      </mesh>

      {/* belly */}
      <mesh position={[-0.01, -0.12, FRONT - 0.02]}>
        <extrudeGeometry args={[belly, { depth: 0.04, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.035, bevelSegments: 6, curveSegments: 80 }]} />
        {solid(COLORS.lime, 0.34, 0.9)}
      </mesh>

      {/* highlight */}
      <group position={[-0.56, 0.54, FRONT + 0.015]}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.22, 0.05, 16, 40, Math.PI / 2]} />
          {solid(COLORS.apricot, 0.34)}
        </mesh>
        {[
          [0, 0.22],
          [-0.22, 0],
        ].map(([x, y]) => (
          <mesh key={`${x}${y}`} position={[x as number, y as number, 0]}>
            <sphereGeometry args={[0.05, 20, 20]} />
            {solid(COLORS.apricot, 0.34)}
          </mesh>
        ))}
      </group>

      <Eye x={-0.32 + eyeShift} y={0.33 + eyeLift} mood={mood} blink={blink} />
      <Eye x={0.24 + eyeShift} y={0.33 + eyeLift} mood={mood} blink={blink} />

      {/* mouth */}
      {mood === 'thinking' ? (
        <Limb from={[-0.06, 0.1, FRONT + 0.03]} to={[0.08, 0.12, FRONT + 0.03]} radius={0.022} color={COLORS.lime} glow={0.6} />
      ) : (
        <mesh position={[-0.035 + eyeShift, mood === 'done' ? 0.115 : 0.1, FRONT + 0.03]} rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[mood === 'done' ? 0.11 : 0.08, 0.026, 12, 40, Math.PI]} />
          <meshBasicMaterial color={COLORS.lime} />
        </mesh>
      )}

      {/* legs */}
      <Limb from={[-0.5, -0.98, 0.04]} to={[-0.5, -1.08, 0.08]} radius={0.21} color={COLORS.body} />
      <Limb from={[0.3, -0.98, 0.04]} to={[0.3, -1.08, 0.08]} radius={0.21} color={COLORS.body} />

      {/* left hand */}
      {mood === 'done' ? (
        <Limb from={[-1.08, -0.02, 0.28]} to={[-1.3, 0.2 + 0.1 * wave, 0.36]} radius={0.19} color={COLORS.body} />
      ) : (
        <Limb from={[-1.04, -0.2, 0.36]} to={[-1.14, -0.3 + 0.04 * wave, 0.38]} radius={0.215} color={COLORS.body} />
      )}
      {/* right hand, with whatever it holds */}
      {mood === 'thinking' ? (
        <Limb from={[0.82, -0.34, 0.46]} to={[0.5, -0.1, FRONT + 0.2]} radius={0.17} color={COLORS.body} />
      ) : mood === 'search' ? (
        <>
          <Limb from={[1.02, -0.08, 0.4]} to={[1.17, 0.08 + 0.06 * wave, 0.52]} radius={0.2} color={COLORS.body} />
          <group position={[1.34 + 0.07 * wave, 0.6 + 0.05 * wave, 0.58]} rotation={[0, 0.2, -0.1 * wave]}>
            <mesh>
              <torusGeometry args={[0.27, 0.07, 20, 64]} />
              {solid(COLORS.lime, 0.36)}
            </mesh>
            <mesh>
              <circleGeometry args={[0.24, 48]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.35} />
            </mesh>
            <Limb from={[-0.08, -0.31, 0]} to={[-0.12, -0.46, 0]} radius={0.065} color={COLORS.lime} glow={0.2} />
          </group>
        </>
      ) : mood === 'done' ? (
        <Limb from={[1.06, -0.02, 0.28]} to={[1.28, 0.2 - 0.1 * wave, 0.36]} radius={0.19} color={COLORS.body} />
      ) : (
        <Limb
          from={[1.02, -0.2, 0.36]}
          to={[1.13 + Math.max(0, wave) * 0.14, -0.3 + Math.max(0, wave) * 0.72, 0.4]}
          radius={0.215}
          color={COLORS.body}
        />
      )}

      {mood === 'done' && (
        <group position={[1.28, 0.78, 0.4]} scale={breathe}>
          <Limb from={[-0.22, 0.02, 0]} to={[-0.06, -0.14, 0]} radius={0.06} color={COLORS.lime} glow={0.5} />
          <Limb from={[-0.06, -0.14, 0]} to={[0.27, 0.2, 0]} radius={0.06} color={COLORS.lime} glow={0.5} />
        </group>
      )}
      {mood === 'thinking' &&
        [0, 1, 2].map((i) => (
          <mesh key={i} position={[0.78 + i * 0.28, 1.08 + i * 0.16 + 0.07 * Math.sin((spark * 3 - i * 0.22) * Math.PI * 2), 0.3]}>
            <sphereGeometry args={[0.055 + i * 0.022, 24, 24]} />
            {solid(COLORS.lime, 0.5)}
          </mesh>
        ))}

      {/* the sparks that say this one is switched on */}
      {(mood === 'idle' || mood === 'search') && (
        <>
          <group position={mood === 'search' ? [0.55, 1.35, 0.3] : [1.2, 0.98, 0.3]} scale={breathe} rotation={[0, 0, 0.5 * Math.sin(spark * Math.PI * 2)]}>
            <sprite scale={[0.9, 0.9, 1]}>
              <spriteMaterial map={halo} transparent depthWrite={false} opacity={0.55} />
            </sprite>
            <mesh>
              <extrudeGeometry args={[star, { depth: 0.05, bevelEnabled: false, curveSegments: 24 }]} />
              {solid(COLORS.lime, 0.36)}
            </mesh>
          </group>
          <group position={mood === 'search' ? [0.98, 1.12, 0.2] : [1.55, 0.58, 0.2]} scale={2 - breathe} rotation={[0, 0, -0.6 * Math.sin(spark * Math.PI * 2)]}>
            <mesh>
              <extrudeGeometry args={[smallStar, { depth: 0.04, bevelEnabled: false, curveSegments: 24 }]} />
              {solid(COLORS.apricot, 0.25)}
            </mesh>
          </group>
        </>
      )}
    </group>
  );
}

export function Lights() {
  return (
    <>
      <ambientLight intensity={1.05} />
      <directionalLight position={[-3, 4, 5]} intensity={1.15} />
      <directionalLight position={[6, 1, -1]} intensity={2.2} color={COLORS.lime} />
      <directionalLight position={[0, -3, 2]} intensity={0.15} color={COLORS.apricot} />
    </>
  );
}
