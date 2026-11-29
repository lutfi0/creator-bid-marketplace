import '@fontsource/fira-sans/latin-400.css';
import '@fontsource/fira-sans/latin-500.css';
import '@fontsource/fira-sans/latin-600.css';
import '@fontsource/fira-sans/latin-700.css';
import '@fontsource/fira-sans/latin-ext-400.css';
import '@fontsource/fira-sans/latin-ext-600.css';
import React from 'react';
import { AbsoluteFill, Composition, Still, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, type Mood } from './Brio3D';
import { BrioScene } from './BrioScene';
import { HowItWorks, HOW_FRAMES } from './HowItWorks';

/** One of the four pictures the app swaps between. */
const Portrait: React.FC<{ mood: Mood }> = ({ mood }) => (
  <AbsoluteFill style={{ background: COLORS.paper }}>
    <BrioScene mood={mood} size={640} still shadow={false} />
  </AbsoluteFill>
);

/** Brio going about its work: says hello, searches, thinks, has an answer. Eight seconds, looping. */
const Loop: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const beats: [number, Mood][] = [
    [0, 'idle'],
    [2, 'search'],
    [4.4, 'thinking'],
    [5.8, 'done'],
    [7.4, 'idle'],
  ];
  const current = [...beats].reverse().find(([at]) => frame >= at * fps)!;
  const since = current[0] === 0 || current[0] === 7.4 ? 100 : frame - Math.round(current[0] * fps);
  return (
    <AbsoluteFill style={{ background: COLORS.paper }}>
      <BrioScene mood={current[1]} size={width} since={current[0] === 7.4 ? frame - Math.round(7.4 * fps) : since} />
    </AbsoluteFill>
  );
};

/** Brio saying hello, on nothing at all, so that it can stand on any colour. Four seconds, looping. */
const Hello: React.FC = () => {
  const { width } = useVideoConfig();
  return (
    <AbsoluteFill>
      <BrioScene mood="idle" size={width} loopSeconds={4} />
    </AbsoluteFill>
  );
};

export const Root: React.FC = () => (
  <>
    {(['idle', 'thinking', 'search', 'done'] as Mood[]).map((mood) => (
      <Still key={mood} id={`brio-${mood}`} component={() => <Portrait mood={mood} />} width={640} height={640} />
    ))}
    <Composition id="brio-loop" component={Loop} durationInFrames={240} fps={30} width={640} height={640} />
    <Composition id="brio-hello" component={Hello} durationInFrames={80} fps={20} width={480} height={480} />
    <Composition id="how-it-works" component={HowItWorks} durationInFrames={HOW_FRAMES} fps={30} width={1200} height={900} />
  </>
);
