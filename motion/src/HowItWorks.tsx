// "How it works" as one short film of the product, four seconds a step, with Brio looking on.
// The first page shows the step's words beside it and follows the film's time.
import React from 'react';
import { AbsoluteFill, Img, interpolate, Loop, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, type Mood } from './Brio3D';
import { BrioScene } from './BrioScene';

export const STEP_FRAMES = 120;
export const HOW_FRAMES = STEP_FRAMES * 4;

const INK = COLORS.ink;
const MUTED = '#5c665f';
const LINE = '#e4e2da';
const LINE_STRONG = '#cfcdc3';
const FONT = "'Fira Sans', sans-serif";

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const money = (value: number, digits = 0) => value.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Rises into place when its moment comes. */
function useEnter(delay: number): React.CSSProperties {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = spring({ frame: frame - delay, fps, config: { damping: 16, mass: 0.6 } });
  return { opacity: interpolate(t, [0, 0.6], [0, 1], clamp), transform: `translateY(${(1 - t) * 34}px)` };
}

const Rise: React.FC<{ delay: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ delay, style, children }) => (
  <div style={{ ...style, ...useEnter(delay) }}>{children}</div>
);

const card: React.CSSProperties = { background: '#fff', border: `2px solid ${LINE_STRONG}`, borderRadius: 10, padding: 36, boxSizing: 'border-box' };

const Chip: React.FC<{ children: React.ReactNode; tone?: 'lime' | 'apricot' | 'plain' }> = ({ children, tone = 'plain' }) => (
  <span
    style={{
      display: 'inline-block',
      padding: '8px 16px',
      borderRadius: 6,
      fontSize: 24,
      fontWeight: 600,
      background: tone === 'lime' ? COLORS.lime : tone === 'apricot' ? COLORS.apricot : '#eeede7',
    }}
  >
    {children}
  </span>
);

const Button: React.FC<{ label: string; pressAt: number; done: string }> = ({ label, pressAt, done }) => {
  const frame = useCurrentFrame();
  const pressed = frame >= pressAt + 6;
  const scale = interpolate(frame, [pressAt, pressAt + 4, pressAt + 10], [1, 0.95, 1], clamp);
  return (
    <div
      style={{
        transform: `scale(${scale})`,
        background: pressed ? COLORS.lime : INK,
        color: pressed ? INK : '#fff',
        borderRadius: 8,
        padding: '22px 0',
        textAlign: 'center',
        fontSize: 30,
        fontWeight: 600,
      }}
    >
      {pressed ? `✓ ${done}` : label}
    </div>
  );
};

const Face: React.FC<{ src?: string; name: string; size: number; square?: boolean }> = ({ src, name, size, square }) =>
  src ? (
    <Img src={staticFile(src)} style={{ width: size, height: size, borderRadius: square ? 8 : '50%', objectFit: 'cover' }} />
  ) : (
    <div style={{ width: size, height: size, borderRadius: '50%', background: INK, color: COLORS.lime, display: 'grid', placeItems: 'center', fontSize: size * 0.34, fontWeight: 700 }}>
      {name
        .split(' ')
        .map((part) => part[0])
        .join('')}
    </div>
  );

/* ---------- 1. the brief ---------- */
const BriefStep: React.FC = () => (
  <Rise delay={0} style={{ ...card, width: 720 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
      <Face src="img/brands/luma-beauty.png" name="Luma Beauty" size={74} square />
      <div>
        <div style={{ fontSize: 26, color: MUTED }}>Luma Beauty</div>
        <div style={{ fontSize: 42, fontWeight: 700, letterSpacing: '-0.02em' }}>Glow Renew Serum</div>
      </div>
    </div>
    <div style={{ display: 'flex', gap: 12, margin: '26px 0 14px' }}>
      <Chip tone="apricot">TikTok</Chip>
      <Chip>Germany</Chip>
      <Chip>Beauty</Chip>
    </div>
    {[
      ['Budget', '3,000 EUR', 'only the brand sees it'],
      ['Target per 1,000 views', '15.00 EUR', ''],
      ['Creators wanted', 'at least 3', ''],
    ].map(([label, value, note], index) => (
      <Rise key={label} delay={14 + index * 10} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: `2px solid ${LINE}`, padding: '22px 0', fontSize: 28 }}>
        <span style={{ color: MUTED }}>{label}</span>
        <span style={{ fontWeight: 700 }}>
          {note && <span style={{ fontWeight: 400, color: MUTED, fontSize: 22, marginRight: 14 }}>{note}</span>}
          {value}
        </span>
      </Rise>
    ))}
    <Rise delay={46} style={{ marginTop: 12 }}>
      <Button label="Publish campaign" pressAt={78} done="Live for matching creators" />
    </Rise>
  </Rise>
);

/* ---------- 2. the rate ---------- */
const RateStep: React.FC = () => {
  const frame = useCurrentFrame();
  const rate = Math.round(interpolate(frame, [20, 48, 66, 74], [465, 652, 581, 581], clamp));
  const at = (value: number) => ((value - 400) / (720 - 400)) * 100;
  const under = rate <= 581;
  return (
    <Rise delay={0} style={{ ...card, width: 720 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <Face src="img/creators/milabrandt.jpg" name="Mila Brandt" size={74} />
        <div>
          <div style={{ fontSize: 26, color: MUTED }}>Mila Brandt, creator</div>
          <div style={{ fontSize: 42, fontWeight: 700, letterSpacing: '-0.02em' }}>Name your rate</div>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 34, fontSize: 26 }}>
        <span style={{ color: MUTED }}>Suggested for you</span>
        <span style={{ fontWeight: 700 }}>465 to 698 EUR</span>
      </div>
      <div style={{ position: 'relative', height: 60, marginTop: 14 }}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: 24, height: 12, background: '#eeede7', borderRadius: 6 }} />
        <div style={{ position: 'absolute', left: `${at(465)}%`, width: `${at(698) - at(465)}%`, top: 24, height: 12, background: COLORS.lime }} />
        <div style={{ position: 'absolute', left: `${at(rate)}%`, top: 6, width: 48, height: 48, marginLeft: -24, borderRadius: '50%', background: INK, border: `5px solid ${COLORS.lime}`, boxSizing: 'border-box' }} />
      </div>
      <div style={{ fontSize: 110, fontWeight: 700, letterSpacing: '-0.03em', margin: '10px 0 4px', fontVariantNumeric: 'tabular-nums' }}>
        {money(rate)} <span style={{ fontSize: 40, color: MUTED }}>EUR</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 28, fontWeight: 600, minHeight: 50, marginBottom: 20 }}>
        <span style={{ width: 40, height: 40, borderRadius: '50%', background: under ? COLORS.lime : COLORS.apricot, display: 'grid', placeItems: 'center' }}>{under ? '✓' : '!'}</span>
        {under ? 'At or under the brand’s target' : 'Above the brand’s target'}
      </div>
      <Button label="Send offer" pressAt={88} done="Sent. Nobody else sees it" />
    </Rise>
  );
};

/* ---------- 3. the selection ---------- */
const OFFERS: { name: string; photo?: string; cost: number; cpm: number }[] = [
  { name: 'Jonas Reyes', photo: 'img/creators/jonasreyes.jpg', cost: 599.15, cpm: 7.28 },
  { name: 'Julia Beck', photo: 'img/creators/juliabeck.jpg', cost: 374.9, cpm: 11.68 },
  { name: 'Nova Kaya', cost: 416.3, cpm: 12.34 },
  { name: 'Zoë Petrakis', photo: 'img/creators/zoe-petrakis.jpg', cost: 610, cpm: 12.9 },
  { name: 'Mila Brandt', photo: 'img/creators/milabrandt.jpg', cost: 668.15, cpm: 14.98 },
  { name: 'Thea Koch', photo: 'img/creators/theakoch.jpg', cost: 520, cpm: 15.4 },
];
const BUDGET = 3000;

const SelectStep: React.FC = () => {
  const frame = useCurrentFrame();
  let running = 0;
  const rows = OFFERS.map((offer, index) => {
    const fits = running + offer.cost <= BUDGET;
    if (fits) running += offer.cost;
    return { ...offer, fits, when: 28 + index * 11 };
  });
  const spent = rows.reduce((sum, row) => sum + (row.fits ? interpolate(frame, [row.when, row.when + 8], [0, row.cost], clamp) : 0), 0);
  return (
    <Rise delay={0} style={{ ...card, width: 720, padding: '30px 36px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={{ fontSize: 36, fontWeight: 700 }}>Deadline reached</span>
        <span style={{ fontSize: 22, color: MUTED }}>lowest cost per 1,000 views first</span>
      </div>
      <div style={{ margin: '18px 0 8px', height: 30, background: '#eeede7', borderRadius: 6, overflow: 'hidden' }}>
        <div style={{ width: `${(spent / BUDGET) * 100}%`, height: '100%', background: COLORS.lime }} />
      </div>
      <div style={{ fontSize: 24, color: MUTED, marginBottom: 8, fontVariantNumeric: 'tabular-nums' }}>
        <strong style={{ color: INK }}>{money(spent)}</strong> of {money(BUDGET)} EUR budget used
      </div>
      {rows.map((row, index) => {
        const decided = frame >= row.when;
        return (
          <Rise key={row.name} delay={6 + index * 4} style={{ display: 'flex', alignItems: 'center', gap: 18, borderTop: `2px solid ${LINE}`, padding: '12px 10px', margin: '0 -10px', background: row.name === 'Mila Brandt' ? '#fff1e6' : undefined }}>
            <Face src={row.photo} name={row.name} size={54} />
            <span style={{ flex: 1, fontSize: 28, fontWeight: 600 }}>{row.name}</span>
            <span style={{ fontSize: 24, color: MUTED, width: 90, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{money(row.cpm, 2)}</span>
            <span style={{ width: 170, textAlign: 'right' }}>{decided ? row.fits ? <Chip tone="lime">✓ Accepted</Chip> : <Chip tone="apricot">No room</Chip> : null}</span>
          </Rise>
        );
      })}
    </Rise>
  );
};

/* ---------- 4. the video, posted and paid ---------- */
const DeliverStep: React.FC = () => (
  <div style={{ display: 'flex', gap: 30, width: 720, alignItems: 'stretch' }}>
    <Rise delay={0} style={{ width: 340, height: 604, borderRadius: 10, overflow: 'hidden', border: `2px solid ${LINE_STRONG}` }}>
      <Loop durationInFrames={120}>
        <OffthreadVideo muted src={staticFile('video/creator-filming.mp4')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </Loop>
    </Rise>
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 20 }}>
      {['Video uploaded', 'Approved by the brand', 'Posted on TikTok'].map((label, index) => (
        <Rise key={label} delay={14 + index * 18} style={{ ...card, padding: '24px 22px', display: 'flex', alignItems: 'center', gap: 18, fontSize: 28, fontWeight: 600 }}>
          <span style={{ width: 44, height: 44, flex: 'none', borderRadius: '50%', background: COLORS.lime, display: 'grid', placeItems: 'center' }}>✓</span>
          {label}
        </Rise>
      ))}
      <Rise delay={72} style={{ background: INK, borderRadius: 10, padding: '28px 26px', color: '#fff' }}>
        <div style={{ fontSize: 26, color: '#c4cdc7' }}>Payout released</div>
        <div style={{ fontSize: 58, fontWeight: 700, color: COLORS.lime, letterSpacing: '-0.02em' }}>581 EUR</div>
      </Rise>
    </div>
  </div>
);

const STEPS: { view: React.FC; mood: Mood }[] = [
  { view: BriefStep, mood: 'idle' },
  { view: RateStep, mood: 'thinking' },
  { view: SelectStep, mood: 'search' },
  { view: DeliverStep, mood: 'done' },
];

export const HowItWorks: React.FC = () => {
  const frame = useCurrentFrame();
  const index = Math.min(STEPS.length - 1, Math.floor(frame / STEP_FRAMES));
  const local = frame - index * STEP_FRAMES;
  const { view: View, mood } = STEPS[index]!;
  const leaving = interpolate(local, [STEP_FRAMES - 9, STEP_FRAMES - 1], [1, 0], clamp);
  return (
    <AbsoluteFill style={{ background: '#eeede7', fontFamily: FONT, color: INK }}>
      {/* Each step is its own sequence, so that its clocks start at zero. */}
      <StepClock offset={index * STEP_FRAMES}>
        <div style={{ position: 'absolute', left: 60, top: 0, bottom: 0, display: 'flex', alignItems: 'center', opacity: leaving }}>
          <View />
        </div>
      </StepClock>
      <div style={{ position: 'absolute', right: 0, bottom: 40 }}>
        <BrioScene mood={mood} size={440} since={index === 0 ? 100 : local} />
      </div>
    </AbsoluteFill>
  );
};

const StepClock: React.FC<{ offset: number; children: React.ReactNode }> = ({ offset, children }) => (
  <Sequence from={offset} durationInFrames={STEP_FRAMES} layout="none">
    {children}
  </Sequence>
);
