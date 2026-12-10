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
}> = ({ kicker, lines, sub, accent = C.shirt, align = 'top', size = 76, topOffset = 184 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const kSpring = spring({ frame, fps, config: { damping: 16, stiffness: 210 } });

  const pos: React.CSSProperties =
    align === 'top'
      ? { top: topOffset, left: SAFE_X.left, right: SAFE_X.right }
      : { bottom: 342, left: SAFE_X.left, right: SAFE_X.right };

  return (
    <div style={{ position: 'absolute', ...pos, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {kicker ? (
        <div
          style={{
            alignSelf: 'flex-start',
            padding: '10px 20px',
            borderRadius: 999,
            backgroundColor: 'rgba(5, 9, 20, 0.86)',
            border: `2px solid ${accent}`,
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 24,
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
          'linear-gradient(180deg, rgba(5,9,20,0.72) 0%, rgba(5,9,20,0) 24%, rgba(5,9,20,0) 68%, rgba(5,9,20,0.82) 100%)',
      }}
    />
    <AbsoluteFill
      style={{
        boxShadow: 'inset 0 0 180px rgba(2,4,10,0.72)',
      }}
    />
  </AbsoluteFill>
);

// 1. Cold Open: Нічний буфет 02:47 + промінь ліхтаря
const SceneColdOpen: React.FC = () => {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, 84], [1.0, 1.07]);
  const blink = Math.floor(frame / 10) % 2 === 0;
  const slash = interpolate(frame, [52, 57, 66], [0, 0.72, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/cutscene-hook.mp4')}
        trimBefore={0}
        muted
        effects={[vignette({ amount: 0.45, radius: 0.65, feather: 0.45 })]}
        style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${scale})` }}
      />
      <StudioFilmOverlay />

      <div
        style={{
          position: 'absolute',
          top: 178,
          left: SAFE_X.left,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 12,
          padding: '10px 20px',
          borderRadius: 999,
          backgroundColor: 'rgba(5,9,20,0.84)',
          border: '1px solid rgba(255,255,255,0.18)',
          fontFamily: 'Fixel Text, sans-serif',
          fontWeight: 600,
          fontSize: 24,
          letterSpacing: '0.14em',
          color: C.ink100,
        }}
      >
        <span
          style={{
            width: 12,
            height: 12,
            borderRadius: '50%',
            backgroundColor: C.red,
            opacity: blink ? 1 : 0.3,
            boxShadow: `0 0 12px ${C.red}`,
          }}
        />
        REC · 02:47 · ЛОЗОВА
      </div>

      <MaskedTitle
        lines={['190 КГ.', 'НІЧНИЙ ПЕРЕКУС.']}
        sub="І одна заборонена зупинка…"
        accent={C.shirt}
        align="top"
        size={78}
        topOffset={250}
      />

      {slash > 0 ? <AbsoluteFill style={{ backgroundColor: '#eef6ff', opacity: slash, pointerEvents: 'none' }} /> : null}
    </AbsoluteFill>
  );
};

// 2. Bust & Platform Leap Past Tarpan
const SceneBustLeap: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const stampS = spring({ frame: Math.max(0, frame - 6), fps, config: { damping: 12, stiffness: 260 } });
  const shakeX = frame >= 6 && frame < 14 ? Math.sin(frame * 2.9) * (14 - frame) * 1.4 : 0;
  const shakeY = frame >= 6 && frame < 14 ? Math.cos(frame * 3.4) * (14 - frame) * 1.2 : 0;
  const flashOp = interpolate(frame, [0, 5], [0.82, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950, transform: `translate(${shakeX}px, ${shakeY}px)` }}>
      <Video
        src={staticFile('clips/cutscene-hook.mp4')}
        trimBefore={96}
        playbackRate={1.45}
        muted
        effects={[vignette({ amount: 0.42, radius: 0.65, feather: 0.42 })]}
        style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.04)' }}
      />
      <StudioFilmOverlay />

      <div
        style={{
          position: 'absolute',
          top: 210,
          right: SAFE_X.right,
          padding: '14px 28px',
          border: `5px solid ${C.red}`,
          outline: `2px solid ${C.red}`,
          outlineOffset: -10,
          borderRadius: 18,
          backgroundColor: 'rgba(5,9,20,0.9)',
          fontFamily: 'Fixel Display, sans-serif',
          fontWeight: 800,
          fontSize: 40,
          letterSpacing: '0.04em',
          color: C.red,
          transform: `rotate(-8deg) scale(${interpolate(stampS, [0, 1], [1.9, 1])})`,
          opacity: interpolate(stampS, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
          boxShadow: '0 20px 44px rgba(0,0,0,0.8)',
        }}
      >
        СПАЛИВСЯ ТРЕНЕРУ!
      </div>

      <MaskedTitle kicker="Перон → колії" lines={['ТІКАЙ ПО КОЛІЯХ', 'ДО ФІНАЛУ']} accent={C.shirt} align="bottom" size={72} />
      {flashOp > 0 ? <AbsoluteFill style={{ backgroundColor: '#fff6db', opacity: flashOp, pointerEvents: 'none' }} /> : null}
    </AbsoluteFill>
  );
};

// 3. Front Hero Chase + Split-Flap Weight Mechanic
const SceneSplitFlapChase: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const steps = ['190,0', '182,5', '175,0', '166,5', '158,0', '150,0'];
  const idx = Math.min(
    steps.length - 1,
    Math.floor(interpolate(frame, [10, 56], [0, steps.length - 0.01], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })),
  );
  const val = steps[idx];
  const cardPop = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 16, stiffness: 180 } });
  const b1 = spring({ frame: Math.max(0, frame - 28), fps, config: { damping: 14, stiffness: 210 } });
  const b2 = spring({ frame: Math.max(0, frame - 40), fps, config: { damping: 14, stiffness: 210 } });

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/action-cinema.mp4')}
        trimBefore={0}
        muted
        effects={[vignette({ amount: 0.38, radius: 0.68, feather: 0.45 })]}
        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      />
      <StudioFilmOverlay />

      <MaskedTitle kicker="Правила гри" lines={['ТУТ ВАГА', 'ЗАМІСТЬ ОЧОК']} accent={C.shirt} align="top" size={72} />

      <div
        style={{
          position: 'absolute',
          bottom: 344,
          left: SAFE_X.left,
          right: SAFE_X.right,
          padding: '28px 26px',
          borderRadius: 28,
          background: 'linear-gradient(165deg, rgba(16,25,54,0.88), rgba(7,12,28,0.92))',
          border: '2px solid rgba(255,210,63,0.38)',
          boxShadow: '0 28px 64px rgba(0,0,0,0.82)',
          transform: `translateY(${interpolate(cardPop, [0, 1], [60, 0])}px) scale(${interpolate(cardPop, [0, 1], [0.9, 1])})`,
          opacity: interpolate(cardPop, [0, 0.35], [0, 1], { extrapolateRight: 'clamp' }),
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 22, letterSpacing: '0.12em', color: C.ink300, textTransform: 'uppercase' }}>
            Лозова → Нове життя
          </span>
          <span style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 24, color: C.green }}>
            −40,0 кг
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 10 }}>
          {val.split('').map((ch, i) => (
            <div
              key={i}
              style={{
                width: ch === ',' ? 44 : 96,
                height: 132,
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
                fontSize: 96,
                color: C.flapInk,
              }}
            >
              {ch}
              <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 3, backgroundColor: '#000' }} />
            </div>
          ))}
          <span style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 38, color: C.ink300, paddingBottom: 14 }}>
            кг
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', gap: 16 }}>
          <div
            style={{
              padding: '12px 22px',
              borderRadius: 999,
              backgroundColor: 'rgba(53, 224, 139, 0.16)',
              border: `2px solid ${C.green}`,
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 27,
              color: C.green,
              transform: `scale(${b1})`,
            }}
          >
            БРОКОЛІ −КГ
          </div>
          <div
            style={{
              padding: '12px 22px',
              borderRadius: 999,
              backgroundColor: 'rgba(255, 85, 68, 0.16)',
              border: `2px solid ${C.red}`,
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 27,
              color: C.red,
              transform: `scale(${b2})`,
            }}
          >
            БУРГЕР +КГ
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 4. Rapid Montage: 3D Body Morph (0..64f) -> «Тарпан» Hyperspeed (64..132f)
const SceneMorphAndTarpan: React.FC = () => {
  const frame = useCurrentFrame();
  const isTarpan = frame >= 64;
  const cutFlash = interpolate(frame, [62, 65, 71], [0, 0.9, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const zoomPunch = isTarpan ? interpolate(frame, [64, 72, 132], [1.14, 1.02, 1.06], { extrapolateRight: 'clamp' }) : 1.02;

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      {!isTarpan ? (
        <Video
          src={staticFile('clips/morph-tarpan.mp4')}
          trimBefore={0}
          muted
          effects={[vignette({ amount: 0.35, radius: 0.7, feather: 0.4 })]}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        <Video
          src={staticFile('clips/morph-tarpan.mp4')}
          trimBefore={75}
          muted
          effects={[
            chromaticAberration({ amount: 5 }),
            vignette({ amount: 0.4, radius: 0.65, feather: 0.45 }),
          ]}
          style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoomPunch})` }}
        />
      )}
      <StudioFilmOverlay />

      {!isTarpan ? (
        <MaskedTitle key="morph" kicker="Реальна фізика в 3D" lines={['МОРФ ТІЛА', 'ПРЯМО НА БІГУ']} accent={C.green} align="bottom" size={74} />
      ) : (
        <MaskedTitle key="tarpan" kicker="Гіпершвидкість" lines={['СІДАЙ НА ДАХ', '«ТАРПАНА»']} accent={C.shirt} align="bottom" size={74} />
      )}

      {cutFlash > 0 ? <AbsoluteFill style={{ backgroundColor: '#fff5d6', opacity: cutFlash, pointerEvents: 'none' }} /> : null}
    </AbsoluteFill>
  );
};

// 5. Viral GTA «СПІЙМАВ!» + Squats Twist
const SceneGtaBusted: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const impactFlash = interpolate(frame, [0, 8], [0.92, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const bandFrame = Math.max(0, frame - 13);
  const bandS = spring({ frame: bandFrame, fps, config: { damping: 14, stiffness: 240 } });
  const showBand = frame >= 13;

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <Video
        src={staticFile('clips/gta-busted.mp4')}
        trimBefore={0}
        muted
        effects={[
          chromaticAberration({ amount: showBand ? 6 : 2 }),
          vignette({ amount: 0.56, radius: 0.58, feather: 0.45 }),
        ]}
        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
      />

      {/* Чорні кіно-смуги 2.39:1 */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 112, backgroundColor: '#02040a' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 112, backgroundColor: '#02040a' }} />

      {showBand ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 344,
            padding: '26px 64px',
            background: 'linear-gradient(90deg, rgba(2,4,10,0) 0%, rgba(2,4,10,0.90) 10%, rgba(2,4,10,0.96) 50%, rgba(2,4,10,0.90) 90%, rgba(2,4,10,0) 100%)',
            borderTop: '2px solid rgba(255,255,255,0.14)',
            borderBottom: '2px solid rgba(255,255,255,0.14)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 10,
            transform: `scale(${interpolate(bandS, [0, 1], [1.55, 1])})`,
            opacity: interpolate(bandS, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
          }}
        >
          <div
            style={{
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 96,
              lineHeight: 0.94,
              letterSpacing: '0.06em',
              color: C.red,
              textShadow: '0 6px 32px rgba(255,85,68,0.55), 0 4px 0 #000',
            }}
          >
            СПІЙМАВ!
          </div>
          <div
            style={{
              fontFamily: 'Fixel Text, sans-serif',
              fontWeight: 600,
              fontSize: 30,
              color: C.shirt,
            }}
          >
            З’їв шаурму? +50 присідань на коліях
          </div>
        </div>
      ) : null}

      {impactFlash > 0 ? <AbsoluteFill style={{ backgroundColor: '#fff5e0', opacity: impactFlash, pointerEvents: 'none' }} /> : null}
    </AbsoluteFill>
  );
};

// 6. 3D Floating Phone — Live Site & Final Forecast
const ScenePhoneSite: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 16, stiffness: 160 } });
  const rotY = interpolate(frame, [0, 112], [-9, 7]);
  const phoneY = interpolate(pop, [0, 1], [90, 0]);
  const phoneScale = interpolate(pop, [0, 1], [0.84, 1]);

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 44%, #1e3578 0%, ${C.night900} 48%, ${C.night950} 85%)` }}>
      {/* Світлова колія на фоні */}
      <svg viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, opacity: 0.25 }}>
        <line x1="540" y1="780" x2="80" y2="1920" stroke={C.shirt} strokeWidth="3" />
        <line x1="540" y1="780" x2="1000" y2="1920" stroke={C.shirt} strokeWidth="3" />
      </svg>

      <MaskedTitle kicker="Вже на сайті" lines={['ВГАДАЙ ВАГУ', 'У ФІНАЛІ']} accent={C.shirt} align="top" size={72} />

      <div
        style={{
          position: 'absolute',
          top: 432,
          left: '50%',
          transform: `translate(-50%, ${phoneY}px) perspective(1300px) rotateY(${rotY}deg) rotateX(4deg) scale(${phoneScale})`,
          width: 472,
          height: 1020,
          borderRadius: 56,
          padding: 14,
          background: 'linear-gradient(145deg, #273b78, #0e1633)',
          border: `3px solid ${C.shirt}`,
          boxShadow: '0 46px 100px rgba(0,0,0,0.88), 0 0 70px rgba(255,210,63,0.18)',
        }}
      >
        <div style={{ width: '100%', height: '100%', borderRadius: 42, overflow: 'hidden', backgroundColor: C.night950, position: 'relative' }}>
          <Video src={staticFile('clips/site.mp4')} trimBefore={0} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <div
            style={{
              position: 'absolute',
              top: 14,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 118,
              height: 28,
              borderRadius: 999,
              backgroundColor: '#050914',
            }}
          />
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: 344,
          left: SAFE_X.left,
          right: SAFE_X.right,
          textAlign: 'center',
          fontFamily: 'Fixel Text, sans-serif',
          fontWeight: 600,
          fontSize: 30,
          color: C.shirt,
          textShadow: '0 4px 16px rgba(0,0,0,0.9)',
        }}
      >
        «Рейс дня» · одна траса на всіх
      </div>
    </AbsoluteFill>
  );
};

// 7. Studio End-Card CTA (ZERO «90 кг» spoiler)
const SceneCTA: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cardIn = spring({ frame, fps, config: { damping: 15, stiffness: 170 } });
  const pulse = 1 + Math.sin(frame * 0.24) * 0.028;

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 44%, #1d3577 0%, ${C.night900} 46%, ${C.night950} 86%)`,
        justifyContent: 'center',
        alignItems: 'center',
        padding: '180px 88px 340px',
      }}
    >
      <svg viewBox="0 0 1080 1920" style={{ position: 'absolute', inset: 0, opacity: 0.2 }}>
        <line x1="540" y1="860" x2="-40" y2="1920" stroke={C.shirt} strokeWidth="4" />
        <line x1="540" y1="860" x2="1120" y2="1920" stroke={C.shirt} strokeWidth="4" />
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const t = ((i / 6 + frame * 0.012) % 1);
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
          gap: 28,
          transform: `scale(${interpolate(cardIn, [0, 1], [0.88, 1])})`,
          opacity: interpolate(cardIn, [0, 0.35], [0, 1], { extrapolateRight: 'clamp' }),
          zIndex: 2,
        }}
      >
        <div
          style={{
            width: 136,
            height: 136,
            borderRadius: 34,
            backgroundColor: C.night800,
            border: `3px solid ${C.shirt}`,
            boxShadow: '0 0 64px rgba(255,210,63,0.34)',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Img src={staticFile('mark.svg')} style={{ width: 84, height: 84 }} />
        </div>

        <div
          style={{
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 25,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: C.ink300,
          }}
        >
          190 КГ → НОВЕ ЖИТТЯ · КИРИЛО ЧЕРНИХ
        </div>

        <div
          style={{
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 84,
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
            marginTop: 8,
            padding: '24px 44px',
            borderRadius: 24,
            backgroundColor: C.shirt,
            color: C.night950,
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 40,
            letterSpacing: '0.01em',
            boxShadow: '0 22px 54px rgba(255, 210, 63, 0.38)',
            transform: `scale(${pulse})`,
          }}
        >
          ЗІГРАТИ БЕЗКОШТОВНО
        </div>

        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 32, color: C.ink100 }}>
          Посилання в шапці профілю 👆
        </div>
        <div style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 38, letterSpacing: '0.02em', color: C.shirt }}>
          kyrylo.site
        </div>
      </div>

      {frame < 20 ? (
        <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: interpolate(frame, [0, 19], [0.85, 0], { extrapolateRight: 'clamp' }) }}>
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
          seed: 7,
          hueShift: 28,
          progress: interpolate(frame, [0, durationInFrames - 1], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
        }),
      ]}
    />
  );
};

export const PromoReels: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <style>{FONT_CSS}</style>

      <TransitionSeries>
        {/* 1. Cold Open (84f) */}
        <TransitionSeries.Sequence durationInFrames={84}>
          <SceneColdOpen />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 8 })} />

        {/* 2. Bust & Platform Leap Past Tarpan (88f) */}
        <TransitionSeries.Sequence durationInFrames={88}>
          <SceneBustLeap />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-right' })}
          timing={springTiming({ durationInFrames: 10, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 3. Front Hero Chase + Split-Flap (108f) */}
        <TransitionSeries.Sequence durationInFrames={108}>
          <SceneSplitFlapChase />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-bottom' })}
          timing={springTiming({ durationInFrames: 10, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 4. 3D Body Morph + Tarpan Hyperspeed (132f) */}
        <TransitionSeries.Sequence durationInFrames={132}>
          <SceneMorphAndTarpan />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 6 })} />

        {/* 5. Viral GTA Busted + Squats (90f) */}
        <TransitionSeries.Sequence durationInFrames={90}>
          <SceneGtaBusted />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-right' })}
          timing={springTiming({ durationInFrames: 10, config: { damping: 18, stiffness: 220 } })}
          motionBlur={{ shutterAngle: 180, samples: 12 }}
        />

        {/* 6. 3D Floating Phone — Live Site (112f) */}
        <TransitionSeries.Sequence durationInFrames={112}>
          <ScenePhoneSite />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 10 })} />

        {/* 7. Studio End-Card CTA (115f) */}
        <TransitionSeries.Sequence durationInFrames={115}>
          <SceneCTA />
        </TransitionSeries.Sequence>
      </TransitionSeries>
    </AbsoluteFill>
  );
};
