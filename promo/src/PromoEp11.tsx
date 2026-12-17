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
import { chromaticAberration } from '@remotion/effects/chromatic-aberration';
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
  flapInk: '#F7F0DC',
};

const FONT_CSS = `
@font-face { font-family: 'Fixel Display'; src: url('${staticFile('fonts/FixelDisplay-ExtraBold.woff2')}') format('woff2'); font-weight: 800; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-Regular.woff2')}') format('woff2'); font-weight: 400; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-SemiBold.woff2')}') format('woff2'); font-weight: 600; }
`;

const SAFE = { left: 64, right: 112 };

// 35mm кіно-зерно (глобальний шар фактури)
const FilmGrain: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        opacity: 0.045,
        mixBlendMode: 'overlay',
        backgroundImage: `radial-gradient(rgba(255,255,255,0.45) 1px, transparent 0)`,
        backgroundSize: '4px 4px',
        backgroundPosition: `${(frame * 17) % 19}px ${(frame * 23) % 17}px`,
      }}
    />
  );
};

// Горизонтальний анаморфний спалах фари «Тарпана»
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

// Справжній механічний 3D split-flap символ (відкидається верхня/нижня стулка)
const SplitFlapChar: React.FC<{
  fromChar: string;
  toChar: string;
  flipProgress: number; // 0..1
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
      {/* Верхня підкладка: нове значення */}
      <div
        style={{
          ...halfBase,
          top: 0,
          alignItems: 'flex-end',
          background: 'linear-gradient(#23293E, #141826)',
          borderRadius: '14px 14px 0 0',
        }}
      >
        <span style={{ lineHeight: '154px', transform: 'translateY(50%)' }}>{toChar}</span>
      </div>
      {/* Нижня підкладка: поточне значення поки не перекриється */}
      <div
        style={{
          ...halfBase,
          bottom: 0,
          alignItems: 'flex-start',
          background: 'linear-gradient(#0E111B, #070910)',
          borderRadius: '0 0 14px 14px',
        }}
      >
        <span style={{ lineHeight: '154px', transform: 'translateY(-50%)' }}>{fromChar}</span>
      </div>

      {/* Рухома верхня стулка (перша половина оберту) */}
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

      {/* Рухома нижня стулка (друга половина оберту) */}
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

      {/* Горизонтальна вісь шарніра */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 3, marginTop: -1.5, backgroundColor: '#020307', zIndex: 4 }} />
    </div>
  );
};

// АКТ 1 (124f = 4.13s): Зважування 150 -> 145 кг, RGB-глітч + «АНТИБОНУС · І ВИЛІТ» + CRT TV Power-Off Match-Cut
const SceneBroadcastKill: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Механічні флепи крутяться з 6 по 26 кадр
  const flipP = interpolate(frame, [6, 26], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const flipP2 = interpolate(frame, [10, 30], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  const greenBadge = spring({ frame: Math.max(0, frame - 24), fps, config: { damping: 14, stiffness: 240 } });

  // Удар «АНТИБОНУС» (кадр 38)
  const breach = frame >= 38;
  const tvAmount =
    frame >= 38 && frame < 44
      ? interpolate(frame, [38, 40, 44], [0.1, 0.68, 0.08], { extrapolateRight: 'clamp' })
      : frame >= 64 && frame < 68
        ? 0.38
        : 0;
  const noiseAmount = frame >= 38 && frame < 46 ? 0.55 : frame >= 92 && frame < 99 ? 0.65 : 0.04;
  const glitchSplit = breach && frame < 48 ? Math.sin(frame * 4.5) * 9 : 0;

  const slam1 = spring({ frame: Math.max(0, frame - 39), fps, config: { damping: 12, stiffness: 280 } });
  const slam2 = spring({ frame: Math.max(0, frame - 64), fps, config: { damping: 11, stiffness: 290 } });
  const shakeX =
    (frame >= 38 && frame < 48 ? Math.sin(frame * 3.3) * (48 - frame) * 1.8 : 0) +
    (frame >= 64 && frame < 74 ? Math.cos(frame * 3.7) * (74 - frame) * 1.9 : 0);
  const shakeY =
    (frame >= 38 && frame < 48 ? Math.cos(frame * 3.9) * (48 - frame) * 1.4 : 0) +
    (frame >= 64 && frame < 74 ? Math.sin(frame * 4.1) * (74 - frame) * 1.4 : 0);

  // CRT Power-Off Collapse (кадри 96..124)
  const crtClosing = frame >= 96;
  const scaleY =
    frame < 96
      ? 1
      : frame < 105
        ? interpolate(frame, [96, 105], [1, 0.008], { easing: Easing.bezier(0.7, 0, 0.9, 0.4), extrapolateRight: 'clamp' })
        : 0.008;
  const scaleX =
    frame < 105
      ? 1
      : frame < 112
        ? interpolate(frame, [105, 112], [1, 0.005], { easing: Easing.bezier(0.6, 0, 1, 1), extrapolateRight: 'clamp' })
        : 0;
  const whiteFlash = frame >= 96 && frame < 112 ? interpolate(frame, [96, 103, 112], [0, 0.95, 0], { extrapolateRight: 'clamp' }) : 0;
  const dotGlow = frame >= 109 && frame < 120 ? interpolate(frame, [109, 112, 120], [0, 1, 0], { extrapolateRight: 'clamp' }) : 0;
  const finalSilenceOp = frame >= 111 ? interpolate(frame, [111, 116], [0, 1], { extrapolateRight: 'clamp' }) : 0;

  // Таймкод ефіру
  const secStr = String(Math.floor(frame / 30)).padStart(2, '0');
  const frmStr = String(frame % 30).padStart(2, '0');

  return (
    <AbsoluteFill style={{ backgroundColor: '#020409' }}>
      {/* Контейнер ефірного екрану, який схлопується як старий ТБ */}
      <AbsoluteFill
        style={{
          transform: `translate(${shakeX}px, ${shakeY}px) scale(${scaleX}, ${scaleY})`,
          transformOrigin: '50% 50%',
          overflow: 'hidden',
        }}
      >
        <Solid
          width={1080}
          height={1920}
          color={breach ? '#14060A' : '#060C1D'}
          effects={[
            scanlines({ amount: 0.22, spacing: 5, thickness: 1.5 }),
            whiteNoise({ amount: noiseAmount, seed: frame + 1 }),
            ...(tvAmount > 0 ? [tvSignalOff({ amount: tvAmount })] : []),
            vignette({ amount: 0.55, radius: 0.58, feather: 0.45 }),
          ]}
        />

        {/* ТБ-рухлива фонова сітка прожекторів */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: breach
              ? 'radial-gradient(circle at 50% 48%, rgba(255,72,56,0.22), transparent 64%)'
              : 'radial-gradient(circle at 50% 42%, rgba(255,210,63,0.12), transparent 60%)',
          }}
        />

        {/* Верхній ефірний HUD */}
        <div
          style={{
            position: 'absolute',
            top: 176,
            left: SAFE.left,
            right: SAFE.right,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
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
            <span
              style={{
                fontFamily: 'Fixel Text, sans-serif',
                fontWeight: 600,
                fontSize: 23,
                letterSpacing: '0.16em',
                color: C.ink100,
              }}
            >
              ЕФІР 11 · ЗВАЖУВАННЯ
            </span>
          </div>
          <span
            style={{
              fontFamily: 'monospace',
              fontWeight: 700,
              fontSize: 22,
              color: breach ? C.red : C.ink300,
            }}
          >
            00:11:{secStr}:{frmStr}
          </span>
        </div>

        {/* Фаза 1: Табло 150 -> 145 */}
        {!breach ? (
          <div
            style={{
              position: 'absolute',
              top: 460,
              left: SAFE.left,
              right: SAFE.right,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 34,
            }}
          >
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
                opacity: frame >= 24 ? 1 : 0,
              }}
            >
              −45 КГ ВІД СТАРТУ
            </div>
          </div>
        ) : null}

        {/* Фаза 2: Бруталістська кінетична типографіка «АНТИБОНУС» -> «−5 КГ І ВИЛІТ.» */}
        {breach && frame < 64 ? (
          <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 64px' }}>
            <div style={{ position: 'relative', textAlign: 'center', transform: `scale(${interpolate(slam1, [0, 1], [2.1, 1])})` }}>
              {glitchSplit !== 0 ? (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    fontFamily: 'Fixel Display, sans-serif',
                    fontWeight: 800,
                    fontSize: 136,
                    lineHeight: 0.9,
                    color: '#00F0FF',
                    opacity: 0.55,
                    transform: `translate(${glitchSplit}px, -4px)`,
                  }}
                >
                  АНТИ
                  <br />
                  БОНУС
                </div>
              ) : null}
              <div
                style={{
                  fontFamily: 'Fixel Display, sans-serif',
                  fontWeight: 800,
                  fontSize: 136,
                  lineHeight: 0.9,
                  letterSpacing: '-0.03em',
                  color: C.red,
                  textShadow: '0 0 60px rgba(255,72,56,0.7)',
                }}
              >
                АНТИ
                <br />
                <span style={{ color: C.ink100 }}>БОНУС</span>
              </div>
            </div>
          </AbsoluteFill>
        ) : null}

        {frame >= 64 ? (
          <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 64px' }}>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: 18,
                transform: `scale(${interpolate(slam2, [0, 1], [1.9, 1])})`,
              }}
            >
              <div
                style={{
                  fontFamily: 'Fixel Display, sans-serif',
                  fontWeight: 800,
                  fontSize: 56,
                  color: C.green,
                  letterSpacing: '0.02em',
                }}
              >
                −5 КГ І…
              </div>
              <div
                style={{
                  fontFamily: 'Fixel Display, sans-serif',
                  fontWeight: 800,
                  fontSize: 146,
                  lineHeight: 0.9,
                  letterSpacing: '-0.03em',
                  color: C.red,
                  textShadow: '0 0 70px rgba(255,72,56,0.8)',
                }}
              >
                ВИЛІТ.
              </div>
            </div>
          </AbsoluteFill>
        ) : null}

        {crtClosing && whiteFlash > 0 ? (
          <AbsoluteFill style={{ backgroundColor: '#FFFFFF', opacity: whiteFlash, pointerEvents: 'none' }} />
        ) : null}
      </AbsoluteFill>

      {/* Світлова крапка після CRT-вимкнення + титр у повній тиші */}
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
          <div
            style={{
              fontFamily: 'Fixel Text, sans-serif',
              fontWeight: 600,
              fontSize: 40,
              lineHeight: 1.25,
              textAlign: 'center',
              color: C.ink100,
              letterSpacing: '0.01em',
            }}
          >
            На ТБ мене більше
            <br />
            <span style={{ color: C.shirt }}>не покажуть.</span>
          </div>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// АКТ 2 (154f): Гра 2.0 4-кат монтаж — Боси, Неонові ворота, Залізна воля, Потяг-Буфет + Перки
const SceneHyperChase: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const introZoom = interpolate(frame, [0, 12], [0.42, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const impact2Zoom = frame >= 34 && frame < 44 ? interpolate(frame, [34, 44], [0.36, 0], { extrapolateRight: 'clamp' }) : 0;
  const impact3Zoom = frame >= 84 && frame < 94 ? interpolate(frame, [84, 94], [0.38, 0], { extrapolateRight: 'clamp' }) : 0;
  const impact4Zoom = frame >= 122 && frame < 132 ? interpolate(frame, [122, 132], [0.32, 0], { extrapolateRight: 'clamp' }) : 0;
  const beatHit = frame % 13 < 3 ? 6.5 : 1.5;

  const t1 = spring({ frame: Math.max(0, frame - 2), fps, config: { damping: 14, stiffness: 260 } });
  const t2 = spring({ frame: Math.max(0, frame - 34), fps, config: { damping: 13, stiffness: 260 } });
  const t3 = spring({ frame: Math.max(0, frame - 84), fps, config: { damping: 12, stiffness: 250 } });
  const t4 = spring({ frame: Math.max(0, frame - 122), fps, config: { damping: 14, stiffness: 240 } });

  const flareInt =
    frame < 16
      ? interpolate(frame, [0, 4, 16], [1.0, 0.85, 0], { extrapolateRight: 'clamp' })
      : frame >= 83 && frame < 102
        ? interpolate(frame, [83, 88, 102], [0, 0.95, 0], { extrapolateRight: 'clamp' })
        : 0;

  const bossHpPct = interpolate(frame, [44, 72], [1, 0.35], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      {/* Свіжі 4-кат 3D-кадри Графіки 2.0 з ep11-action-hyper.mp4 (210f) */}
      <Sequence from={0} durationInFrames={34}>
        <Video
          src={staticFile('clips/ep11-action-hyper.mp4')}
          trimBefore={0}
          playbackRate={1.35}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[
            ...(introZoom > 0 ? [zoomBlur({ amount: introZoom, center: [0.5, 0.45], samples: 16 })] : []),
            chromaticAberration({ amount: beatHit }),
            vignette({ amount: 0.42, radius: 0.62, feather: 0.45 }),
          ]}
        />
      </Sequence>
      <Sequence from={34} durationInFrames={50}>
        <Video
          src={staticFile('clips/ep11-action-hyper.mp4')}
          trimBefore={50}
          playbackRate={1.15}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[
            ...(impact2Zoom > 0 ? [zoomBlur({ amount: impact2Zoom, center: [0.5, 0.45], samples: 14 })] : []),
            chromaticAberration({ amount: beatHit }),
            vignette({ amount: 0.38, radius: 0.64, feather: 0.45 }),
          ]}
        />
      </Sequence>
      <Sequence from={84} durationInFrames={38}>
        <Video
          src={staticFile('clips/ep11-action-hyper.mp4')}
          trimBefore={110}
          playbackRate={1.25}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[
            ...(impact3Zoom > 0 ? [zoomBlur({ amount: impact3Zoom, center: [0.5, 0.55], samples: 14 })] : []),
            chromaticAberration({ amount: beatHit + 3 }),
            vignette({ amount: 0.36, radius: 0.65, feather: 0.45 }),
          ]}
        />
      </Sequence>
      <Sequence from={122} durationInFrames={32}>
        <Video
          src={staticFile('clips/ep11-action-hyper.mp4')}
          trimBefore={160}
          playbackRate={1.45}
          muted
          objectFit="cover"
          style={{ width: '100%', height: '100%' }}
          effects={[
            ...(impact4Zoom > 0 ? [zoomBlur({ amount: impact4Zoom, center: [0.5, 0.48], samples: 14 })] : []),
            chromaticAberration({ amount: beatHit + 1.5 }),
            vignette({ amount: 0.4, radius: 0.64, feather: 0.45 }),
          ]}
        />
      </Sequence>

      {/* Кінематографічний градієнт для 100% читабельності */}
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(4,7,17,0.78) 0%, rgba(4,7,17,0.0) 28%, rgba(4,7,17,0.0) 64%, rgba(4,7,17,0.88) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Анаморфний спалах фари */}
      <AnamorphicFlare intensity={flareInt} top={frame < 20 ? 960 : 520} />

      {/* CUT 1 (0..34f): З ШОУ ЗНЯЛИ. З КОЛІЇ — НІ! */}
      {frame < 34 ? (
        <div style={{ position: 'absolute', top: 195, left: SAFE.left, right: SAFE.right }}>
          <div
            style={{
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 88,
              lineHeight: 0.94,
              letterSpacing: '-0.03em',
              color: C.ink100,
              textShadow: '0 14px 40px rgba(0,0,0,0.95)',
              transform: `translateX(${interpolate(t1, [0, 1], [-80, 0])}px)`,
              opacity: interpolate(t1, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
            }}
          >
            З ШОУ <span style={{ color: C.red }}>ЗНЯЛИ.</span>
            <br />
            <span style={{ color: C.shirt }}>З КОЛІЇ — НІ!</span>
          </div>
        </div>
      ) : null}

      {/* CUT 2 (34..84f): БОС-РАУНД 2.0 + НЕОНОВІ ВОРОТА АНТИБОНУСУ */}
      {frame >= 34 && frame < 84 ? (
        <div style={{ position: 'absolute', top: 184, left: SAFE.left, right: SAFE.right, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* In-video Boss HP UI */}
          <div
            style={{
              padding: '12px 18px',
              borderRadius: 18,
              backgroundColor: 'rgba(14, 18, 36, 0.88)',
              border: `2px solid ${C.red}`,
              boxShadow: '0 12px 34px rgba(0,0,0,0.7)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 19, letterSpacing: '0.12em', color: C.red }}>
                БОС-РАУНД · ГРА 2.0
              </span>
              <span style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 22, color: C.shirt }}>
                СУДДЯ АНТИБОНУСУ
              </span>
            </div>
            <div style={{ height: 10, borderRadius: 999, backgroundColor: '#141c38', overflow: 'hidden' }}>
              <div style={{ width: `${bossHpPct * 100}%`, height: '100%', background: `linear-gradient(90deg, ${C.red}, ${C.shirt})` }} />
            </div>
          </div>

          <div
            style={{
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 82,
              lineHeight: 0.94,
              letterSpacing: '-0.03em',
              color: C.ink100,
              textShadow: '0 14px 44px rgba(0,0,0,0.96)',
              transform: `scale(${interpolate(t2, [0, 1], [1.35, 1])})`,
              transformOrigin: 'left center',
            }}
          >
            ЗЛАМАЙ
            <br />
            <span style={{ color: C.green, textShadow: '0 0 42px rgba(53,224,139,0.65)' }}>АНТИБОНУС!</span>
          </div>
        </div>
      ) : null}

      {/* CUT 3 (84..122f): ЗАЛІЗНА ВОЛЯ + ВІДБИВ! ×2 */}
      {frame >= 84 && frame < 122 ? (
        <div style={{ position: 'absolute', top: 194, left: SAFE.left, right: SAFE.right, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ alignSelf: 'flex-start', padding: '10px 20px', borderRadius: 999, backgroundColor: 'rgba(0, 245, 212, 0.16)', border: '2px solid #00F5D4', fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 28, color: '#00F5D4', boxShadow: '0 0 30px rgba(0,245,212,0.45)' }}>
            ВІДБИВ! ×2 · СЛІПИЙ ПЕРЕГІН
          </div>
          <div
            style={{
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 94,
              lineHeight: 0.92,
              letterSpacing: '-0.03em',
              color: C.shirt,
              textShadow: '0 0 54px rgba(255,210,63,0.65), 0 12px 36px rgba(0,0,0,0.95)',
              transform: `scale(${interpolate(t3, [0, 1], [1.45, 1])})`,
              transformOrigin: 'left center',
            }}
          >
            ЗАЛІЗНА
            <br />
            ВОЛЯ 2.0
          </div>
        </div>
      ) : null}

      {/* CUT 4 (122..154f): ПОТЯГ-БУФЕТ + РОГАЛІК-ПЕРКИ */}
      {frame >= 122 ? (
        <div style={{ position: 'absolute', top: 190, left: SAFE.left, right: SAFE.right, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 78,
              lineHeight: 0.96,
              letterSpacing: '-0.025em',
              color: C.ink100,
              textShadow: '0 12px 36px rgba(0,0,0,0.95)',
              transform: `translateY(${interpolate(t4, [0, 1], [44, 0])}px)`,
            }}
          >
            3 БОСИ · <span style={{ color: C.shirt }}>ПЕРКИ · СКІНИ</span>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {['⚡ Подвійний стрибок', '🏋️ Турбо-гантеля'].map((lbl) => (
              <span
                key={lbl}
                style={{
                  padding: '10px 18px',
                  borderRadius: 14,
                  backgroundColor: 'rgba(10, 18, 40, 0.9)',
                  border: `1.5px solid ${C.shirt}`,
                  fontFamily: 'Fixel Text, sans-serif',
                  fontWeight: 600,
                  fontSize: 24,
                  color: C.ink100,
                }}
              >
                {lbl}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Рухомий бегущий рядок у безпечній зоні внизу */}
      <div
        style={{
          position: 'absolute',
          bottom: 344,
          left: 0,
          right: 0,
          height: 58,
          backgroundColor: 'rgba(255, 210, 63, 0.95)',
          display: 'flex',
          alignItems: 'center',
          overflow: 'hidden',
          boxShadow: '0 10px 34px rgba(0,0,0,0.75)',
        }}
      >
        <div
          style={{
            whiteSpace: 'nowrap',
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 26,
            letterSpacing: '0.06em',
            color: C.night950,
            transform: `translateX(${-frame * 9}px)`,
          }}
        >
          НОВА ГРА 2.0 · 3 БОСИ · ПЕРКИ · ЗАЛІЗНА ВОЛЯ · ФІНАЛ 3 СІЧНЯ · НОВА ГРА 2.0 · 3 БОСИ · ПЕРКИ ·
        </div>
      </div>

      {frame < 16 || (frame >= 83 && frame < 99) ? (
        <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: 0.8 }}>
          <Solid
            width={1080}
            height={1920}
            color="transparent"
            effects={[lightLeak({ seed: frame >= 83 ? 7 : 2, hueShift: 18, progress: ((frame >= 83 ? frame - 83 : frame) % 16) / 15 })]}
          />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

// АКТ 3 (126f): Едіторіал «Темний перегін» + живий запис сайту ep11-site-live.mp4
const SceneDarkStretch: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 16, stiffness: 190 } });
  const dashDraw = interpolate(frame, [14, 72], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const qPop = spring({ frame: Math.max(0, frame - 64), fps, config: { damping: 12, stiffness: 220 } });
  const phoneY = interpolate(spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 15, stiffness: 160 } }), [0, 1], [120, 0]);
  const rotY = interpolate(frame, [0, 126], [-10, 6]);
  const shineP = interpolate(frame, [42, 92], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 34%, #1A2F72 0%, ${C.night900} 46%, ${C.night950} 86%)` }}>
      {/* Перспективна архітектурна сітка */}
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
          transform: `translateY(${interpolate(headerIn, [0, 1], [36, 0])}px)`,
        }}
      >
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 25, letterSpacing: '0.16em', color: C.sodium, textTransform: 'uppercase' }}>
          3 ТИЖНІ ПОВНОЇ ТИШІ
        </div>
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 78, lineHeight: 0.96, color: C.ink100, marginTop: 8 }}>
          ТЕМНИЙ
          <span style={{ color: C.shirt }}> ПЕРЕГІН</span>
        </div>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 400, fontSize: 30, color: C.ink300, marginTop: 10 }}>
          Вгадай мою вагу на фіналі 3 січня
        </div>
      </div>

      {/* Світлова крива 190 -> 145 -> ? кг */}
      <div
        style={{
          position: 'absolute',
          top: 446,
          left: SAFE.left,
          right: SAFE.right,
          padding: '22px 24px 16px',
          borderRadius: 24,
          backgroundColor: 'rgba(5, 9, 20, 0.85)',
          border: '1.5px solid rgba(255, 210, 63, 0.38)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
        }}
      >
        <svg viewBox="0 0 820 210" style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
          <rect x="520" y="10" width="260" height="158" rx="14" fill="rgba(255,210,63,0.08)" />
          <line x1="32" y1="168" x2="788" y2="168" stroke={C.night700} strokeWidth="2" />
          <polyline points="42,36 205,74 365,100 520,118" fill="none" stroke={C.shirt} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="520" y1="118" x2="755" y2="152" stroke={C.shirt} strokeWidth="5" strokeDasharray="14 11" strokeDashoffset={dashDraw * 250} />
          <circle cx="520" cy="118" r="9" fill={C.shirt} />
          <text x="520" y="92" textAnchor="middle" fill={C.ink100} fontFamily="Fixel Display, sans-serif" fontWeight="800" fontSize="24">
            145 кг
          </text>
          <g transform={`translate(755, 152) scale(${qPop})`}>
            <circle cx="0" cy="0" r="13" fill={C.night900} stroke={C.shirt} strokeWidth="5" strokeDasharray="6 4" />
            <text x="-8" y="-22" textAnchor="end" fill={C.shirt} fontFamily="Fixel Display, sans-serif" fontWeight="800" fontSize="34">
              ? кг
            </text>
          </g>
          <text x="42" y="196" textAnchor="middle" fill={C.ink500} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">
            190
          </text>
          <text x="520" y="196" textAnchor="middle" fill={C.ink300} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">
            11 ЕФІР
          </text>
          <text x="755" y="196" textAnchor="middle" fill={C.shirt} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="21">
            3.01
          </text>
        </svg>
      </div>

      {/* Свіжий запис реального сайту ep11-site-live.mp4 зі скляним відблиском */}
      <div
        style={{
          position: 'absolute',
          top: 760,
          left: '50%',
          transform: `translate(-50%, ${phoneY}px) perspective(1300px) rotateY(${rotY}deg) rotateX(4deg)`,
          width: 446,
          height: 830,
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
            playbackRate={0.95}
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

// АКТ 4 (126f): Колективний івент «Народні −5 000 кг» + РЕАЛЬНА золота картка для сторіс із shine()
const SceneEventStoryCard: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const countKg = Math.round(interpolate(frame, [6, 72], [1200, 5000], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) }));
  const barW = interpolate(frame, [6, 72], [0.24, 1.0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });

  const cardSpring = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 14, stiffness: 170 } });
  const cardRotY = interpolate(frame, [0, 126], [-16, 6]);
  const shineProg = interpolate(frame, [26, 78], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/ep11-action-hyper.mp4')}
        trimBefore={112}
        playbackRate={0.95}
        muted
        objectFit="cover"
        style={{ width: '100%', height: '100%' }}
        effects={[
          colorCorrection({ exposure: -0.35, contrast: 1.25, saturation: 0.65 }),
          vignette({ amount: 0.55, radius: 0.6, feather: 0.45 }),
        ]}
      />
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(4,7,17,0.88) 0%, rgba(4,7,17,0.52) 45%, rgba(4,7,17,0.92) 100%)' }} />

      {/* Верхній блок мети */}
      <div style={{ position: 'absolute', top: 174, left: SAFE.left, right: SAFE.right }}>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 24, letterSpacing: '0.14em', color: C.sodium, textTransform: 'uppercase' }}>
          ІВЕНТ ДО 20.12 · ПРОТИ АНТИБОНУСУ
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

      {/* Справжня 1080×1920 картка зі золотим штампом «★ ПРОТИ АНТИБОНУСУ ★» у 3D-рамці */}
      <div
        style={{
          position: 'absolute',
          top: 400,
          left: '50%',
          width: 472,
          height: 840,
          borderRadius: 34,
          overflow: 'hidden',
          border: `3px solid ${C.shirt}`,
          boxShadow: '0 36px 96px rgba(0,0,0,0.92), 0 0 70px rgba(255,210,63,0.28)',
          transform: `translateX(-50%) scale(${interpolate(cardSpring, [0, 1], [0.76, 1])}) perspective(1100px) rotateY(${cardRotY}deg)`,
          opacity: interpolate(cardSpring, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
        }}
      >
        <Img
          src={staticFile('clips/ep11-story-card.png')}
          style={{ width: '100%', height: '100%' }}
          effects={[shine({ progress: shineProg, angle: -25 })]}
        />
      </div>

      {/* Нижній блок призів у safe-zone */}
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
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 34, color: C.shirt, textShadow: '0 4px 18px #000' }}>
          ★ СКИНЬ −45+ КГ → ЗОЛОТИЙ ШТАМП ★
        </div>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 27, color: C.ink100, textShadow: '0 4px 18px #000' }}>
          ТОП-3 «РЕЙСУ ДНЯ» → В STORIES КИРИЛА
        </div>
      </div>
    </AbsoluteFill>
  );
};

// АКТ 5 (128f): Горизонт рейсу + KYRYLO.SITE + Інтерактивне голосування-байт
const SceneHorizonPoll: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const lockup = spring({ frame, fps, config: { damping: 14, stiffness: 185 } });
  const pulse = 1 + Math.sin(frame * 0.25) * 0.025;
  const pollSpring = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 15, stiffness: 190 } });
  const barNo = interpolate(frame, [26, 56], [0, 0.84], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });
  const barYes = interpolate(frame, [26, 56], [0, 0.16], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 38%, #203A86 0%, ${C.night900} 46%, ${C.night950} 86%)` }}>
      {/* Горизонт колії, що мчить у світло фари */}
      <svg viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, opacity: 0.34 }}>
        <line x1="540" y1="680" x2="-80" y2="1920" stroke={C.shirt} strokeWidth="5" />
        <line x1="540" y1="680" x2="1160" y2="1920" stroke={C.shirt} strokeWidth="5" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const t = (i / 7 + frame * 0.016) % 1;
          const y = 700 + t * t * 1200;
          const hw = 24 + t * t * 580;
          return <line key={i} x1={540 - hw} y1={y} x2={540 + hw} y2={y} stroke={C.shirt} strokeWidth={2 + t * 5} opacity={t} />;
        })}
      </svg>

      <AnamorphicFlare intensity={interpolate(frame, [0, 16], [0.95, 0.28], { extrapolateRight: 'clamp' })} top={680} />

      {/* Головний домен і заклик */}
      <div
        style={{
          position: 'absolute',
          top: 230,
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
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 25, letterSpacing: '0.18em', color: C.ink300, textTransform: 'uppercase' }}>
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

        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 30, color: C.ink100 }}>
          Гра 2.0 з босами · Прогноз · Темний перегін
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

      {/* Інтерактивний байт-опитування під зону коментарів */}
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

        {/* Опція 1 */}
        <div style={{ position: 'relative', height: 64, borderRadius: 14, backgroundColor: '#121A36', overflow: 'hidden', border: '1px solid rgba(53,224,139,0.4)' }}>
          <div style={{ position: 'absolute', inset: 0, width: `${barNo * 100}%`, background: 'linear-gradient(90deg, rgba(53,224,139,0.35), rgba(255,210,63,0.3))' }} />
          <div style={{ position: 'relative', height: '100%', padding: '0 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 25, color: C.ink100 }}>
            <span>НІ, МАВ ЙТИ ДАЛІ 🔥</span>
            <span style={{ color: C.green, fontFamily: 'Fixel Display, sans-serif', fontWeight: 800 }}>{Math.round(barNo * 100)}%</span>
          </div>
        </div>

        {/* Опція 2 */}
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
        {/* 1. Weigh-in & CRT TV Kill (124f) */}
        <TransitionSeries.Sequence durationInFrames={124}>
          <SceneBroadcastKill />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 8 })} />

        {/* 2. Game 2.0 Bosses, Gates & Iron Will (154f) */}
        <TransitionSeries.Sequence durationInFrames={154}>
          <SceneHyperChase />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-right' })}
          timing={springTiming({ durationInFrames: 10, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 3. Темний перегін + live site (114f) */}
        <TransitionSeries.Sequence durationInFrames={114}>
          <SceneDarkStretch />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-bottom' })}
          timing={springTiming({ durationInFrames: 10, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 4. Collective Event + Real 2.0 Story Card (122f) */}
        <TransitionSeries.Sequence durationInFrames={122}>
          <SceneEventStoryCard />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 10 })} />

        {/* 5. Cinema Horizon + Live Debate Poll (124f) -> Total = 638 - 38 = 600f */}
        <TransitionSeries.Sequence durationInFrames={124}>
          <SceneHorizonPoll />
        </TransitionSeries.Sequence>
      </TransitionSeries>

      <FilmGrain />
    </AbsoluteFill>
  );
};
