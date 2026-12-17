import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  Sequence,
  Solid,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { Video } from '@remotion/media';
import { TransitionSeries, linearTiming, springTiming } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';
import { slide } from '@remotion/transitions/slide';
import { lightLeak } from '@remotion/effects/light-leak';
import { shine } from '@remotion/effects/shine';
import { tvSignalOff } from '@remotion/effects/tv-signal-off';
import { vignette } from '@remotion/effects/vignette';
import { whiteNoise } from '@remotion/effects/white-noise';
import { zoomBlur } from '@remotion/effects/zoom-blur';

const C = {
  night950: '#040711',
  night900: '#0A1228',
  night700: '#1B2A57',
  ink100: '#F2F5FF',
  ink300: '#B5BFE0',
  ink500: '#7D8AB4',
  shirt: '#FFD23F',
  sodium: '#FF9F43',
  green: '#35E08B',
  red: '#FF4838',
};

const FONT_CSS = `
@font-face { font-family: 'Fixel Display'; src: url('${staticFile('fonts/FixelDisplay-ExtraBold.woff2')}') format('woff2'); font-weight: 800; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-Regular.woff2')}') format('woff2'); font-weight: 400; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-SemiBold.woff2')}') format('woff2'); font-weight: 600; }
`;

const SAFE = { left: 64, right: 112 };
const CINEMA_SHADOW = '0 4px 12px rgba(0,0,0,0.98), 0 10px 32px rgba(0,0,0,0.92), 0 0 3px #000';

const SNOW_FLAKES = Array.from({ length: 34 }, (_, i) => {
  const s = (i * 197 + 41) % 997;
  return {
    x0: (s * 73) % 1080,
    y0: (s * 139) % 1920,
    r: 2.5 + (i % 5) * 1.4,
    sp: 3.4 + (i % 4) * 1.1,
    sway: 14 + (i % 3) * 8,
    op: 0.25 + (i % 4) * 0.1,
  };
});

const SnowOverlay: React.FC<{ staticPos?: boolean }> = ({ staticPos = false }) => {
  const frame = staticPos ? 12 : useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', opacity: 0.48 }}>
      {SNOW_FLAKES.map((f, i) => {
        const y = (f.y0 + frame * f.sp) % 1960 - 20;
        const x = f.x0 + Math.sin(frame * 0.04 + i) * f.sway;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: x,
              top: y,
              width: f.r * 2,
              height: f.r * 2,
              borderRadius: '50%',
              backgroundColor: '#EEF6FF',
              opacity: f.op,
              boxShadow: '0 0 8px rgba(238,246,255,0.65)',
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};

const FilmGrain: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        opacity: 0.03,
        mixBlendMode: 'overlay',
        backgroundImage: 'radial-gradient(rgba(255,255,255,0.45) 1px, transparent 0)',
        backgroundSize: '4px 4px',
        backgroundPosition: `${(frame * 17) % 19}px ${(frame * 23) % 17}px`,
      }}
    />
  );
};

const SceneGradient: React.FC = () => (
  <AbsoluteFill
    style={{
      background:
        'linear-gradient(180deg, rgba(4,7,17,0.78) 0%, rgba(4,7,17,0.0) 24%, rgba(4,7,17,0.0) 58%, rgba(4,7,17,0.90) 100%)',
      pointerEvents: 'none',
    }}
  />
);

const AnamorphicFlare: React.FC<{ intensity: number; top?: number; color?: string }> = ({
  intensity,
  top = 960,
  color = C.shirt,
}) => {
  if (intensity <= 0.01) return null;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: intensity }}>
      <div
        style={{
          position: 'absolute',
          top: top - 4,
          left: -120,
          right: -120,
          height: 8,
          background: `linear-gradient(90deg, transparent 0%, ${color} 35%, #FFFFFF 50%, ${color} 65%, transparent 100%)`,
          filter: 'blur(3px)',
          transform: `scaleX(${0.6 + intensity * 0.8})`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: top - 80,
          left: '15%',
          right: '15%',
          height: 160,
          background: `radial-gradient(ellipse at center, rgba(255,244,200,${0.75 * intensity}) 0%, rgba(255,210,63,${0.25 * intensity}) 42%, transparent 72%)`,
        }}
      />
    </AbsoluteFill>
  );
};

const BossHpBar: React.FC<{ label: string; title: string; ratio: number; accent?: string }> = ({
  label,
  title,
  ratio,
  accent = C.green,
}) => (
  <div
    style={{
      padding: '10px 16px',
      borderRadius: 14,
      backgroundColor: 'rgba(6, 11, 26, 0.82)',
      border: `1.5px solid ${accent}`,
      boxShadow: '0 10px 28px rgba(0,0,0,0.68)',
    }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
      <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 18, letterSpacing: '0.12em', color: accent }}>
        {label}
      </span>
      <span style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 21, color: C.shirt }}>
        {title}
      </span>
    </div>
    <div style={{ height: 8, borderRadius: 999, backgroundColor: '#141c38', overflow: 'hidden' }}>
      <div
        style={{
          width: `${Math.max(0, Math.min(1, ratio)) * 100}%`,
          height: '100%',
          background: `linear-gradient(90deg, ${accent}, ${C.shirt})`,
        }}
      />
    </div>
  </div>
);

// Межі нативних 4K-склейок із ep11-show-cuts.json (834f = 27.80s @ 30fps)
const CUT_BOUNDS = [0, 78, 222, 372, 435, 681, 735, 783, 834];

const SHOW_SUBS: Array<{ from: number; to: number; pre: string; hi?: string; post?: string; color?: string }> = [
  { from: 0, to: 78, pre: '«', hi: 'Мінус 5 кг!', post: '»', color: C.green },
  { from: 78, to: 162, pre: '«Але… у тебе є ', hi: 'антибонус', post: '…»', color: C.red },
  { from: 162, to: 222, pre: '«…у ', hi: '+2 кілограми', post: '»', color: C.red },
  { from: 222, to: 372, pre: '«Фінальний результат — ', hi: '−3 кг', post: '»', color: C.red },
  { from: 372, to: 486, pre: '«В мене зразу зіграла в голові мелодія…»', color: C.ink100 },
  { from: 486, to: 594, pre: '«Нічний швидкий ', hi: 'поїзд №102', post: '…»', color: C.shirt },
  { from: 594, to: 681, pre: '«…сполученням ', hi: 'Київ — Лозова', post: '!»', color: C.shirt },
  { from: 681, to: 735, pre: '«Без голосування…»', color: C.ink100 },
  { from: 735, to: 783, pre: '«…ти, мій ', hi: 'залізний друже', post: '…»', color: C.shirt },
  { from: 783, to: 834, pre: '«…сьогодні ', hi: 'покидаєш проєкт', post: '.»', color: C.red },
];

// АКТ 1 (834f = 27.80s): Full-bleed 4K-кіно з 11 ефіру (без бокових рамок, без логотипів ТБ, кінематографічні субтитри)
const SceneShowDrama: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  let cutIdx = 0;
  for (let i = 0; i < CUT_BOUNDS.length - 1; i++) {
    if (frame >= CUT_BOUNDS[i] && frame < CUT_BOUNDS[i + 1]) {
      cutIdx = i;
      break;
    }
  }
  const cStart = CUT_BOUNDS[cutIdx];
  const cEnd = CUT_BOUNDS[cutIdx + 1];
  const pushIn = interpolate(frame, [cStart, cEnd], [1.0, 1.045], { extrapolateRight: 'clamp' });

  // Короткий ударний червоно-білий спалах у момент повороту «+2 кг» (f 162) та вердикту «−3 кг» (f 222)
  const shock1 = frame >= 162 && frame < 170 ? interpolate(frame, [162, 164, 170], [0, 0.28, 0]) : 0;
  const shock2 = frame >= 222 && frame < 230 ? interpolate(frame, [222, 224, 230], [0, 0.24, 0]) : 0;
  const shockOp = Math.max(shock1, shock2);

  const tag =
    frame < 78
      ? { text: 'ЕФІР 11 · ЗВАЖУВАННЯ', color: C.green }
      : frame < 372
        ? { text: 'АНТИБОНУС +2 КГ', color: C.red }
        : frame < 681
          ? { text: 'ПОЇЗД №102 · КИЇВ — ЛОЗОВА', color: C.shirt }
          : { text: 'ВЕРДИКТ', color: C.red };

  const sub = SHOW_SUBS.find((s) => frame >= s.from && frame < s.to) || SHOW_SUBS[SHOW_SUBS.length - 1];
  const subPop = spring({ frame: Math.max(0, frame - sub.from), fps, config: { damping: 16, stiffness: 280 } });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <AbsoluteFill style={{ transform: `scale(${pushIn})`, transformOrigin: '50% 42%' }}>
        <Video
          src={staticFile('clips/ep11-show-drama.mp4')}
          trimBefore={0}
          playbackRate={1}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[vignette({ amount: 0.34, radius: 0.68, feather: 0.45 })]}
        />
      </AbsoluteFill>

      <SceneGradient />

      {shockOp > 0 ? <AbsoluteFill style={{ backgroundColor: C.red, opacity: shockOp, mixBlendMode: 'screen', pointerEvents: 'none' }} /> : null}

      {/* Мінімалістична кіно-позначка вгорі зліва (без громіздких кнопок/рамок) */}
      <div
        style={{
          position: 'absolute',
          top: 170,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: '50%',
            backgroundColor: tag.color,
            boxShadow: `0 0 14px ${tag.color}`,
          }}
        />
        <span
          style={{
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 22,
            letterSpacing: '0.18em',
            color: C.ink100,
            textShadow: CINEMA_SHADOW,
            textTransform: 'uppercase',
          }}
        >
          {tag.text}
        </span>
      </div>

      {/* Чисті кінематографічні субтитри (без глухого прямокутника, контрастний живий акцент) */}
      <div
        style={{
          position: 'absolute',
          bottom: 356,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          justifyContent: 'center',
          transform: `translateY(${interpolate(subPop, [0, 1], [12, 0])}px) scale(${interpolate(subPop, [0, 1], [0.95, 1])})`,
          opacity: interpolate(subPop, [0, 0.25], [0, 1], { extrapolateRight: 'clamp' }),
        }}
      >
        <div
          style={{
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 52,
            lineHeight: 1.14,
            color: C.ink100,
            textAlign: 'center',
            textShadow: CINEMA_SHADOW,
            letterSpacing: '-0.01em',
          }}
        >
          <span>{sub.pre}</span>
          {sub.hi ? (
            <span
              style={{
                color: sub.color || C.shirt,
                textShadow: `${CINEMA_SHADOW}, 0 0 28px ${sub.color || C.shirt}88`,
              }}
            >
              {sub.hi}
            </span>
          ) : null}
          {sub.post ? <span>{sub.post}</span> : null}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// АКТ 2 (105f = 3.50s): WASTED (0..45f) -> глітч + спалах (rівно на 29.30s = дроп Sparta!) -> WANTED ★ ★ ★ ★ ★ (45..105f)
const SceneWantedDrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const isWanted = frame >= 45;
  const zoom = interpolate(frame, [0, 105], [1.03, 1.13]);
  const wastedSlam = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 12, stiffness: 280 } });
  const wantedSlam = spring({ frame: Math.max(0, frame - 45), fps, config: { damping: 12, stiffness: 270 } });
  const flashOp = frame >= 42 && frame < 51 ? interpolate(frame, [42, 45, 51], [0, 0.96, 0], { extrapolateRight: 'clamp' }) : 0;
  const glitchAmt = frame >= 41 && frame < 48 ? 0.58 : 0;
  const flareInt = frame >= 45 && frame < 68 ? interpolate(frame, [45, 49, 68], [0, 0.95, 0], { extrapolateRight: 'clamp' }) : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: '#03060f' }}>
      <AbsoluteFill
        style={{
          transform: `scale(${zoom})`,
          filter: isWanted ? 'contrast(1.16) saturate(1.1) brightness(0.84)' : 'grayscale(0.94) contrast(1.32) brightness(0.66)',
        }}
      >
        <Img
          src={staticFile('clips/ep11-wanted-portrait.png')}
          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 34%' }}
          effects={[
            ...(glitchAmt > 0 ? [tvSignalOff({ amount: glitchAmt }), whiteNoise({ amount: 0.45, seed: frame + 3 })] : []),
            vignette({ amount: 0.58, radius: 0.55, feather: 0.45 }),
          ]}
        />
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          background: isWanted
            ? 'radial-gradient(circle at 50% 44%, rgba(16,38,94,0.20) 0%, rgba(4,7,17,0.88) 88%)'
            : 'radial-gradient(circle at 50% 45%, transparent 20%, rgba(4,7,17,0.84) 100%)',
          pointerEvents: 'none',
        }}
      />

      {isWanted ? <SnowOverlay /> : null}
      <AnamorphicFlare intensity={flareInt} top={960} />

      {!isWanted ? (
        <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
          <div
            style={{
              width: '100%',
              padding: '30px 40px',
              backgroundColor: 'rgba(10, 8, 12, 0.84)',
              borderTop: `4px solid ${C.red}`,
              borderBottom: `4px solid ${C.red}`,
              textAlign: 'center',
              transform: `scale(${interpolate(wastedSlam, [0, 1], [1.7, 1])})`,
            }}
          >
            <div
              style={{
                fontFamily: 'Fixel Display, sans-serif',
                fontWeight: 800,
                fontSize: 138,
                lineHeight: 0.92,
                letterSpacing: '0.04em',
                color: C.red,
                textShadow: '0 0 48px rgba(255,72,56,0.75), 0 8px 24px #000',
              }}
            >
              WASTED
            </div>
            <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 30, letterSpacing: '0.14em', color: C.ink100, marginTop: 12 }}>
              ЗНЯТО З ЕФІРУ · −5 КГ І ВИЛІТ
            </div>
          </div>
        </AbsoluteFill>
      ) : null}

      {isWanted ? (
        <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 64px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginTop: 180 }}>
            <div
              style={{
                padding: '10px 24px',
                borderRadius: 999,
                backgroundColor: 'rgba(255,72,56,0.94)',
                fontFamily: 'Fixel Text, sans-serif',
                fontWeight: 600,
                fontSize: 24,
                letterSpacing: '0.14em',
                color: '#FFFFFF',
                marginBottom: 18,
              }}
            >
              ВИЛІТ НЕ ЗУПИНИВ
            </div>
            <div
              style={{
                fontFamily: 'Fixel Display, sans-serif',
                fontWeight: 800,
                fontSize: 158,
                lineHeight: 0.9,
                letterSpacing: '0.03em',
                color: C.shirt,
                WebkitTextStroke: '4px #050914',
                textShadow: '0 0 64px rgba(255,210,63,0.78), 0 18px 40px rgba(0,0,0,0.95)',
                transform: `scale(${interpolate(wantedSlam, [0, 1], [1.58, 1])})`,
              }}
            >
              WANTED
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 16 }}>
              {[0, 1, 2, 3, 4].map((i) => {
                const st = spring({ frame: Math.max(0, frame - (48 + i * 3)), fps, config: { damping: 11, stiffness: 280 } });
                return (
                  <span
                    key={i}
                    style={{
                      fontSize: 64,
                      color: C.shirt,
                      textShadow: '0 0 28px rgba(255,210,63,0.9)',
                      transform: `scale(${st})`,
                      display: 'inline-block',
                    }}
                  >
                    ★
                  </span>
                );
              })}
            </div>
            <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 30, letterSpacing: '0.08em', color: C.ink100, marginTop: 22, textShadow: CINEMA_SHADOW }}>
              ПОЇЗД №102 НЕ ЗУПИНИВСЯ
            </div>
          </div>
        </AbsoluteFill>
      ) : null}

      {flashOp > 0 ? <AbsoluteFill style={{ backgroundColor: '#FFFFFF', opacity: flashOp, pointerEvents: 'none' }} /> : null}
    </AbsoluteFill>
  );
};

// АКТ 3 (240f = 8.00s на сітці 120 BPM: 90f + 60f + 90f): Зимова Гра 2.0 без громіздких рамок (без згадки брата)
const SceneWinterGameShowcase: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const z1 = frame < 8 ? interpolate(frame, [0, 8], [0.24, 0], { extrapolateRight: 'clamp' }) : 0;
  const z2 = frame >= 90 && frame < 98 ? interpolate(frame, [90, 98], [0.26, 0], { extrapolateRight: 'clamp' }) : 0;
  const z3 = frame >= 150 && frame < 158 ? interpolate(frame, [150, 158], [0.28, 0], { extrapolateRight: 'clamp' }) : 0;
  const flareInt = frame >= 150 && frame < 168 ? interpolate(frame, [150, 154, 168], [0, 0.9, 0], { extrapolateRight: 'clamp' }) : 0;

  const t1 = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 16, stiffness: 210 } });
  const t2 = spring({ frame: Math.max(0, frame - 92), fps, config: { damping: 15, stiffness: 210 } });
  const t3 = spring({ frame: Math.max(0, frame - 152), fps, config: { damping: 14, stiffness: 210 } });
  const hpRatio = frame < 112 ? 0.88 : interpolate(frame, [112, 146], [0.88, 0.18], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Sequence from={0} durationInFrames={90}>
        <Video
          src={staticFile('clips/ep11-shot1-run.mp4')}
          trimBefore={0}
          playbackRate={1}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[
            ...(z1 > 0 ? [zoomBlur({ amount: z1, center: [0.5, 0.45], samples: 12 })] : []),
            vignette({ amount: 0.36, radius: 0.65, feather: 0.45 }),
          ]}
        />
      </Sequence>
      <Sequence from={90} durationInFrames={60}>
        <Video
          src={staticFile('clips/ep11-shot2-gates.mp4')}
          trimBefore={42}
          playbackRate={1}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[
            ...(z2 > 0 ? [zoomBlur({ amount: z2, center: [0.5, 0.45], samples: 12 })] : []),
            vignette({ amount: 0.36, radius: 0.65, feather: 0.45 }),
          ]}
        />
      </Sequence>
      <Sequence from={150} durationInFrames={90}>
        <Video
          src={staticFile('clips/ep11-shot3-iron.mp4')}
          trimBefore={72}
          playbackRate={1}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[
            ...(z3 > 0 ? [zoomBlur({ amount: z3, center: [0.5, 0.5], samples: 12 })] : []),
            vignette({ amount: 0.36, radius: 0.65, feather: 0.45 }),
          ]}
        />
      </Sequence>

      <SceneGradient />
      <AnamorphicFlare intensity={flareInt} top={560} />

      {frame < 90 ? (
        <div
          style={{
            position: 'absolute',
            top: 176,
            left: SAFE.left,
            right: SAFE.right,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            opacity: interpolate(t1, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
            transform: `translateY(${interpolate(t1, [0, 1], [24, 0])}px)`,
          }}
        >
          <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 22, letterSpacing: '0.18em', color: C.shirt, textShadow: CINEMA_SHADOW }}>
            01 / РІЗДВЯНИЙ ЕКСПРЕС
          </span>
          <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 70, lineHeight: 0.96, color: C.ink100, textShadow: CINEMA_SHADOW }}>
            ПОЇЗД №102 <span style={{ color: C.shirt }}>ВЖЕ В ГРІ!</span>
          </div>
          <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 27, color: C.ink300, textShadow: CINEMA_SHADOW }}>
            Різдвяне оновлення 2.0 · Подарунки −5 кг · Святковий буфет
          </div>
        </div>
      ) : null}

      {frame >= 90 && frame < 150 ? (
        <div
          style={{
            position: 'absolute',
            top: 176,
            left: SAFE.left,
            right: SAFE.right,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            opacity: interpolate(t2, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
            transform: `translateY(${interpolate(t2, [0, 1], [22, 0])}px)`,
          }}
        >
          <BossHpBar label="БОС ЕФІРУ 11" title="СУДДЯ АНТИБОНУСУ" ratio={hpRatio} accent={C.green} />
          <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 64, lineHeight: 0.98, color: C.ink100, textShadow: CINEMA_SHADOW }}>
            ЗЛАМАЙ <span style={{ color: C.green }}>АНТИБОНУС</span> САМ
          </div>
        </div>
      ) : null}

      {frame >= 150 ? (
        <>
          <div
            style={{
              position: 'absolute',
              top: 176,
              left: SAFE.left,
              right: SAFE.right,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              opacity: interpolate(t3, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              transform: `scale(${interpolate(t3, [0, 1], [1.14, 1])})`,
              transformOrigin: 'left center',
            }}
          >
            <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 22, letterSpacing: '0.18em', color: C.shirt, textShadow: CINEMA_SHADOW }}>
              ЗОЛОТИЙ РЕЖИМ · 3D ШОКХВИЛЯ
            </span>
            <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 78, lineHeight: 0.94, color: C.shirt, textShadow: `0 0 44px rgba(255,210,63,0.6), ${CINEMA_SHADOW}` }}>
              ЗАЛІЗНА ВОЛЯ 2.0
            </div>
          </div>
          <div
            style={{
              position: 'absolute',
              bottom: 356,
              left: SAFE.left,
              right: SAFE.right,
              textAlign: 'center',
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 36,
              color: C.ink100,
              textShadow: CINEMA_SHADOW,
            }}
          >
            Додай свої кг у народні <span style={{ color: C.shirt }}>−5 000 кг ❄</span>
          </div>
        </>
      ) : null}

      {frame >= 150 && frame < 164 ? (
        <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: 0.7 }}>
          <Solid width={1080} height={1920} color="transparent" effects={[lightLeak({ seed: 7, hueShift: 18, progress: (frame - 150) / 14 })]} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// АКТ 4 (126f, перекриття переходом 6f -> чистих 120f = 4.00s): Темний перегін + сайт + Різдвяна Story Card
const SceneForecastStory: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 16, stiffness: 190 } });
  const dashDraw = interpolate(frame, [10, 62], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const qPop = spring({ frame: Math.max(0, frame - 50), fps, config: { damping: 12, stiffness: 210 } });
  const shineP = interpolate(frame, [24, 86], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 34%, #1A2F72 0%, ${C.night900} 46%, ${C.night950} 86%)` }}>
      <div
        style={{
          position: 'absolute',
          top: 174,
          left: SAFE.left,
          right: SAFE.right,
          opacity: interpolate(headerIn, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
          transform: `translateY(${interpolate(headerIn, [0, 1], [28, 0])}px)`,
        }}
      >
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 23, letterSpacing: '0.16em', color: C.sodium, textTransform: 'uppercase' }}>
          3 ТИЖНІ ТИШІ · ФІНАЛ 3 СІЧНЯ
        </div>
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 72, lineHeight: 0.96, color: C.ink100, marginTop: 8 }}>
          ТЕМНИЙ <span style={{ color: C.shirt }}>ПЕРЕГІН</span>
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          top: 392,
          left: SAFE.left,
          right: SAFE.right,
          padding: '18px 22px 12px',
          borderRadius: 24,
          backgroundColor: 'rgba(5, 9, 20, 0.85)',
          border: '1.5px solid rgba(255, 210, 63, 0.38)',
        }}
      >
        <svg viewBox="0 0 820 195" style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
          <rect x="520" y="10" width="260" height="145" rx="14" fill="rgba(255,210,63,0.08)" />
          <line x1="32" y1="155" x2="788" y2="155" stroke={C.night700} strokeWidth="2" />
          <polyline points="42,32 205,70 365,96 520,114" fill="none" stroke={C.shirt} strokeWidth="6" strokeLinecap="round" />
          <line x1="520" y1="114" x2="755" y2="142" stroke={C.shirt} strokeWidth="5" strokeDasharray="14 11" strokeDashoffset={dashDraw * 250} />
          <circle cx="520" cy="114" r="9" fill={C.shirt} />
          <text x="520" y="88" textAnchor="middle" fill={C.ink100} fontFamily="Fixel Display, sans-serif" fontWeight="800" fontSize="24">145 кг</text>
          <g transform={`translate(755, 142) scale(${qPop})`}>
            <circle cx="0" cy="0" r="13" fill={C.night900} stroke={C.shirt} strokeWidth="5" strokeDasharray="6 4" />
            <text x="-8" y="-20" textAnchor="end" fill={C.shirt} fontFamily="Fixel Display, sans-serif" fontWeight="800" fontSize="34">? кг</text>
          </g>
          <text x="42" y="184" textAnchor="middle" fill={C.ink500} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">190</text>
          <text x="520" y="184" textAnchor="middle" fill={C.ink300} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">11 ЕФІР</text>
          <text x="755" y="184" textAnchor="middle" fill={C.shirt} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">3.01</text>
        </svg>
      </div>

      <div
        style={{
          position: 'absolute',
          top: 684,
          left: 82,
          width: 430,
          height: 780,
          borderRadius: 46,
          padding: 10,
          background: 'linear-gradient(145deg, #324990, #0d1532)',
          border: `3px solid ${C.shirt}`,
          boxShadow: '0 36px 88px rgba(0,0,0,0.9)',
          transform: 'rotate(-2.5deg)',
        }}
      >
        <div style={{ width: '100%', height: '100%', borderRadius: 36, overflow: 'hidden', backgroundColor: C.night950 }}>
          <Video src={staticFile('clips/ep11-site-live.mp4')} trimBefore={95} playbackRate={1} muted objectFit="cover" style={{ width: '100%', height: '100%' }} />
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          top: 725,
          right: 76,
          width: 400,
          height: 712,
          borderRadius: 32,
          overflow: 'hidden',
          border: `3px solid ${C.shirt}`,
          boxShadow: '0 36px 88px rgba(0,0,0,0.92), 0 0 60px rgba(255,210,63,0.25)',
          transform: 'rotate(5deg)',
        }}
      >
        <Img src={staticFile('clips/ep11-story-card.png')} style={{ width: '100%', height: '100%' }} effects={[shine({ progress: shineP, angle: -25 })]} />
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: 356,
          left: SAFE.left,
          right: SAFE.right,
          textAlign: 'center',
          fontFamily: 'Fixel Display, sans-serif',
          fontWeight: 800,
          fontSize: 34,
          color: C.ink100,
          textShadow: CINEMA_SHADOW,
        }}
      >
        Вгадай мою вагу на фіналі → <span style={{ color: C.shirt }}>сюрприз від мене</span>
      </div>
    </AbsoluteFill>
  );
};

// АКТ 5 (141f, перекриття 6f -> чистих 135f = 4.50s): KYRYLO.SITE + Голосування-байт
const SceneFinalVerdict: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const lockup = spring({ frame, fps, config: { damping: 14, stiffness: 190 } });
  const pulse = 1 + Math.sin(frame * 0.22) * 0.025;
  const pollSpring = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 15, stiffness: 190 } });
  const barNo = interpolate(frame, [26, 58], [0, 0.84], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const barYes = interpolate(frame, [26, 58], [0, 0.16], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <AbsoluteFill style={{ opacity: 0.36, filter: 'contrast(1.18) brightness(0.72)' }}>
        <Img src={staticFile('clips/ep11-wanted-portrait.png')} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 34%' }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 38%, rgba(32,58,134,0.68) 0%, ${C.night900}e8 48%, ${C.night950} 88%)` }} />

      <svg viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, opacity: 0.34 }}>
        <line x1="540" y1="680" x2="-80" y2="1920" stroke={C.shirt} strokeWidth="5" />
        <line x1="540" y1="680" x2="1160" y2="1920" stroke={C.shirt} strokeWidth="5" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const t = (i / 7 + frame * 0.015) % 1;
          const y = 700 + t * t * 1200;
          const hw = 24 + t * t * 580;
          return <line key={i} x1={540 - hw} y1={y} x2={540 + hw} y2={y} stroke={C.shirt} strokeWidth={2 + t * 5} opacity={t} />;
        })}
      </svg>

      <AnamorphicFlare intensity={interpolate(frame, [0, 16], [0.95, 0.28], { extrapolateRight: 'clamp' })} top={680} />

      <div
        style={{
          position: 'absolute',
          top: 220,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 18,
          transform: `scale(${interpolate(lockup, [0, 1], [0.85, 1])})`,
          opacity: interpolate(lockup, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
        }}
      >
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 24, letterSpacing: '0.18em', color: C.ink300, textTransform: 'uppercase' }}>
          ПОЇЗД №102 · ФІНАЛ 3 СІЧНЯ
        </div>
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 96, lineHeight: 0.95, color: C.shirt, textShadow: '0 0 64px rgba(255,210,63,0.45)' }}>
          KYRYLO.SITE
        </div>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 29, color: C.ink100 }}>
          Зимова Гра 2.0 · Прогноз ваги · Підтримати
        </div>
        <div
          style={{
            marginTop: 10,
            padding: '22px 44px',
            borderRadius: 22,
            backgroundColor: C.shirt,
            color: C.night950,
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 36,
            boxShadow: '0 22px 54px rgba(255,210,63,0.38)',
            transform: `scale(${pulse})`,
          }}
        >
          ПОСИЛАННЯ В ШАПЦІ 👆
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: 344,
          left: SAFE.left,
          right: SAFE.right,
          padding: '28px 26px',
          borderRadius: 28,
          backgroundColor: 'rgba(6, 11, 26, 0.94)',
          border: `2px solid ${C.red}`,
          boxShadow: '0 28px 70px rgba(0,0,0,0.88)',
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
          transform: `translateY(${interpolate(pollSpring, [0, 1], [60, 0])}px)`,
          opacity: interpolate(pollSpring, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
        }}
      >
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 36, lineHeight: 1.15, color: C.ink100, textAlign: 'center' }}>
          −5 КГ І ВИЛІТ ЧЕРЕЗ АНТИБОНУС.
          <br />
          <span style={{ color: C.shirt }}>СПРАВЕДЛИВО ЧИ НІ? 👇</span>
        </div>

        <div style={{ position: 'relative', height: 64, borderRadius: 14, backgroundColor: '#121A36', overflow: 'hidden', border: '1px solid rgba(53,224,139,0.4)' }}>
          <div style={{ position: 'absolute', inset: 0, width: `${barNo * 100}%`, background: 'linear-gradient(90deg, rgba(53,224,139,0.35), rgba(255,210,63,0.3))' }} />
          <div style={{ position: 'relative', height: '100%', padding: '0 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 25, color: C.ink100 }}>
            <span>НІ, МАВ ЙТИ ДАЛІ 🔥</span>
            <span style={{ color: C.green, fontFamily: 'Fixel Display, sans-serif', fontWeight: 800 }}>{Math.round(barNo * 100)}%</span>
          </div>
        </div>

        <div style={{ position: 'relative', height: 64, borderRadius: 14, backgroundColor: '#121A36', overflow: 'hidden', border: '1px solid rgba(255,72,56,0.35)' }}>
          <div style={{ position: 'absolute', inset: 0, width: `${barYes * 100}%`, background: 'rgba(255,72,56,0.3)' }} />
          <div style={{ position: 'relative', height: '100%', padding: '0 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 25, color: C.ink300 }}>
            <span>ПРАВИЛА Є ПРАВИЛА</span>
            <span style={{ color: C.red, fontFamily: 'Fixel Display, sans-serif', fontWeight: 800 }}>{Math.round(barYes * 100)}%</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// Окрема чорна вірусна 1080×1920 обкладинка WANTED для Reels/Shorts (неон + металік + 1:1 grid safe)
export const WantedCover: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: '#020306' }}>
      <style>{FONT_CSS}</style>

      <AbsoluteFill>
        <Img
          src={staticFile('clips/ep11-wanted-cover-bg.png')}
          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 44%' }}
        />
      </AbsoluteFill>

      {/* Кольорова неонова атмосфера по краях (червоно-золотий вогонь зліва, холодний неон справа) */}
      <AbsoluteFill
        style={{
          pointerEvents: 'none',
          mixBlendMode: 'screen',
          background:
            'radial-gradient(circle at 12% 52%, rgba(255,58,36,0.28) 0%, transparent 46%), radial-gradient(circle at 88% 42%, rgba(0,212,255,0.24) 0%, transparent 44%), radial-gradient(circle at 50% 74%, rgba(255,180,35,0.20) 0%, transparent 42%)',
        }}
      />

      {/* М'яке розчинення верху і низу в глибокий чорний для максимального контрасту типографіки */}
      <AbsoluteFill
        style={{
          pointerEvents: 'none',
          background:
            'linear-gradient(180deg, #020306 0%, rgba(2,3,6,0.72) 15%, rgba(2,3,6,0) 27%, rgba(2,3,6,0) 60%, rgba(2,3,6,0.88) 76%, #020306 90%)',
        }}
      />

      {/* Тонкі кіно-рамки досьє по кутах */}
      <div style={{ position: 'absolute', inset: 46, pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', top: 0, left: 0, width: 54, height: 54, borderTop: '3px solid rgba(255,210,63,0.65)', borderLeft: '3px solid rgba(255,210,63,0.65)' }} />
        <div style={{ position: 'absolute', top: 0, right: 0, width: 54, height: 54, borderTop: '3px solid rgba(0,229,255,0.60)', borderRight: '3px solid rgba(0,229,255,0.60)' }} />
        <div style={{ position: 'absolute', bottom: 0, left: 0, width: 54, height: 54, borderBottom: '3px solid rgba(255,72,56,0.65)', borderLeft: '3px solid rgba(255,72,56,0.65)' }} />
        <div style={{ position: 'absolute', bottom: 0, right: 0, width: 54, height: 54, borderBottom: '3px solid rgba(255,210,63,0.65)', borderRight: '3px solid rgba(255,210,63,0.65)' }} />
      </div>

      {/* Верхній клікабельний гачок (у зоні 3:4 стрічки, повністю над волоссям) */}
      <div
        style={{
          position: 'absolute',
          top: 205,
          left: '50%',
          transform: 'translateX(-50%) rotate(-1.6deg)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div
          style={{
            padding: '14px 36px',
            borderRadius: 18,
            backgroundColor: 'rgba(6, 7, 12, 0.94)',
            border: '2.5px solid #FF3B30',
            boxShadow: '0 0 42px rgba(255,59,48,0.48), 0 18px 40px rgba(0,0,0,0.95)',
            whiteSpace: 'nowrap',
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 48,
            letterSpacing: '0.02em',
            color: '#FFFFFF',
          }}
        >
          <span style={{ color: '#35E08B', textShadow: '0 0 22px rgba(53,224,139,0.7)' }}>−5 КГ</span>
          <span> → </span>
          <span style={{ color: '#FF3B30', textShadow: '0 0 26px rgba(255,59,48,0.85)' }}>ВИЛІТ?!</span>
        </div>
        <div
          style={{
            padding: '6px 20px',
            borderRadius: 999,
            backgroundColor: 'rgba(12, 14, 22, 0.92)',
            border: '1px solid rgba(255,210,63,0.55)',
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 22,
            letterSpacing: '0.16em',
            color: C.shirt,
            textTransform: 'uppercase',
          }}
        >
          АНТИБОНУС +2 КГ · 11 ЕФІР
        </div>
      </div>

      {/* Геройський металік-блок WANTED ★ ★ ★ ★ ★ (строго у квадраті 1:1 профілю та нижче підборіддя) */}
      <div style={{ position: 'absolute', top: 1095, left: 44, right: 44, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <div style={{ position: 'relative', display: 'inline-block' }}>
          <div
            aria-hidden="true"
            style={{
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 170,
              lineHeight: 0.9,
              letterSpacing: '0.03em',
              color: 'transparent',
              WebkitTextStroke: '14px #040508',
              textShadow: '0 0 65px rgba(255,168,36,0.68), 0 0 110px rgba(255,59,48,0.42), 0 20px 44px #000',
            }}
          >
            WANTED
          </div>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 170,
              lineHeight: 0.9,
              letterSpacing: '0.03em',
              backgroundImage: 'linear-gradient(180deg, #FFFDF0 0%, #FFE169 36%, #FFB703 68%, #FF6B1A 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              color: C.shirt,
            }}
          >
            WANTED
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 22, marginTop: 12, width: '86%', justifyContent: 'center' }}>
          <div style={{ flex: 1, height: 2, background: 'linear-gradient(90deg, transparent, #FF3B30, #FFD23F)' }} />
          <div style={{ display: 'flex', gap: 14 }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                style={{
                  fontSize: 58,
                  color: '#FFD23F',
                  textShadow: '0 0 28px rgba(255,190,40,0.95), 0 0 10px rgba(255,90,20,0.8)',
                }}
              >
                ★
              </span>
            ))}
          </div>
          <div style={{ flex: 1, height: 2, background: 'linear-gradient(270deg, transparent, #00E5FF, #FFD23F)' }} />
        </div>

        <div
          style={{
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 38,
            color: '#FFFFFF',
            marginTop: 14,
            letterSpacing: '0.03em',
            textShadow: '0 4px 20px #000',
          }}
        >
          ЗАЛІЗНИЙ ХЛОПЕЦЬ · ПОЇЗД №102
        </div>

        <div
          style={{
            marginTop: 12,
            padding: '9px 26px',
            borderRadius: 999,
            backgroundColor: 'rgba(10, 12, 18, 0.92)',
            border: '1.5px solid rgba(255,210,63,0.72)',
            boxShadow: '0 0 30px rgba(255,210,63,0.22)',
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 24,
            letterSpacing: '0.16em',
            color: C.shirt,
          }}
        >
          KYRYLO.SITE · ФІНАЛ 3 СІЧНЯ
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const PromoEp11: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <style>{FONT_CSS}</style>

      <TransitionSeries>
        {/* 1. Нативне 4K шоу 11 ефіру (834f = 27.80s) */}
        <TransitionSeries.Sequence durationInFrames={834}>
          <SceneShowDrama />
        </TransitionSeries.Sequence>

        {/* 2. WASTED (0..45f) -> WANTED ★ ★ ★ ★ ★ дроп на 29.30s Sparta (105f = 3.50s) */}
        <TransitionSeries.Sequence durationInFrames={105}>
          <SceneWantedDrop />
        </TransitionSeries.Sequence>

        {/* 3. Зимова Гра 2.0 точно по сітці 120 BPM (240f = 8.00s) */}
        <TransitionSeries.Sequence durationInFrames={240}>
          <SceneWinterGameShowcase />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-bottom' })}
          timing={springTiming({ durationInFrames: 6, config: { damping: 18, stiffness: 240 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 4. Темний перегін + Сайт + Зимова Story Card (126f - 6f = 120f = 4.00s) */}
        <TransitionSeries.Sequence durationInFrames={126}>
          <SceneForecastStory />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 6 })} />

        {/* 5. KYRYLO.SITE + Голосування-байт (141f - 6f = 135f = 4.50s -> Total = 1434f = 47.80s) */}
        <TransitionSeries.Sequence durationInFrames={141}>
          <SceneFinalVerdict />
          <SnowOverlay />
        </TransitionSeries.Sequence>
      </TransitionSeries>

      <FilmGrain />
    </AbsoluteFill>
  );
};
