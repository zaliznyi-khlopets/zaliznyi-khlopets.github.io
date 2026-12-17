import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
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
import { scanlines } from '@remotion/effects/scanlines';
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
  flapInk: '#F7F0DC',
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

const SnowOverlay: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', opacity: 0.55 }}>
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
        'linear-gradient(180deg, rgba(4,7,17,0.82) 0%, rgba(4,7,17,0.0) 27%, rgba(4,7,17,0.0) 66%, rgba(4,7,17,0.88) 100%)',
      pointerEvents: 'none',
    }}
  />
);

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
  accent = C.red,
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

const SplitFlapChar: React.FC<{
  fromChar: string;
  toChar: string;
  flipProgress: number;
  w?: number;
}> = ({ fromChar, toChar, flipProgress, w = 114 }) => {
  const p = Math.max(0, Math.min(1, flipProgress));
  const topDown = p < 0.5 ? interpolate(p, [0, 0.5], [0, -90]) : -90;
  const botDown = p >= 0.5 ? interpolate(p, [0.5, 1], [90, 0]) : 90;
  const showChar = p >= 0.5 ? toChar : fromChar;

  const cellStyle: React.CSSProperties = {
    width: toChar === ',' ? 46 : w,
    height: 154,
    position: 'relative',
    borderRadius: 14,
    backgroundColor: '#0A0D16',
    boxShadow: '0 14px 32px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,255,255,0.12)',
    perspective: 750,
    fontFamily: 'Fixel Display, sans-serif',
    fontWeight: 800,
    fontSize: 108,
    color: C.flapInk,
  };

  const halfBase: React.CSSProperties = {
    position: 'absolute',
    left: 0,
    right: 0,
    height: '50%',
    overflow: 'hidden',
    display: 'flex',
    justifyContent: 'center',
  };

  return (
    <div style={cellStyle}>
      <div style={{ ...halfBase, top: 0, alignItems: 'flex-end', background: 'linear-gradient(#23293E, #141826)', borderRadius: '14px 14px 0 0' }}>
        <span style={{ lineHeight: '154px', transform: 'translateY(50%)' }}>{toChar}</span>
      </div>
      <div style={{ ...halfBase, bottom: 0, alignItems: 'flex-start', background: 'linear-gradient(#0E111B, #070910)', borderRadius: '0 0 14px 14px' }}>
        <span style={{ lineHeight: '154px', transform: 'translateY(-50%)' }}>{fromChar}</span>
      </div>
      {p < 0.5 ? (
        <div
          style={{
            ...halfBase,
            top: 0,
            alignItems: 'flex-end',
            background: 'linear-gradient(#252C44, #141826)',
            borderRadius: '14px 14px 0 0',
            transformOrigin: '50% 100%',
            transform: `rotateX(${topDown}deg)`,
            backfaceVisibility: 'hidden',
          }}
        >
          <span style={{ lineHeight: '154px', transform: 'translateY(50%)' }}>{fromChar}</span>
        </div>
      ) : null}
      {p >= 0.5 ? (
        <div
          style={{
            ...halfBase,
            bottom: 0,
            alignItems: 'flex-start',
            background: 'linear-gradient(#121623, #070910)',
            borderRadius: '0 0 14px 14px',
            transformOrigin: '50% 0%',
            transform: `rotateX(${botDown}deg)`,
            backfaceVisibility: 'hidden',
          }}
        >
          <span style={{ lineHeight: '154px', transform: 'translateY(-50%)' }}>{showChar}</span>
        </div>
      ) : null}
      <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 3, marginTop: -1.5, backgroundColor: '#020307', zIndex: 4 }} />
    </div>
  );
};

// ГЛАВА 1 (210f = 7.00s): 150 -> 145 кг (0..55f), АЛЕ АНТИБОНУС… (55..105f), −5 КГ І ВИЛІТ З ШОУ (105..155f), CRT off (155..172f), титр (172..210f)
const SceneBroadcastKill: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const flipP = interpolate(frame, [8, 32], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.22, 1, 0.36, 1) });
  const flipP2 = interpolate(frame, [12, 36], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.22, 1, 0.36, 1) });
  const greenBadge = spring({ frame: Math.max(0, frame - 30), fps, config: { damping: 14, stiffness: 220 } });

  const breach = frame >= 55;
  const tvAmount =
    frame >= 55 && frame < 63
      ? interpolate(frame, [55, 58, 63], [0.1, 0.62, 0.08], { extrapolateRight: 'clamp' })
      : frame >= 105 && frame < 110
        ? 0.34
        : 0;
  const noiseAmount = frame >= 55 && frame < 63 ? 0.48 : frame >= 150 && frame < 158 ? 0.55 : 0.035;
  const glitchSplit = breach && frame < 63 ? Math.sin(frame * 4.2) * 8 : 0;

  const slam1 = spring({ frame: Math.max(0, frame - 56), fps, config: { damping: 13, stiffness: 250 } });
  const slam2 = spring({ frame: Math.max(0, frame - 105), fps, config: { damping: 13, stiffness: 250 } });
  const shakeX =
    (frame >= 55 && frame < 64 ? Math.sin(frame * 3.1) * (64 - frame) * 1.5 : 0) +
    (frame >= 105 && frame < 114 ? Math.cos(frame * 3.4) * (114 - frame) * 1.6 : 0);
  const shakeY =
    (frame >= 55 && frame < 64 ? Math.cos(frame * 3.5) * (64 - frame) * 1.2 : 0) +
    (frame >= 105 && frame < 114 ? Math.sin(frame * 3.8) * (114 - frame) * 1.2 : 0);

  const crtClosing = frame >= 155;
  const scaleY =
    frame < 155
      ? 1
      : frame < 164
        ? interpolate(frame, [155, 164], [1, 0.008], { easing: Easing.bezier(0.7, 0, 0.9, 0.4), extrapolateRight: 'clamp' })
        : 0.008;
  const scaleX =
    frame < 164
      ? 1
      : frame < 171
        ? interpolate(frame, [164, 171], [1, 0.005], { easing: Easing.bezier(0.6, 0, 1, 1), extrapolateRight: 'clamp' })
        : 0;
  const whiteFlash = frame >= 155 && frame < 171 ? interpolate(frame, [155, 162, 171], [0, 0.95, 0], { extrapolateRight: 'clamp' }) : 0;
  const dotGlow = frame >= 168 && frame < 178 ? interpolate(frame, [168, 171, 178], [0, 1, 0], { extrapolateRight: 'clamp' }) : 0;
  const finalSilenceOp = frame >= 172 ? interpolate(frame, [172, 180], [0, 1], { extrapolateRight: 'clamp' }) : 0;

  const secStr = String(Math.floor(frame / 30)).padStart(2, '0');
  const frmStr = String(frame % 30).padStart(2, '0');

  return (
    <AbsoluteFill style={{ backgroundColor: '#020409' }}>
      <AbsoluteFill style={{ transform: `translate(${shakeX}px, ${shakeY}px) scale(${scaleX}, ${scaleY})`, transformOrigin: '50% 50%', overflow: 'hidden' }}>
        <Solid
          width={1080}
          height={1920}
          color={breach ? '#14060A' : '#060C1D'}
          effects={[
            scanlines({ amount: 0.2, spacing: 5, thickness: 1.5 }),
            whiteNoise({ amount: noiseAmount, seed: frame + 1 }),
            ...(tvAmount > 0 ? [tvSignalOff({ amount: tvAmount })] : []),
            vignette({ amount: 0.55, radius: 0.58, feather: 0.45 }),
          ]}
        />

        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: breach
              ? 'radial-gradient(circle at 50% 48%, rgba(255,72,56,0.22), transparent 64%)'
              : 'radial-gradient(circle at 50% 42%, rgba(255,210,63,0.12), transparent 60%)',
          }}
        />

        <div style={{ position: 'absolute', top: 176, left: SAFE.left, right: SAFE.right, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: '50%',
                backgroundColor: frame % 16 < 10 ? C.red : 'rgba(255,72,56,0.25)',
                boxShadow: `0 0 14px ${C.red}`,
              }}
            />
            <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 23, letterSpacing: '0.16em', color: C.ink100 }}>
              ЕФІР 11 · ЗВАЖУВАННЯ
            </span>
          </div>
          <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 22, color: breach ? C.red : C.ink300 }}>
            00:11:{secStr}:{frmStr}
          </span>
        </div>

        {!breach ? (
          <div style={{ position: 'absolute', top: 470, left: SAFE.left, right: SAFE.right, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 36 }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
              <SplitFlapChar fromChar="1" toChar="1" flipProgress={1} w={116} />
              <SplitFlapChar fromChar="5" toChar="4" flipProgress={flipP} w={116} />
              <SplitFlapChar fromChar="0" toChar="5" flipProgress={flipP2} w={116} />
              <SplitFlapChar fromChar="," toChar="," flipProgress={1} w={46} />
              <SplitFlapChar fromChar="0" toChar="0" flipProgress={flipP2} w={116} />
            </div>

            <div
              style={{
                fontFamily: 'Fixel Display, sans-serif',
                fontWeight: 800,
                fontSize: 82,
                color: C.green,
                letterSpacing: '-0.02em',
                textShadow: '0 0 40px rgba(53,224,139,0.55)',
                transform: `scale(${greenBadge})`,
                opacity: interpolate(greenBadge, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              }}
            >
              −5 КГ ЗА ТИЖДЕНЬ
            </div>
            <div
              style={{
                fontFamily: 'Fixel Text, sans-serif',
                fontWeight: 600,
                fontSize: 30,
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: C.ink300,
                opacity: frame >= 30 ? 1 : 0,
              }}
            >
              −45 КГ ВІД СТАРТУ
            </div>
          </div>
        ) : null}

        {breach && frame < 105 ? (
          <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 64px' }}>
            <div style={{ position: 'relative', textAlign: 'center', transform: `scale(${interpolate(slam1, [0, 1], [1.85, 1])})` }}>
              {glitchSplit !== 0 ? (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    fontFamily: 'Fixel Display, sans-serif',
                    fontWeight: 800,
                    fontSize: 118,
                    lineHeight: 0.94,
                    color: '#00F0FF',
                    opacity: 0.5,
                    transform: `translate(${glitchSplit}px, -4px)`,
                  }}
                >
                  АЛЕ
                  <br />
                  АНТИБОНУС…
                </div>
              ) : null}
              <div
                style={{
                  fontFamily: 'Fixel Display, sans-serif',
                  fontWeight: 800,
                  fontSize: 118,
                  lineHeight: 0.94,
                  letterSpacing: '-0.03em',
                  color: C.red,
                  textShadow: '0 0 56px rgba(255,72,56,0.7)',
                }}
              >
                <span style={{ color: C.ink100 }}>АЛЕ</span>
                <br />
                АНТИБОНУС…
              </div>
            </div>
          </AbsoluteFill>
        ) : null}

        {frame >= 105 ? (
          <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 64px' }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: 18,
                transform: `scale(${interpolate(slam2, [0, 1], [1.75, 1])})`,
              }}
            >
              <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 56, color: C.green, letterSpacing: '0.02em' }}>
                −5 КГ І…
              </div>
              <div
                style={{
                  fontFamily: 'Fixel Display, sans-serif',
                  fontWeight: 800,
                  fontSize: 118,
                  lineHeight: 0.94,
                  letterSpacing: '-0.03em',
                  color: C.red,
                  textShadow: '0 0 64px rgba(255,72,56,0.8)',
                }}
              >
                ВИЛІТ З ШОУ.
              </div>
            </div>
          </AbsoluteFill>
        ) : null}

        {crtClosing && whiteFlash > 0 ? <AbsoluteFill style={{ backgroundColor: '#FFFFFF', opacity: whiteFlash, pointerEvents: 'none' }} /> : null}
      </AbsoluteFill>

      {dotGlow > 0 ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: 24,
            height: 24,
            marginLeft: -12,
            marginTop: -12,
            borderRadius: '50%',
            backgroundColor: '#FFFFFF',
            boxShadow: '0 0 80px 30px #FFFFFF, 0 0 140px 55px #FFD23F',
            opacity: dotGlow,
          }}
        />
      ) : null}

      {finalSilenceOp > 0 ? (
        <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 84px', opacity: finalSilenceOp }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, textAlign: 'center' }}>
            <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 44, lineHeight: 1.22, color: C.ink100 }}>
              На ТБ мене більше
              <br />
              <span style={{ color: C.shirt }}>не покажуть.</span>
            </div>
            <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 28, color: C.ink300 }}>
              Але домашній рейс тільки почався.
            </div>
          </div>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// ГЛАВА 2 (210f = 7.00s): Графіка 2.0 + знайомство з Босом 2 (Потяг-Буфет) у реальній швидкості 1.0×
const SceneGameIntroBoss: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const introZoom = frame < 10 ? interpolate(frame, [0, 10], [0.28, 0], { extrapolateRight: 'clamp' }) : 0;
  const flareInt = frame < 18 ? interpolate(frame, [0, 4, 18], [0.95, 0.75, 0], { extrapolateRight: 'clamp' }) : 0;

  const beatA = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 16, stiffness: 200 } });
  const beatB = spring({ frame: Math.max(0, frame - 95), fps, config: { damping: 15, stiffness: 200 } });

  const hpRatio = frame < 140 ? 1.0 : frame < 178 ? interpolate(frame, [140, 148], [1.0, 0.65], { extrapolateRight: 'clamp' }) : interpolate(frame, [178, 186], [0.65, 0.3], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/ep11-shot1-run.mp4')}
        trimBefore={0}
        playbackRate={1}
        muted
        objectFit="cover"
        style={{ width: '100%', height: '100%' }}
        effects={[
          ...(introZoom > 0 ? [zoomBlur({ amount: introZoom, center: [0.5, 0.45], samples: 12 })] : []),
          vignette({ amount: 0.38, radius: 0.64, feather: 0.45 }),
        ]}
      />
      <SceneGradient />
      <AnamorphicFlare intensity={flareInt} top={940} />

      {frame < 92 ? (
        <div
          style={{
            position: 'absolute',
            top: 184,
            left: SAFE.left,
            right: SAFE.right,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            opacity: interpolate(beatA, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }) * interpolate(frame, [80, 92], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
            transform: `translateY(${interpolate(beatA, [0, 1], [32, 0])}px)`,
          }}
        >
          <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 82, lineHeight: 0.96, letterSpacing: '-0.025em', color: C.ink100, textShadow: '0 12px 36px rgba(0,0,0,0.95)' }}>
            З ШОУ <span style={{ color: C.red }}>ЗНЯЛИ.</span>
            <br />
            <span style={{ color: C.shirt }}>З КОЛІЇ — НІ!</span>
          </div>
          <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 30, color: C.ink300, textShadow: '0 4px 18px #000' }}>
            Різдвяне оновлення 2.0 · 3 боси · Подарунки
          </div>
        </div>
      ) : (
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
              opacity: interpolate(beatB, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              transform: `translateY(${interpolate(beatB, [0, 1], [24, 0])}px)`,
            }}
          >
            <ChapterPill label="01 / НОВІ БОСИ" />
            <BossHpBar label="БОС-РАУНД · ГРА 2.0" title="СВЯТКОВИЙ БУФЕТ" ratio={hpRatio} />
          </div>
          <BottomBadge text="Не здайся олів’є! Збивай замки або відбивай ↓" color={C.shirt} />
        </>
      )}

      {frame < 16 ? (
        <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: 0.72 }}>
          <Solid width={1080} height={1920} color="transparent" effects={[lightLeak({ seed: 2, hueShift: 18, progress: frame / 15 })]} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// ГЛАВА 3 (210f = 7.00s): Бос 3 Суддя Антибонусу + неонові ворота вибору (1.0×)
const SceneAntiBonusGates: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const introZoom = frame < 8 ? interpolate(frame, [0, 8], [0.24, 0], { extrapolateRight: 'clamp' }) : 0;
  const beatA = spring({ frame: Math.max(0, frame - 3), fps, config: { damping: 16, stiffness: 200 } });
  const beatB = spring({ frame: Math.max(0, frame - 90), fps, config: { damping: 15, stiffness: 210 } });

  const hpRatio = frame < 92 ? 1.0 : frame < 160 ? interpolate(frame, [92, 102], [1.0, 0.55], { extrapolateRight: 'clamp' }) : interpolate(frame, [160, 170], [0.55, 0.12], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/ep11-shot2-gates.mp4')}
        trimBefore={0}
        playbackRate={1}
        muted
        objectFit="cover"
        style={{ width: '100%', height: '100%' }}
        effects={[
          ...(introZoom > 0 ? [zoomBlur({ amount: introZoom, center: [0.5, 0.45], samples: 12 })] : []),
          vignette({ amount: 0.36, radius: 0.65, feather: 0.45 }),
        ]}
      />
      <SceneGradient />

      {frame < 90 ? (
        <div
          style={{
            position: 'absolute',
            top: 180,
            left: SAFE.left,
            right: SAFE.right,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            opacity: interpolate(beatA, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }) * interpolate(frame, [78, 90], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
            transform: `translateY(${interpolate(beatA, [0, 1], [28, 0])}px)`,
          }}
        >
          <ChapterPill label="02 / БОС ЕФІРУ 11" color={C.green} />
          <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 66, lineHeight: 0.98, letterSpacing: '-0.025em', color: C.ink100, textShadow: '0 12px 34px rgba(0,0,0,0.96)' }}>
            ПРОЙДИ ВОРОТА
            <br />
            <span style={{ color: C.green }}>АНТИБОНУСУ</span>
          </div>
          <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 28, color: C.ink300, textShadow: '0 4px 18px #000' }}>
            Обирай зелену колію — бий боса
          </div>
        </div>
      ) : (
        <>
          <div
            style={{
              position: 'absolute',
              top: 180,
              left: SAFE.left,
              right: SAFE.right,
              opacity: interpolate(beatB, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              transform: `translateY(${interpolate(beatB, [0, 1], [22, 0])}px)`,
            }}
          >
            <BossHpBar label="БОС 3 · ВОРОТА ВИБОРУ" title="СУДДЯ АНТИБОНУСУ" ratio={hpRatio} accent={C.green} />
          </div>
          <BottomBadge text="ПРОРИВ! УДАР ПО БОСУ ⚡" color={C.green} />
        </>
      )}
    </AbsoluteFill>
  );
};

// ГЛАВА 4 (210f = 7.00s): Сліпий перегін + Перки -> Золотий скін і Залізна воля 2.0 (1.0×)
const SceneDarkIronWill: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const introZoom = frame < 8 ? interpolate(frame, [0, 8], [0.24, 0], { extrapolateRight: 'clamp' }) : 0;
  const ironZoom = frame >= 95 && frame < 105 ? interpolate(frame, [95, 105], [0.30, 0], { extrapolateRight: 'clamp' }) : 0;
  const flareInt = frame >= 95 && frame < 114 ? interpolate(frame, [95, 99, 114], [0, 0.95, 0], { extrapolateRight: 'clamp' }) : 0;

  const beatA = spring({ frame: Math.max(0, frame - 3), fps, config: { damping: 16, stiffness: 200 } });
  const perk1 = spring({ frame: Math.max(0, frame - 30), fps, config: { damping: 14, stiffness: 220 } });
  const perk2 = spring({ frame: Math.max(0, frame - 52), fps, config: { damping: 14, stiffness: 220 } });
  const beatB = spring({ frame: Math.max(0, frame - 98), fps, config: { damping: 14, stiffness: 220 } });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/ep11-shot3-iron.mp4')}
        trimBefore={0}
        playbackRate={1}
        muted
        objectFit="cover"
        style={{ width: '100%', height: '100%' }}
        effects={[
          ...(introZoom + ironZoom > 0 ? [zoomBlur({ amount: introZoom + ironZoom, center: [0.5, 0.5], samples: 12 })] : []),
          vignette({ amount: 0.35, radius: 0.65, feather: 0.45 }),
        ]}
      />
      <SceneGradient />
      <AnamorphicFlare intensity={flareInt} top={560} />

      {frame < 96 ? (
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
              opacity: interpolate(beatA, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }) * interpolate(frame, [84, 96], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
              transform: `translateY(${interpolate(beatA, [0, 1], [26, 0])}px)`,
            }}
          >
            <ChapterPill label="03 / НОВІ МЕХАНІКИ" color={C.cyan} />
            <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 66, lineHeight: 0.98, letterSpacing: '-0.025em', color: C.ink100, textShadow: '0 12px 34px rgba(0,0,0,0.96)' }}>
              СЛІПИЙ ПЕРЕГІН
              <br />
              <span style={{ color: C.shirt }}>І ПЕРКИ</span>
            </div>
          </div>

          <div style={{ position: 'absolute', bottom: 344, left: SAFE.left, right: SAFE.right, display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            {[
              { label: '⚡ Подвійний стрибок', sp: perk1 },
              { label: '🏋️ Турбо-гантеля', sp: perk2 },
            ].map(({ label, sp }) => (
              <span
                key={label}
                style={{
                  padding: '12px 22px',
                  borderRadius: 16,
                  backgroundColor: 'rgba(10, 18, 40, 0.92)',
                  border: `1.5px solid ${C.shirt}`,
                  fontFamily: 'Fixel Text, sans-serif',
                  fontWeight: 600,
                  fontSize: 25,
                  color: C.ink100,
                  transform: `translateY(${interpolate(sp, [0, 1], [28, 0])}px) scale(${interpolate(sp, [0, 1], [0.9, 1])})`,
                  opacity: interpolate(sp, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
                }}
              >
                {label}
              </span>
            ))}
          </div>
        </>
      ) : (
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
              opacity: interpolate(beatB, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              transform: `scale(${interpolate(beatB, [0, 1], [1.22, 1])})`,
              transformOrigin: 'left center',
            }}
          >
            <ChapterPill label="ЗОЛОТИЙ РЕЖИМ" color={C.shirt} />
            <div
              style={{
                fontFamily: 'Fixel Display, sans-serif',
                fontWeight: 800,
                fontSize: 82,
                lineHeight: 0.94,
                letterSpacing: '-0.03em',
                color: C.shirt,
                textShadow: '0 0 48px rgba(255,210,63,0.6), 0 12px 36px rgba(0,0,0,0.95)',
              }}
            >
              ЗАЛІЗНА
              <br />
              ВОЛЯ 2.0
            </div>
          </div>
          <BottomBadge text="Золотий режим · зносить усе на шляху" color={C.shirt} />
        </>
      )}

      {frame >= 95 && frame < 111 ? (
        <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: 0.72 }}>
          <Solid width={1080} height={1920} color="transparent" effects={[lightLeak({ seed: 7, hueShift: 18, progress: (frame - 95) / 15 })]} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// ГЛАВА 5 (210f = 7.00s): Темний перегін + спокійний живий огляд сайту ep11-site-live.mp4 (1.0×)
const SceneDarkStretch: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 16, stiffness: 190 } });
  const dashDraw = interpolate(frame, [18, 92], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const qPop = spring({ frame: Math.max(0, frame - 80), fps, config: { damping: 12, stiffness: 200 } });
  const phoneY = interpolate(spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 16, stiffness: 160 } }), [0, 1], [100, 0]);
  const rotY = interpolate(frame, [0, 210], [-4, 3]);
  const shineP = interpolate(frame, [70, 145], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 34%, #1A2F72 0%, ${C.night900} 46%, ${C.night950} 86%)` }}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: 0.14,
          backgroundImage: 'linear-gradient(to right, #FFD23F 1px, transparent 1px), linear-gradient(to bottom, #FFD23F 1px, transparent 1px)',
          backgroundSize: '84px 84px',
          maskImage: 'radial-gradient(circle at 50% 45%, black 20%, transparent 78%)',
          WebkitMaskImage: 'radial-gradient(circle at 50% 45%, black 20%, transparent 78%)',
        }}
      />

      <div
        style={{
          position: 'absolute',
          top: 174,
          left: SAFE.left,
          right: SAFE.right,
          opacity: interpolate(headerIn, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
          transform: `translateY(${interpolate(headerIn, [0, 1], [32, 0])}px)`,
        }}
      >
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 24, letterSpacing: '0.16em', color: C.sodium, textTransform: 'uppercase' }}>
          3 ТИЖНІ ДО ФІНАЛУ
        </div>
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 74, lineHeight: 0.96, color: C.ink100, marginTop: 8 }}>
          ТЕМНИЙ <span style={{ color: C.shirt }}>ПЕРЕГІН</span>
        </div>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 400, fontSize: 29, color: C.ink300, marginTop: 10 }}>
          Вгадай мою вагу на фіналі 3 січня
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          top: 432,
          left: SAFE.left,
          right: SAFE.right,
          padding: '20px 24px 14px',
          borderRadius: 24,
          backgroundColor: 'rgba(5, 9, 20, 0.85)',
          border: '1.5px solid rgba(255, 210, 63, 0.38)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
        }}
      >
        <svg viewBox="0 0 820 205" style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
          <rect x="520" y="10" width="260" height="154" rx="14" fill="rgba(255,210,63,0.08)" />
          <line x1="32" y1="164" x2="788" y2="164" stroke={C.night700} strokeWidth="2" />
          <polyline points="42,36 205,74 365,100 520,118" fill="none" stroke={C.shirt} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="520" y1="118" x2="755" y2="148" stroke={C.shirt} strokeWidth="5" strokeDasharray="14 11" strokeDashoffset={dashDraw * 250} />
          <circle cx="520" cy="118" r="9" fill={C.shirt} />
          <text x="520" y="92" textAnchor="middle" fill={C.ink100} fontFamily="Fixel Display, sans-serif" fontWeight="800" fontSize="24">
            145 кг
          </text>
          <g transform={`translate(755, 148) scale(${qPop})`}>
            <circle cx="0" cy="0" r="13" fill={C.night900} stroke={C.shirt} strokeWidth="5" strokeDasharray="6 4" />
            <text x="-8" y="-22" textAnchor="end" fill={C.shirt} fontFamily="Fixel Display, sans-serif" fontWeight="800" fontSize="34">
              ? кг
            </text>
          </g>
          <text x="42" y="192" textAnchor="middle" fill={C.ink500} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">
            190
          </text>
          <text x="520" y="192" textAnchor="middle" fill={C.ink300} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">
            11 ЕФІР
          </text>
          <text x="755" y="192" textAnchor="middle" fill={C.shirt} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">
            3.01
          </text>
        </svg>
      </div>

      <div
        style={{
          position: 'absolute',
          top: 736,
          left: '50%',
          transform: `translate(-50%, ${phoneY}px) perspective(1400px) rotateY(${rotY}deg) rotateX(2deg)`,
          width: 460,
          height: 856,
          borderRadius: 50,
          padding: 12,
          background: 'linear-gradient(145deg, #324990, #0d1532)',
          border: `3px solid ${C.shirt}`,
          boxShadow: '0 44px 100px rgba(0,0,0,0.9), 0 0 80px rgba(255,210,63,0.18)',
        }}
      >
        <div style={{ width: '100%', height: '100%', borderRadius: 38, overflow: 'hidden', backgroundColor: C.night950 }}>
          <Video
            src={staticFile('clips/ep11-site-live.mp4')}
            trimBefore={0}
            playbackRate={1}
            muted
            objectFit="cover"
            style={{ width: '100%', height: '100%' }}
            effects={[shine({ progress: shineP, angle: -25 })]}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ГЛАВА 6 (210f = 7.00s): Колективний івент «Народні −5 000 кг» + золота Story Card 2.0
const SceneEventStoryCard: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const countKg = Math.round(
    interpolate(frame, [10, 125], [1200, 5000], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) }),
  );
  const barW = interpolate(frame, [10, 125], [0.24, 1.0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });

  const cardSpring = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 14, stiffness: 170 } });
  const cardRotY = interpolate(frame, [0, 210], [-6, 4]);
  const shineProg = interpolate(frame, [45, 130], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/ep11-shot3-iron.mp4')}
        trimBefore={95}
        playbackRate={0.5}
        muted
        objectFit="cover"
        style={{ width: '100%', height: '100%' }}
        effects={[
          colorCorrection({ exposure: -0.35, contrast: 1.2, saturation: 0.6 }),
          vignette({ amount: 0.55, radius: 0.6, feather: 0.45 }),
        ]}
      />
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(4,7,17,0.90) 0%, rgba(4,7,17,0.56) 45%, rgba(4,7,17,0.92) 100%)' }} />

      <div style={{ position: 'absolute', top: 174, left: SAFE.left, right: SAFE.right }}>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 23, letterSpacing: '0.14em', color: C.sodium, textTransform: 'uppercase' }}>
          ❄ РІЗДВЯНИЙ ЕКСПРЕС · ПРОТИ АНТИБОНУСУ
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 8 }}>
          <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 78, lineHeight: 1, color: C.green, textShadow: '0 0 40px rgba(53,224,139,0.5)' }}>
            −{countKg.toLocaleString('uk-UA')} КГ
          </div>
          <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 26, color: C.ink300 }}>із 5 000 кг</div>
        </div>
        <div style={{ marginTop: 14, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
          <div
            style={{
              width: `${barW * 100}%`,
              height: '100%',
              background: `linear-gradient(90deg, ${C.green}, ${C.shirt})`,
              boxShadow: '0 0 24px rgba(53,224,139,0.85)',
            }}
          />
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          top: 396,
          left: '50%',
          width: 480,
          height: 854,
          borderRadius: 34,
          overflow: 'hidden',
          border: `3px solid ${C.shirt}`,
          boxShadow: '0 36px 96px rgba(0,0,0,0.92), 0 0 70px rgba(255,210,63,0.28)',
          transform: `translateX(-50%) scale(${interpolate(cardSpring, [0, 1], [0.8, 1])}) perspective(1200px) rotateY(${cardRotY}deg)`,
          opacity: interpolate(cardSpring, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
        }}
      >
        <Img
          src={staticFile('clips/ep11-story-card.png')}
          style={{ width: '100%', height: '100%' }}
          effects={[shine({ progress: shineProg, angle: -25 })]}
        />
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: 344,
          left: SAFE.left,
          right: SAFE.right,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          textAlign: 'center',
        }}
      >
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 31, color: C.shirt, textShadow: '0 4px 18px #000' }}>
          ★ СКИНЬ −45 КГ → РІЗДВЯНИЙ ШТАМП У STORIES ★
        </div>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 26, color: C.ink100, textShadow: '0 4px 18px #000' }}>
          ТОП-3 «Рейсу дня» → репост у Stories Кирила
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ГЛАВА 7 (248f = 8.27s): KYRYLO.SITE + Голосування-байт (6.7с часу прочитати й проголосувати)
const SceneHorizonPoll: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const lockup = spring({ frame, fps, config: { damping: 14, stiffness: 185 } });
  const pulse = 1 + Math.sin(frame * 0.2) * 0.025;
  const pollSpring = spring({ frame: Math.max(0, frame - 45), fps, config: { damping: 15, stiffness: 180 } });
  const barNo = interpolate(frame, [62, 108], [0, 0.84], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const barYes = interpolate(frame, [62, 108], [0, 0.16], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 38%, #203A86 0%, ${C.night900} 46%, ${C.night950} 86%)` }}>
      <svg viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, opacity: 0.34 }}>
        <line x1="540" y1="680" x2="-80" y2="1920" stroke={C.shirt} strokeWidth="5" />
        <line x1="540" y1="680" x2="1160" y2="1920" stroke={C.shirt} strokeWidth="5" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const t = (i / 7 + frame * 0.014) % 1;
          const y = 700 + t * t * 1200;
          const hw = 24 + t * t * 580;
          return <line key={i} x1={540 - hw} y1={y} x2={540 + hw} y2={y} stroke={C.shirt} strokeWidth={2 + t * 5} opacity={t} />;
        })}
      </svg>

      <AnamorphicFlare intensity={interpolate(frame, [0, 20], [0.95, 0.28], { extrapolateRight: 'clamp' })} top={680} />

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
          ДОМАШНІЙ РЕЙС · ФІНАЛ 3 СІЧНЯ
        </div>

        <div
          style={{
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 96,
            lineHeight: 0.95,
            letterSpacing: '-0.025em',
            color: C.shirt,
            textShadow: '0 0 64px rgba(255,210,63,0.45)',
          }}
        >
          KYRYLO.SITE
        </div>

        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 29, color: C.ink100 }}>
          Зимова Гра 2.0 · Прогноз · Підтримати Кирила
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

export const PromoEp11: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <style>{FONT_CSS}</style>

      <TransitionSeries>
        {/* 1. Weigh-in & CRT TV Kill (210f) */}
        <TransitionSeries.Sequence durationInFrames={210}>
          <SceneBroadcastKill />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 10 })} />

        {/* 2. Graphics 2.0 & Boss 2 Train-Buffet (210f) */}
        <TransitionSeries.Sequence durationInFrames={210}>
          <SceneGameIntroBoss />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-right' })}
          timing={springTiming({ durationInFrames: 12, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 3. Boss 3 Anti-Bonus Neon Gates (210f) */}
        <TransitionSeries.Sequence durationInFrames={210}>
          <SceneAntiBonusGates />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-right' })}
          timing={springTiming({ durationInFrames: 12, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 4. Dark Tunnel, Perks & Iron Will 2.0 (210f) */}
        <TransitionSeries.Sequence durationInFrames={210}>
          <SceneDarkIronWill />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-bottom' })}
          timing={springTiming({ durationInFrames: 12, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 5. Темний перегін + Live Site (210f) */}
        <TransitionSeries.Sequence durationInFrames={210}>
          <SceneDarkStretch />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 10 })} />

        {/* 6. Collective Event + 2.0 Story Card (210f) */}
        <TransitionSeries.Sequence durationInFrames={210}>
          <SceneEventStoryCard />
          <SnowOverlay />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 12 })} />

        {/* 7. Cinema Horizon + Debate Poll (248f) -> Total = 1508 - 68 = 1440f (48.00s) */}
        <TransitionSeries.Sequence durationInFrames={248}>
          <SceneHorizonPoll />
          <SnowOverlay />
        </TransitionSeries.Sequence>
      </TransitionSeries>

      <FilmGrain />
    </AbsoluteFill>
  );
};
