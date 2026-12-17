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
import { colorCorrection } from '@remotion/effects/color-correction';
import { lightLeak } from '@remotion/effects/light-leak';
import { shine } from '@remotion/effects/shine';
import { tvSignalOff } from '@remotion/effects/tv-signal-off';
import { vignette } from '@remotion/effects/vignette';
import { whiteNoise } from '@remotion/effects/white-noise';
import { zoomBlur } from '@remotion/effects/zoom-blur';

const C = {
  night950: '#040711',
  night900: '#0A1228',
  night800: '#111C3D',
  night700: '#1B2A57',
  ink100: '#F2F5FF',
  ink300: '#B5BFE0',
  ink500: '#7D8AB4',
  shirt: '#FFD23F',
  sodium: '#FF9F43',
  green: '#35E08B',
  red: '#FF4838',
  cyan: '#00F5D4',
};

const FONT_CSS = `
@font-face { font-family: 'Fixel Display'; src: url('${staticFile('fonts/FixelDisplay-ExtraBold.woff2')}') format('woff2'); font-weight: 800; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-Regular.woff2')}') format('woff2'); font-weight: 400; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-SemiBold.woff2')}') format('woff2'); font-weight: 600; }
`;

const SAFE = { left: 64, right: 112 };

const SNOW_FLAKES = Array.from({ length: 36 }, (_, i) => {
  const s = (i * 197 + 41) % 997;
  return {
    x0: (s * 73) % 1080,
    y0: (s * 139) % 1920,
    r: 3 + (i % 5) * 1.6,
    sp: 3.6 + (i % 4) * 1.2,
    sway: 14 + (i % 3) * 8,
    op: 0.28 + (i % 4) * 0.1,
  };
});

const SnowOverlay: React.FC<{ staticPos?: boolean }> = ({ staticPos = false }) => {
  const frame = staticPos ? 12 : useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', opacity: 0.52 }}>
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
        opacity: 0.035,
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
        'linear-gradient(180deg, rgba(4,7,17,0.84) 0%, rgba(4,7,17,0.0) 27%, rgba(4,7,17,0.0) 66%, rgba(4,7,17,0.88) 100%)',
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

const ChapterPill: React.FC<{ label: string; color?: string }> = ({ label, color = C.shirt }) => (
  <div
    style={{
      alignSelf: 'flex-start',
      padding: '8px 18px',
      borderRadius: 999,
      backgroundColor: 'rgba(10, 18, 40, 0.88)',
      border: `1.5px solid ${color}`,
      fontFamily: 'Fixel Text, sans-serif',
      fontWeight: 600,
      fontSize: 21,
      letterSpacing: '0.12em',
      color,
      textTransform: 'uppercase',
    }}
  >
    {label}
  </div>
);

const BossHpBar: React.FC<{ label: string; title: string; ratio: number; accent?: string }> = ({
  label,
  title,
  ratio,
  accent = C.green,
}) => (
  <div
    style={{
      padding: '12px 18px',
      borderRadius: 18,
      backgroundColor: 'rgba(10, 16, 34, 0.90)',
      border: `2px solid ${accent}`,
      boxShadow: '0 12px 34px rgba(0,0,0,0.72)',
    }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
      <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 19, letterSpacing: '0.12em', color: accent }}>
        {label}
      </span>
      <span style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 22, color: C.shirt }}>
        {title}
      </span>
    </div>
    <div style={{ height: 10, borderRadius: 999, backgroundColor: '#141c38', overflow: 'hidden' }}>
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

const BottomBadge: React.FC<{ text: string; color?: string }> = ({ text, color = C.shirt }) => (
  <div style={{ position: 'absolute', bottom: 344, left: SAFE.left, right: SAFE.right, display: 'flex', justifyContent: 'center' }}>
    <div
      style={{
        padding: '14px 26px',
        borderRadius: 18,
        backgroundColor: 'rgba(6, 11, 26, 0.90)',
        border: `2px solid ${color}`,
        fontFamily: 'Fixel Display, sans-serif',
        fontWeight: 800,
        fontSize: 28,
        color: C.ink100,
        textAlign: 'center',
        boxShadow: '0 14px 36px rgba(0,0,0,0.82)',
      }}
    >
      {text}
    </div>
  </div>
);

const SHOW_SUBS: Array<{ from: number; to: number; text: string; color?: string }> = [
  { from: 0, to: 65, text: '145 кг…', color: C.ink100 },
  { from: 65, to: 135, text: '«Мінус п’ять кілограм!»', color: C.green },
  { from: 135, to: 220, text: '«Але у тебе є антибонус…', color: C.ink100 },
  { from: 220, to: 285, text: 'у +2 кілограми»', color: C.red },
  { from: 285, to: 411, text: '«Твій фінальний результат — −3 кг»', color: C.red },
  { from: 411, to: 510, text: '«В мене зразу заграла в голові мелодія…»', color: C.ink100 },
  { from: 510, to: 625, text: '«Нічний швидкий поїзд №102…', color: C.shirt },
  { from: 625, to: 711, text: 'сполученням Київ — Лозова!»', color: C.shirt },
  { from: 711, to: 790, text: '«Без голосування… ти, мій залізний друже…»', color: C.ink100 },
  { from: 790, to: 865, text: '«…сьогодні покидаєш проєкт.»', color: C.red },
];

// АКТ 1 (864f = 28.80s): Реальне шоу 11 ефіру (живі емоції + кіно-рамка без водяних знаків + субтитри)
const SceneShowDrama: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const zoom = interpolate(frame, [0, 864], [1.0, 1.04]);
  const badge =
    frame < 135
      ? { text: 'ЕФІР 11 · ЗВАЖУВАННЯ · −5 КГ', color: C.green }
      : frame < 411
        ? { text: 'ШОК · АНТИБОНУС +2 КГ', color: C.red }
        : frame < 711
          ? { text: 'ПОЇЗД №102 · КИЇВ → ЛОЗОВА', color: C.shirt }
          : { text: 'ВЕРДИКТ · ВИЛІТ З ПРОЄКТУ', color: C.red };

  const sub = SHOW_SUBS.find((s) => frame >= s.from && frame < s.to) || SHOW_SUBS[SHOW_SUBS.length - 1];
  const subPop = spring({ frame: Math.max(0, frame - sub.from), fps, config: { damping: 16, stiffness: 260 } });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      {/* Розмитий кіно-бекграунд із цього ж кадру */}
      <AbsoluteFill style={{ filter: 'blur(26px) brightness(0.42) saturate(1.2)', transform: 'scale(1.12)' }}>
        <Video
          src={staticFile('clips/ep11-show-drama.mp4')}
          trimBefore={0}
          playbackRate={1}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
        />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'radial-gradient(circle at 50% 45%, transparent 30%, rgba(4,7,17,0.72) 100%)' }} />

      {/* Верхня ефірна плашка */}
      <div style={{ position: 'absolute', top: 170, left: SAFE.left, right: SAFE.right, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 20px',
            borderRadius: 999,
            backgroundColor: 'rgba(6, 11, 26, 0.88)',
            border: `1.5px solid ${badge.color}`,
            boxShadow: '0 8px 24px rgba(0,0,0,0.65)',
          }}
        >
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              backgroundColor: frame % 16 < 10 ? badge.color : 'rgba(255,255,255,0.2)',
              boxShadow: `0 0 12px ${badge.color}`,
            }}
          />
          <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 22, letterSpacing: '0.12em', color: C.ink100 }}>
            {badge.text}
          </span>
        </div>
      </div>

      {/* Чіткий центральний кадр 940×1120 без полів і логотипів */}
      <div
        style={{
          position: 'absolute',
          top: 280,
          left: '50%',
          width: 940,
          height: 1120,
          transform: 'translateX(-50%)',
          borderRadius: 28,
          overflow: 'hidden',
          border: '2px solid rgba(255,210,63,0.38)',
          boxShadow: '0 34px 90px rgba(0,0,0,0.88)',
        }}
      >
        <div style={{ width: '100%', height: '100%', transform: `scale(${zoom})` }}>
          <Video
            src={staticFile('clips/ep11-show-drama.mp4')}
            trimBefore={0}
            playbackRate={1}
            muted
            objectFit="cover"
            style={{ width: '100%', height: '100%' }}
          />
        </div>
      </div>

      {/* Вірусні субтитри прямо під кадром (у безпечній зоні над описом Reels) */}
      <div
        style={{
          position: 'absolute',
          top: 1435,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            padding: '16px 26px',
            borderRadius: 20,
            backgroundColor: 'rgba(4, 7, 17, 0.90)',
            border: `2px solid ${sub.color || C.ink100}`,
            boxShadow: '0 18px 46px rgba(0,0,0,0.85)',
            transform: `scale(${interpolate(subPop, [0, 1], [0.92, 1])})`,
            textAlign: 'center',
          }}
        >
          <span
            style={{
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 42,
              lineHeight: 1.12,
              color: sub.color || C.ink100,
              textShadow: '0 4px 14px rgba(0,0,0,0.95)',
            }}
          >
            {sub.text}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// АКТ 2 (114f = 3.80s): Стоп-кадр WASTED (0..42f) -> RGB глітч -> WANTED ★★★★★ (48..114f)
const SceneWantedDrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const isWanted = frame >= 44;
  const zoom = interpolate(frame, [0, 114], [1.04, 1.14]);
  const wastedSlam = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 12, stiffness: 280 } });
  const wantedSlam = spring({ frame: Math.max(0, frame - 45), fps, config: { damping: 12, stiffness: 270 } });
  const flashOp = frame >= 41 && frame < 50 ? interpolate(frame, [41, 44, 50], [0, 0.95, 0], { extrapolateRight: 'clamp' }) : 0;
  const glitchAmt = frame >= 40 && frame < 48 ? 0.55 : 0;
  const flareInt = frame >= 44 && frame < 68 ? interpolate(frame, [44, 49, 68], [0, 0.95, 0], { extrapolateRight: 'clamp' }) : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: '#03060f' }}>
      <AbsoluteFill
        style={{
          transform: `scale(${zoom})`,
          filter: isWanted ? 'contrast(1.18) saturate(1.12) brightness(0.84)' : 'grayscale(0.92) contrast(1.3) brightness(0.68)',
        }}
      >
        <Img
          src={staticFile('clips/ep11-wanted-portrait.png')}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          effects={[
            ...(glitchAmt > 0 ? [tvSignalOff({ amount: glitchAmt }), whiteNoise({ amount: 0.45, seed: frame + 3 })] : []),
            vignette({ amount: 0.58, radius: 0.55, feather: 0.45 }),
          ]}
        />
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          background: isWanted
            ? 'radial-gradient(circle at 50% 44%, rgba(16,38,94,0.22) 0%, rgba(4,7,17,0.88) 88%)'
            : 'radial-gradient(circle at 50% 45%, transparent 20%, rgba(4,7,17,0.82) 100%)',
          pointerEvents: 'none',
        }}
      />

      {isWanted ? <SnowOverlay /> : null}
      <AnamorphicFlare intensity={flareInt} top={960} />

      {/* Фаза A: WASTED */}
      {!isWanted ? (
        <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
          <div
            style={{
              width: '100%',
              padding: '32px 40px',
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

      {/* Фаза B: WANTED ★★★★★ */}
      {isWanted ? (
        <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 64px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginTop: 180 }}>
            <div
              style={{
                padding: '10px 24px',
                borderRadius: 999,
                backgroundColor: 'rgba(255,72,56,0.92)',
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
                textShadow: '0 0 64px rgba(255,210,63,0.75), 0 18px 40px rgba(0,0,0,0.95)',
                transform: `scale(${interpolate(wantedSlam, [0, 1], [1.6, 1])})`,
              }}
            >
              WANTED
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 18 }}>
              {[0, 1, 2, 3, 4].map((i) => {
                const st = spring({ frame: Math.max(0, frame - (50 + i * 4)), fps, config: { damping: 11, stiffness: 280 } });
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
            <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 30, letterSpacing: '0.08em', color: C.ink100, marginTop: 22, textShadow: '0 4px 20px #000' }}>
              ЗАЛІЗНИЙ ХЛОПЕЦЬ · ПОЇЗД №102 НЕ ЗУПИНИТЬСЯ
            </div>
          </div>
        </AbsoluteFill>
      ) : null}

      {flashOp > 0 ? <AbsoluteFill style={{ backgroundColor: '#FFFFFF', opacity: flashOp, pointerEvents: 'none' }} /> : null}
    </AbsoluteFill>
  );
};

// АКТ 3 (294f = 9.80s): Зимова Гра 2.0 (без згадки брата — Поїзд №102 вже в грі!)
const SceneWinterGameShowcase: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const z1 = frame < 8 ? interpolate(frame, [0, 8], [0.24, 0], { extrapolateRight: 'clamp' }) : 0;
  const z2 = frame >= 98 && frame < 106 ? interpolate(frame, [98, 106], [0.24, 0], { extrapolateRight: 'clamp' }) : 0;
  const z3 = frame >= 196 && frame < 204 ? interpolate(frame, [196, 204], [0.28, 0], { extrapolateRight: 'clamp' }) : 0;
  const flareInt = frame >= 196 && frame < 214 ? interpolate(frame, [196, 200, 214], [0, 0.9, 0], { extrapolateRight: 'clamp' }) : 0;

  const t1 = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 16, stiffness: 210 } });
  const t2 = spring({ frame: Math.max(0, frame - 100), fps, config: { damping: 15, stiffness: 210 } });
  const t3 = spring({ frame: Math.max(0, frame - 198), fps, config: { damping: 14, stiffness: 210 } });
  const hpRatio = frame < 130 ? 0.88 : interpolate(frame, [130, 175], [0.88, 0.2], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Sequence from={0} durationInFrames={98}>
        <Video
          src={staticFile('clips/ep11-shot1-run.mp4')}
          trimBefore={0}
          playbackRate={1}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[
            ...(z1 > 0 ? [zoomBlur({ amount: z1, center: [0.5, 0.45], samples: 12 })] : []),
            vignette({ amount: 0.38, radius: 0.64, feather: 0.45 }),
          ]}
        />
      </Sequence>
      <Sequence from={98} durationInFrames={98}>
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
      <Sequence from={196} durationInFrames={98}>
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

      {frame < 98 ? (
        <div
          style={{
            position: 'absolute',
            top: 180,
            left: SAFE.left,
            right: SAFE.right,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            opacity: interpolate(t1, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
            transform: `translateY(${interpolate(t1, [0, 1], [26, 0])}px)`,
          }}
        >
          <ChapterPill label="01 / РІЗДВЯНИЙ ЕКСПРЕС" />
          <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 70, lineHeight: 0.96, color: C.ink100, textShadow: '0 12px 34px #000' }}>
            ПОЇЗД №102
            <br />
            <span style={{ color: C.shirt }}>ВЖЕ В ГРІ!</span>
          </div>
          <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 27, color: C.ink300, textShadow: '0 4px 16px #000' }}>
            Різдвяне оновлення 2.0 · Подарунки −5 кг · Святковий буфет
          </div>
        </div>
      ) : null}

      {frame >= 98 && frame < 196 ? (
        <>
          <div
            style={{
              position: 'absolute',
              top: 180,
              left: SAFE.left,
              right: SAFE.right,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              opacity: interpolate(t2, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              transform: `translateY(${interpolate(t2, [0, 1], [24, 0])}px)`,
            }}
          >
            <BossHpBar label="БОС ЕФІРУ 11 · ВОРОТА" title="СУДДЯ АНТИБОНУСУ" ratio={hpRatio} accent={C.green} />
            <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 64, lineHeight: 0.98, color: C.ink100, textShadow: '0 12px 34px #000' }}>
              ЗЛАМАЙ <span style={{ color: C.green }}>АНТИБОНУС</span> САМ
            </div>
          </div>
          <BottomBadge text="Обирай зелений прохід — бий боса ⚡" color={C.green} />
        </>
      ) : null}

      {frame >= 196 ? (
        <>
          <div
            style={{
              position: 'absolute',
              top: 184,
              left: SAFE.left,
              right: SAFE.right,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              opacity: interpolate(t3, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              transform: `scale(${interpolate(t3, [0, 1], [1.18, 1])})`,
              transformOrigin: 'left center',
            }}
          >
            <ChapterPill label="ЗОЛОТИЙ РЕЖИМ" color={C.shirt} />
            <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 80, lineHeight: 0.94, color: C.shirt, textShadow: '0 0 46px rgba(255,210,63,0.6), 0 12px 36px #000' }}>
              ЗАЛІЗНА ВОЛЯ 2.0
            </div>
          </div>
          <BottomBadge text="Додай свої кг у народні −5 000 кг ❄" color={C.shirt} />
        </>
      ) : null}

      {frame >= 196 && frame < 211 ? (
        <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: 0.7 }}>
          <Solid width={1080} height={1920} color="transparent" effects={[lightLeak({ seed: 7, hueShift: 18, progress: (frame - 196) / 15 })]} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// АКТ 4 (124f = 4.13s): Темний перегін (живий прогноз + зимова Story Card разом)
const SceneForecastStory: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 16, stiffness: 190 } });
  const dashDraw = interpolate(frame, [10, 62], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const qPop = spring({ frame: Math.max(0, frame - 52), fps, config: { damping: 12, stiffness: 210 } });
  const shineP = interpolate(frame, [26, 86], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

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

      {/* Телефон із живим прогнозом + Різдвяна Story Card поруч */}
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

      <BottomBadge text="Вгадай мою вагу на фіналі → сюрприз від мене" color={C.shirt} />
    </AbsoluteFill>
  );
};

// АКТ 5 (132f = 4.40s): KYRYLO.SITE + Голосування-байт поверх портрета WANTED і рейок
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
      <AbsoluteFill style={{ opacity: 0.34, filter: 'contrast(1.18) brightness(0.7)' }}>
        <Img src={staticFile('clips/ep11-wanted-portrait.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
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
          top: 224,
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

// Окрема 1080×1920 обкладинка для Reels/Shorts (чисте обличчя в центрі, головна типографіка у 1:1 профілі)
export const WantedCover: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <style>{FONT_CSS}</style>
      <AbsoluteFill style={{ filter: 'contrast(1.22) saturate(1.12) brightness(0.84)' }}>
        <Img
          src={staticFile('clips/ep11-wanted-portrait.png')}
          style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 35%' }}
          effects={[vignette({ amount: 0.62, radius: 0.56, feather: 0.45 })]}
        />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(4,7,17,0.82) 0%, rgba(10,20,48,0.14) 36%, rgba(4,7,17,0.90) 72%, #040711 100%)' }} />
      <SnowOverlay staticPos />

      <div
        style={{
          position: 'absolute',
          top: 290,
          left: '50%',
          transform: 'translateX(-50%)',
          padding: '12px 28px',
          borderRadius: 999,
          backgroundColor: 'rgba(255,72,56,0.95)',
          boxShadow: '0 14px 36px rgba(255,72,56,0.45)',
          whiteSpace: 'nowrap',
          fontFamily: 'Fixel Display, sans-serif',
          fontWeight: 800,
          fontSize: 30,
          letterSpacing: '0.08em',
          color: '#FFFFFF',
        }}
      >
        −5 КГ І ВИЛІТ ЧЕРЕЗ АНТИБОНУС
      </div>

      <div style={{ position: 'absolute', top: 1090, left: 48, right: 48, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <div
          style={{
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 162,
            lineHeight: 0.9,
            letterSpacing: '0.03em',
            color: C.shirt,
            WebkitTextStroke: '5px #050914',
            textShadow: '0 0 70px rgba(255,210,63,0.8), 0 18px 42px #000',
          }}
        >
          WANTED
        </div>
        <div style={{ display: 'flex', gap: 18, marginTop: 14 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} style={{ fontSize: 64, color: C.shirt, textShadow: '0 0 28px rgba(255,210,63,0.95)' }}>
              ★
            </span>
          ))}
        </div>
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 40, color: C.ink100, marginTop: 24, textShadow: '0 6px 20px #000' }}>
          ЗАЛІЗНИЙ ХЛОПЕЦЬ · ПОЇЗД №102
        </div>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 28, letterSpacing: '0.14em', color: C.shirt, marginTop: 10, textShadow: '0 4px 16px #000' }}>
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
        {/* 1. Реальне шоу 11 ефіру + Поїзд №102 (864f = 28.80s) */}
        <TransitionSeries.Sequence durationInFrames={864}>
          <SceneShowDrama />
        </TransitionSeries.Sequence>

        {/* 2. WASTED -> WANTED ★★★★★ Drop (114f = 3.80s) */}
        <TransitionSeries.Sequence durationInFrames={114}>
          <SceneWantedDrop />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 8 })} />

        {/* 3. Зимова Гра 2.0 Showcase (294f = 9.80s) */}
        <TransitionSeries.Sequence durationInFrames={294}>
          <SceneWinterGameShowcase />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-bottom' })}
          timing={springTiming({ durationInFrames: 10, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 4. Темний перегін + Сайт + Зимова Story Card (124f = 4.13s) */}
        <TransitionSeries.Sequence durationInFrames={124}>
          <SceneForecastStory />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 10 })} />

        {/* 5. KYRYLO.SITE + Голосування-байт (132f = 4.40s) -> Total = 1528 - 28 = 1500f (50.00s) */}
        <TransitionSeries.Sequence durationInFrames={132}>
          <SceneFinalVerdict />
          <SnowOverlay />
        </TransitionSeries.Sequence>
      </TransitionSeries>

      <FilmGrain />
    </AbsoluteFill>
  );
};
