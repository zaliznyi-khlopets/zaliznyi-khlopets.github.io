import React from 'react';
import {
  AbsoluteFill,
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
import { vignette } from '@remotion/effects/vignette';
import { lightLeak } from '@remotion/effects/light-leak';
import { chromaticAberration } from '@remotion/effects/chromatic-aberration';

const C = {
  night950: '#050914',
  night900: '#0A1228',
  night800: '#111C3D',
  night700: '#1B2A57',
  ink100: '#EEF1FA',
  ink300: '#AEB7D6',
  ink500: '#7D8AB4',
  shirt: '#FFD23F',
  sodium: '#FF9F43',
  green: '#35E08B',
  red: '#FF5544',
  flapInk: '#F5EDD6',
};

const FONT_CSS = `
@font-face { font-family: 'Fixel Display'; src: url('${staticFile('fonts/FixelDisplay-ExtraBold.woff2')}') format('woff2'); font-weight: 800; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-Regular.woff2')}') format('woff2'); font-weight: 400; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-SemiBold.woff2')}') format('woff2'); font-weight: 600; }
`;

const SAFE_X = { left: 64, right: 116 };

const MaskedTitle: React.FC<{
  kicker?: string;
  lines: string[];
  sub?: string;
  accent?: string;
  align?: 'top' | 'bottom';
  size?: number;
  topOffset?: number;
  bottomOffset?: number;
}> = ({
  kicker,
  lines,
  sub,
  accent = C.shirt,
  align = 'top',
  size = 74,
  topOffset = 180,
  bottomOffset = 342,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const kSpring = spring({ frame, fps, config: { damping: 16, stiffness: 210 } });

  const pos: React.CSSProperties =
    align === 'top'
      ? { top: topOffset, left: SAFE_X.left, right: SAFE_X.right }
      : { bottom: bottomOffset, left: SAFE_X.left, right: SAFE_X.right };

  return (
    <div style={{ position: 'absolute', ...pos, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {kicker ? (
        <div
          style={{
            alignSelf: 'flex-start',
            padding: '10px 20px',
            borderRadius: 999,
            backgroundColor: 'rgba(5, 9, 20, 0.88)',
            border: `2px solid ${accent}`,
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 23,
            letterSpacing: '0.13em',
            textTransform: 'uppercase',
            color: accent,
            boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
            opacity: interpolate(kSpring, [0, 1], [0, 1]),
            translate: `0 ${interpolate(kSpring, [0, 1], [24, 0])}px`,
          }}
        >
          {kicker}
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {lines.map((line, idx) => {
          const s = spring({ frame: Math.max(0, frame - idx * 4 - 2), fps, config: { damping: 15, stiffness: 220 } });
          const ty = interpolate(s, [0, 1], [118, 0]);
          const op = interpolate(s, [0, 0.35], [0, 1], { extrapolateRight: 'clamp' });
          return (
            <div key={idx} style={{ overflow: 'hidden', paddingTop: 18, marginTop: -12, paddingBottom: 6 }}>
              <div
                style={{
                  fontFamily: 'Fixel Display, sans-serif',
                  fontWeight: 800,
                  fontSize: size,
                  lineHeight: 1.0,
                  letterSpacing: '-0.025em',
                  color: idx === 1 && lines.length > 1 ? accent : C.ink100,
                  textShadow: '0 10px 34px rgba(5,9,20,0.95), 0 3px 10px rgba(0,0,0,0.95)',
                  transform: `translateY(${ty}px)`,
                  opacity: op,
                }}
              >
                {line}
              </div>
            </div>
          );
        })}
      </div>

      {sub ? (
        <div
          style={{
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 30,
            lineHeight: 1.24,
            color: C.ink300,
            textShadow: '0 4px 18px rgba(5,9,20,0.96)',
            opacity: interpolate(frame, [6, 16], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
          }}
        >
          {sub}
        </div>
      ) : null}
    </div>
  );
};

const StudioFilmOverlay: React.FC = () => (
  <AbsoluteFill style={{ pointerEvents: 'none' }}>
    <AbsoluteFill
      style={{
        background:
          'linear-gradient(180deg, rgba(5,9,20,0.74) 0%, rgba(5,9,20,0) 26%, rgba(5,9,20,0) 68%, rgba(5,9,20,0.84) 100%)',
      }}
    />
    <AbsoluteFill style={{ boxShadow: 'inset 0 0 180px rgba(2,4,10,0.72)' }} />
  </AbsoluteFill>
);

// 1. Shock Hook (104f): 150 -> 145 кг (-5 кг), а на 40-му кадрі — штамп «АНТИБОНУС · ВИБУВ»
const SceneShockHook: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const steps = ['150,0', '148,4', '146,8', '145,0'];
  const idx = Math.min(
    steps.length - 1,
    Math.floor(interpolate(frame, [6, 24], [0, steps.length - 0.01], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })),
  );
  const val = steps[idx];
  const greenS = spring({ frame: Math.max(0, frame - 22), fps, config: { damping: 14, stiffness: 220 } });

  const hit = frame >= 40;
  const stampS = spring({ frame: Math.max(0, frame - 40), fps, config: { damping: 12, stiffness: 270 } });
  const shakeX = frame >= 40 && frame < 50 ? Math.sin(frame * 3.1) * (50 - frame) * 1.6 : 0;
  const shakeY = frame >= 40 && frame < 50 ? Math.cos(frame * 3.7) * (50 - frame) * 1.3 : 0;
  const flashOp = interpolate(frame, [40, 48], [0.78, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950, transform: `translate(${shakeX}px, ${shakeY}px)` }}>
      <Video
        src={staticFile('clips/cutscene-hook.mp4')}
        trimBefore={12}
        muted
        effects={[
          chromaticAberration({ amount: hit ? 6 : 1 }),
          vignette({ amount: hit ? 0.54 : 0.4, radius: 0.62, feather: 0.45 }),
        ]}
        style={{ width: '100%', height: '100%', objectFit: 'cover', filter: hit ? 'saturate(0.35) contrast(1.18)' : undefined }}
      />
      <StudioFilmOverlay />

      <div
        style={{
          position: 'absolute',
          top: 176,
          left: SAFE_X.left,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 12,
          padding: '10px 20px',
          borderRadius: 999,
          backgroundColor: 'rgba(5,9,20,0.88)',
          border: `1.5px solid ${hit ? C.red : 'rgba(255,210,63,0.45)'}`,
          fontFamily: 'Fixel Text, sans-serif',
          fontWeight: 600,
          fontSize: 23,
          letterSpacing: '0.13em',
          color: hit ? C.red : C.shirt,
          textTransform: 'uppercase',
        }}
      >
        <span style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: hit ? C.red : C.shirt }} />
        ЕФІР 11 · ЗВАЖУВАННЯ
      </div>

      {/* Вокзальне табло 150 -> 145 */}
      <div
        style={{
          position: 'absolute',
          top: 292,
          left: SAFE_X.left,
          right: SAFE_X.right,
          padding: '28px 26px',
          borderRadius: 28,
          background: 'linear-gradient(165deg, rgba(16,25,54,0.92), rgba(7,12,28,0.95))',
          border: `2px solid ${hit ? 'rgba(255,85,68,0.6)' : 'rgba(255,210,63,0.42)'}`,
          boxShadow: '0 28px 64px rgba(0,0,0,0.85)',
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 22, letterSpacing: '0.12em', color: C.ink300, textTransform: 'uppercase' }}>
            Лозова → Фінал
          </span>
          <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 24, color: C.green }}>
            −45,0 кг усього
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 10 }}>
          {val.split('').map((ch, i) => (
            <div
              key={i}
              style={{
                width: ch === ',' ? 44 : 102,
                height: 140,
                borderRadius: 12,
                background: 'linear-gradient(#1f2436 0 49%, #090b12 51%)',
                border: '1px solid rgba(255,255,255,0.1)',
                boxShadow: '0 10px 24px rgba(0,0,0,0.65)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                fontFamily: 'Fixel Display, sans-serif',
                fontWeight: 800,
                fontSize: 100,
                color: C.flapInk,
              }}
            >
              {ch}
              <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 3, backgroundColor: '#000' }} />
            </div>
          ))}
          <span style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 40, color: C.ink300, paddingBottom: 16 }}>кг</span>
        </div>

        <div
          style={{
            alignSelf: 'center',
            padding: '12px 26px',
            borderRadius: 999,
            backgroundColor: 'rgba(53,224,139,0.16)',
            border: `2px solid ${C.green}`,
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 28,
            color: C.green,
            transform: `scale(${greenS})`,
          }}
        >
          −5 КГ ЗА ТИЖДЕНЬ
        </div>
      </div>

      {/* Червоний штамп «АНТИБОНУС · ВИБУВ» */}
      {hit ? (
        <div
          style={{
            position: 'absolute',
            top: 760,
            left: SAFE_X.left,
            right: SAFE_X.right,
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              padding: '22px 34px',
              border: `6px solid ${C.red}`,
              outline: `2.5px solid ${C.red}`,
              outlineOffset: -12,
              borderRadius: 22,
              backgroundColor: 'rgba(5,9,20,0.94)',
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 54,
              letterSpacing: '0.03em',
              color: C.red,
              textAlign: 'center',
              transform: `rotate(-6deg) scale(${interpolate(stampS, [0, 1], [1.9, 1])})`,
              opacity: interpolate(stampS, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              boxShadow: '0 24px 60px rgba(0,0,0,0.88)',
            }}
          >
            АНТИБОНУС · ВИБУВ
          </div>
        </div>
      ) : null}

      <MaskedTitle
        lines={['СКИНУВ 5 КГ', 'І ВІДПРАВИЛИ ДОДОМУ']}
        accent={hit ? C.red : C.shirt}
        align="bottom"
        size={64}
      />

      {flashOp > 0 ? <AbsoluteFill style={{ backgroundColor: '#ff5544', opacity: flashOp, pointerEvents: 'none' }} /> : null}
    </AbsoluteFill>
  );
};

// 2. Turnaround + Train Drop (126f): З шоу зняли. З колії — ні.
const SceneTurnaround: React.FC = () => {
  const frame = useCurrentFrame();
  const isAction = frame >= 56;
  const cutFlash = interpolate(frame, [54, 57, 63], [0, 0.85, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const zoom = isAction ? interpolate(frame, [56, 65, 126], [1.14, 1.02, 1.06], { extrapolateRight: 'clamp' }) : 1.03;

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      {!isAction ? (
        <Video
          src={staticFile('clips/morph-tarpan.mp4')}
          trimBefore={68}
          muted
          effects={[chromaticAberration({ amount: 4 }), vignette({ amount: 0.4, radius: 0.65, feather: 0.42 })]}
          style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})` }}
        />
      ) : (
        <Video
          src={staticFile('clips/action-cinema.mp4')}
          trimBefore={0}
          muted
          effects={[vignette({ amount: 0.38, radius: 0.66, feather: 0.45 })]}
          style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})` }}
        />
      )}
      <StudioFilmOverlay />

      <MaskedTitle
        kicker="Домашній рейс до 3 січня"
        lines={['З ШОУ ЗНЯЛИ.', 'З КОЛІЇ — НІ.']}
        sub="Тепер тренуюсь удома сам на сам"
        accent={C.shirt}
        align="top"
        size={78}
      />

      {cutFlash > 0 ? <AbsoluteFill style={{ backgroundColor: '#fff5d6', opacity: cutFlash, pointerEvents: 'none' }} /> : null}
    </AbsoluteFill>
  );
};

// 3. Темний перегін + прогноз 3 січня (144f)
const SceneDarkStretchForecast: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cardPop = spring({ frame, fps, config: { damping: 16, stiffness: 170 } });
  const dashDraw = interpolate(frame, [16, 78], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const qPop = spring({ frame: Math.max(0, frame - 66), fps, config: { damping: 12, stiffness: 210 } });
  const rotY = interpolate(frame, [0, 144], [-7, 6]);

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 42%, #1d3272 0%, ${C.night900} 48%, ${C.night950} 86%)` }}>
      <MaskedTitle
        kicker="Інтрига 3 тижнів тиші"
        lines={['ДО ФІНАЛУ', 'БЕЗ КАМЕР']}
        sub="Вгадай мою вагу на фіналі 3 січня"
        accent={C.shirt}
        align="top"
        size={74}
        topOffset={172}
      />

      {/* Міні-графік «Темний перегін» */}
      <div
        style={{
          position: 'absolute',
          top: 500,
          left: SAFE_X.left,
          right: SAFE_X.right,
          padding: '22px 24px',
          borderRadius: 24,
          backgroundColor: 'rgba(10,18,40,0.92)',
          border: '2px solid rgba(255,210,63,0.4)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
          transform: `translateY(${interpolate(cardPop, [0, 1], [50, 0])}px)`,
          opacity: interpolate(cardPop, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
          <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 22, color: C.ink300, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            Темний перегін
          </span>
          <span style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 24, color: C.shirt }}>
            145 кг → ? кг
          </span>
        </div>

        <svg viewBox="0 0 820 220" style={{ width: '100%', height: 'auto', overflow: 'visible' }}>
          <rect x="540" y="16" width="240" height="168" rx="12" fill="rgba(255,210,63,0.08)" />
          <line x1="30" y1="184" x2="780" y2="184" stroke={C.night700} strokeWidth="2" />
          <polyline
            points="40,42 210,82 380,108 540,126"
            fill="none"
            stroke={C.shirt}
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1="540"
            y1="126"
            x2="755"
            y2="164"
            stroke={C.shirt}
            strokeWidth="5"
            strokeDasharray="14 12"
            strokeDashoffset={dashDraw * 240}
          />
          <circle cx="540" cy="126" r="10" fill={C.shirt} />
          <text x="540" y="102" textAnchor="middle" fill={C.ink100} fontFamily="Fixel Display, sans-serif" fontWeight="800" fontSize="24">145</text>
          <g transform={`translate(755, 164) scale(${qPop})`}>
            <circle cx="0" cy="0" r="13" fill={C.night900} stroke={C.shirt} strokeWidth="5" strokeDasharray="6 4" />
            <text x="-8" y="-24" textAnchor="end" fill={C.shirt} fontFamily="Fixel Display, sans-serif" fontWeight="800" fontSize="34">? кг</text>
          </g>
          <text x="40" y="212" textAnchor="middle" fill={C.ink500} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="22">190</text>
          <text x="540" y="212" textAnchor="middle" fill={C.ink300} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="22">11 ефір</text>
          <text x="755" y="212" textAnchor="middle" fill={C.shirt} fontFamily="Fixel Text, sans-serif" fontWeight="600" fontSize="22">3.01</text>
        </svg>
      </div>

      {/* Плаваючий 3D-телефон із сайтом */}
      <div
        style={{
          position: 'absolute',
          top: 848,
          left: '50%',
          transform: `translate(-50%, 0) perspective(1200px) rotateY(${rotY}deg) rotateX(4deg)`,
          width: 390,
          height: 740,
          borderRadius: 48,
          padding: 12,
          background: 'linear-gradient(145deg, #273b78, #0e1633)',
          border: `3px solid ${C.shirt}`,
          boxShadow: '0 40px 90px rgba(0,0,0,0.88)',
        }}
      >
        <div style={{ width: '100%', height: '100%', borderRadius: 36, overflow: 'hidden', backgroundColor: C.night950 }}>
          <Video src={staticFile('clips/site.mp4')} trimBefore={0} playbackRate={0.78} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 4. Event «Народні -5 000 кг» + -45 кг золотий штамп (148f)
const SceneEventChallenge: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cardIn = spring({ frame, fps, config: { damping: 16, stiffness: 180 } });
  const barPct = interpolate(frame, [10, 96], [0.18, 0.78], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const displayKg = Math.round(interpolate(frame, [10, 96], [900, 3900], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }));
  const p1 = spring({ frame: Math.max(0, frame - 26), fps, config: { damping: 14, stiffness: 200 } });
  const p2 = spring({ frame: Math.max(0, frame - 42), fps, config: { damping: 14, stiffness: 200 } });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/action-cinema.mp4')}
        trimBefore={25}
        muted
        effects={[vignette({ amount: 0.44, radius: 0.65, feather: 0.45 })]}
        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      />
      <StudioFilmOverlay />

      <MaskedTitle
        kicker="Івент до 20 грудня"
        lines={['НАРОДНІ −5 000 КГ', 'ПРОТИ АНТИБОНУСУ']}
        accent={C.shirt}
        align="top"
        size={68}
        topOffset={178}
      />

      {/* Жива картка івенту */}
      <div
        style={{
          position: 'absolute',
          bottom: 344,
          left: SAFE_X.left,
          right: SAFE_X.right,
          padding: '28px 26px',
          borderRadius: 28,
          background: 'linear-gradient(160deg, rgba(19,28,63,0.94), rgba(7,12,28,0.96))',
          border: `2px solid ${C.sodium}`,
          boxShadow: '0 28px 70px rgba(0,0,0,0.88)',
          transform: `translateY(${interpolate(cardIn, [0, 1], [60, 0])}px)`,
          opacity: interpolate(cardIn, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 52, color: C.green }}>
            −{displayKg.toLocaleString('uk-UA')} кг
          </span>
          <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 26, color: C.ink300 }}>
            із 5 000 кг
          </span>
        </div>

        <div style={{ height: 18, borderRadius: 9, backgroundColor: C.night700, overflow: 'hidden' }}>
          <div
            style={{
              width: `${barPct * 100}%`,
              height: '100%',
              background: `linear-gradient(90deg, ${C.green}, ${C.shirt})`,
              boxShadow: '0 0 20px rgba(53,224,139,0.7)',
            }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 4 }}>
          <div
            style={{
              padding: '14px 18px',
              borderRadius: 16,
              backgroundColor: 'rgba(255,210,63,0.14)',
              border: `2px solid ${C.shirt}`,
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 26,
              color: C.shirt,
              transform: `scale(${p1})`,
            }}
          >
            ★ СКИНЬ −45+ КГ → ЗОЛОТИЙ ШТАМП У СТОРІС
          </div>
          <div
            style={{
              padding: '14px 18px',
              borderRadius: 16,
              backgroundColor: 'rgba(10,18,40,0.9)',
              border: `1.5px solid rgba(53,224,139,0.6)`,
              fontFamily: 'Fixel Text, sans-serif',
              fontWeight: 600,
              fontSize: 26,
              color: C.ink100,
              transform: `scale(${p2})`,
            }}
          >
            ТОП-3 «РЕЙСУ ДНЯ» → ВІДМІТКА В STORIES КИРИЛА
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 5. End-Card CTA + Comment Bait (176f)
const SceneEp11CTA: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cardIn = spring({ frame, fps, config: { damping: 15, stiffness: 170 } });
  const pulse = 1 + Math.sin(frame * 0.24) * 0.028;
  const baitIn = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 15, stiffness: 190 } });

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 42%, #1d3577 0%, ${C.night900} 46%, ${C.night950} 86%)`,
        justifyContent: 'center',
        alignItems: 'center',
        padding: '160px 84px 330px',
      }}
    >
      <svg viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, opacity: 0.2 }}>
        <line x1="540" y1="860" x2="-40" y2="1920" stroke={C.shirt} strokeWidth="4" />
        <line x1="540" y1="860" x2="1120" y2="1920" stroke={C.shirt} strokeWidth="4" />
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const t = (i / 6 + frame * 0.012) % 1;
          const y = 920 + t * t * 980;
          const hw = 40 + t * t * 520;
          return <line key={i} x1={540 - hw} y1={y} x2={540 + hw} y2={y} stroke={C.shirt} strokeWidth={2 + t * 5} opacity={t} />;
        })}
      </svg>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 24,
          transform: `scale(${interpolate(cardIn, [0, 1], [0.88, 1])})`,
          opacity: interpolate(cardIn, [0, 0.35], [0, 1], { extrapolateRight: 'clamp' }),
          zIndex: 2,
        }}
      >
        <div
          style={{
            width: 124,
            height: 124,
            borderRadius: 32,
            backgroundColor: C.night800,
            border: `3px solid ${C.shirt}`,
            boxShadow: '0 0 60px rgba(255,210,63,0.34)',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Img src={staticFile('mark.svg')} style={{ width: 76, height: 76 }} />
        </div>

        <div
          style={{
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 24,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: C.ink300,
          }}
        >
          ДОМАШНІЙ РЕЙС · ФІНАЛ 3 СІЧНЯ
        </div>

        <div
          style={{
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 78,
            lineHeight: 0.96,
            letterSpacing: '-0.02em',
            color: C.ink100,
            textShadow: '0 10px 30px rgba(0,0,0,0.7)',
          }}
        >
          ЗАЛІЗНИЙ
          <br />
          ХЛОПЕЦЬ
        </div>

        <div
          style={{
            padding: '22px 42px',
            borderRadius: 24,
            backgroundColor: C.shirt,
            color: C.night950,
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 38,
            boxShadow: '0 22px 54px rgba(255, 210, 63, 0.38)',
            transform: `scale(${pulse})`,
          }}
        >
          ВГАДАТИ І ЗІГРАТИ
        </div>

        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 42, color: C.shirt }}>
          kyrylo.site
        </div>

        {/* Байт на коментарі */}
        <div
          style={{
            marginTop: 12,
            padding: '22px 26px',
            borderRadius: 22,
            backgroundColor: 'rgba(255, 85, 68, 0.16)',
            border: `2px solid ${C.red}`,
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 32,
            lineHeight: 1.2,
            color: C.ink100,
            transform: `scale(${baitIn})`,
          }}
        >
          −5 КГ І ВИЛІТ ЧЕРЕЗ АНТИБОНУС.
          <br />
          <span style={{ color: C.shirt }}>СПРАВЕДЛИВО ЧИ НІ? 👇</span>
        </div>
      </div>

      {frame < 18 ? (
        <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: interpolate(frame, [0, 17], [0.85, 0], { extrapolateRight: 'clamp' }) }}>
          <LeakOverlay />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

const LeakOverlay: React.FC = () => {
  const frame = useCurrentFrame();
  const { durationInFrames, width, height } = useVideoConfig();
  return (
    <Solid
      width={width}
      height={height}
      color="transparent"
      effects={[
        lightLeak({
          seed: 11,
          hueShift: 22,
          progress: interpolate(frame, [0, durationInFrames - 1], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
        }),
      ]}
    />
  );
};

export const PromoEp11: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <style>{FONT_CSS}</style>

      <TransitionSeries>
        {/* 1. Shock Hook (104f) */}
        <TransitionSeries.Sequence durationInFrames={104}>
          <SceneShockHook />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 8 })} />

        {/* 2. Turnaround + Train Drop (126f) */}
        <TransitionSeries.Sequence durationInFrames={126}>
          <SceneTurnaround />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-right' })}
          timing={springTiming({ durationInFrames: 10, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 3. Темний перегін + прогноз 3 січня (144f) */}
        <TransitionSeries.Sequence durationInFrames={144}>
          <SceneDarkStretchForecast />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-bottom' })}
          timing={springTiming({ durationInFrames: 10, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 4. Event «Народні -5 000 кг» (148f) */}
        <TransitionSeries.Sequence durationInFrames={148}>
          <SceneEventChallenge />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 10 })} />

        {/* 5. CTA + Comment Bait (176f) -> Total: 698 - 38 = 660f */}
        <TransitionSeries.Sequence durationInFrames={176}>
          <SceneEp11CTA />
        </TransitionSeries.Sequence>
      </TransitionSeries>
    </AbsoluteFill>
  );
};
