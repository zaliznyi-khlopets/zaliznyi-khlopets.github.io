import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { Video } from '@remotion/media';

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
  flap: '#10131C',
  flapInk: '#F5EDD6',
};

const FONT_CSS = `
@font-face { font-family: 'Fixel Display'; src: url('${staticFile('fonts/FixelDisplay-ExtraBold.woff2')}') format('woff2'); font-weight: 800; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-Regular.woff2')}') format('woff2'); font-weight: 400; }
@font-face { font-family: 'Fixel Text'; src: url('${staticFile('fonts/FixelText-SemiBold.woff2')}') format('woff2'); font-weight: 600; }
`;

const KineticTitle: React.FC<{
  kicker?: string;
  title: string;
  sub?: string;
  accent?: string;
  align?: 'top' | 'center' | 'bottom';
}> = ({ kicker, title, sub, accent = C.shirt, align = 'top' }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 16, stiffness: 180 } });
  const opacity = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: 'clamp' });
  const y = interpolate(s, [0, 1], [44, 0]);

  const posStyle: React.CSSProperties =
    align === 'top'
      ? { top: 200, left: 64, right: 120 }
      : align === 'bottom'
        ? { bottom: 360, left: 64, right: 120 }
        : { top: '50%', left: 64, right: 64, translate: '0 -50%' };

  return (
    <div
      style={{
        position: 'absolute',
        ...posStyle,
        opacity,
        translate: align === 'center' ? `0 calc(-50% + ${y}px)` : `0 ${y}px`,
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      {kicker ? (
        <div
          style={{
            alignSelf: 'flex-start',
            padding: '10px 20px',
            borderRadius: 999,
            backgroundColor: 'rgba(5, 9, 20, 0.85)',
            border: `2px solid ${accent}`,
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 26,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            color: accent,
            boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
          }}
        >
          {kicker}
        </div>
      ) : null}
      <div
        style={{
          fontFamily: 'Fixel Display, sans-serif',
          fontWeight: 800,
          fontSize: 74,
          lineHeight: 0.98,
          letterSpacing: '-0.02em',
          color: C.ink100,
          textShadow: '0 8px 30px rgba(5,9,20,0.92), 0 2px 8px rgba(0,0,0,0.9)',
        }}
      >
        {title}
      </div>
      {sub ? (
        <div
          style={{
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 34,
            lineHeight: 1.25,
            color: C.ink300,
            textShadow: '0 4px 18px rgba(5,9,20,0.95)',
          }}
        >
          {sub}
        </div>
      ) : null}
    </div>
  );
};

const SplitFlapBoard: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const steps = ['190,0', '183,0', '176,0', '169,0', '162,0', '155,0', '150,0'];
  const idx = Math.min(
    steps.length - 1,
    Math.floor(interpolate(frame, [6, 46], [0, steps.length - 0.01], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })),
  );
  const val = steps[idx];
  const cardScale = spring({ frame, fps, config: { damping: 18, stiffness: 160 } });
  const badge1 = spring({ frame: Math.max(0, frame - 32), fps, config: { damping: 15, stiffness: 190 } });
  const badge2 = spring({ frame: Math.max(0, frame - 44), fps, config: { damping: 15, stiffness: 190 } });

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '0 56px 140px' }}>
      <div
        style={{
          width: '100%',
          maxWidth: 900,
          padding: '44px 40px',
          borderRadius: 32,
          background: 'linear-gradient(160deg, rgba(21,34,74,0.94), rgba(10,18,40,0.96))',
          border: `2px solid ${C.night700}`,
          boxShadow: '0 36px 80px rgba(0,0,0,0.75)',
          scale: `${interpolate(cardScale, [0, 1], [0.88, 1])}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 28,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span
            style={{
              fontFamily: 'Fixel Text, sans-serif',
              fontWeight: 600,
              fontSize: 24,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: C.ink500,
            }}
          >
            Ефір 1 → Ефір 10
          </span>
          <span
            style={{
              fontFamily: 'Fixel Text, sans-serif',
              fontWeight: 600,
              fontSize: 26,
              color: C.green,
            }}
          >
            −40,0 кг
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 14 }}>
          {val.split('').map((ch, i) => (
            <div
              key={i}
              style={{
                width: ch === ',' ? 54 : 112,
                height: 164,
                borderRadius: 14,
                background: 'linear-gradient(#1b1f2c 0 50%, #0b0d14 50%)',
                border: '1px solid rgba(255,255,255,0.08)',
                boxShadow: '0 14px 28px rgba(0,0,0,0.65)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                fontFamily: 'Fixel Display, sans-serif',
                fontWeight: 800,
                fontSize: 120,
                color: C.flapInk,
              }}
            >
              {ch}
              <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 3, backgroundColor: '#000' }} />
            </div>
          ))}
          <span style={{ fontFamily: 'Fixel Display, sans-serif', fontWeight: 800, fontSize: 48, color: C.ink300, paddingBottom: 16 }}>
            кг
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', gap: 20, marginTop: 8 }}>
          <div
            style={{
              padding: '16px 26px',
              borderRadius: 999,
              backgroundColor: 'rgba(53, 224, 139, 0.16)',
              border: `2px solid ${C.green}`,
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 32,
              color: C.green,
              scale: `${badge1}`,
            }}
          >
            БРОКОЛІ −КГ
          </div>
          <div
            style={{
              padding: '16px 26px',
              borderRadius: 999,
              backgroundColor: 'rgba(255, 85, 68, 0.16)',
              border: `2px solid ${C.red}`,
              fontFamily: 'Fixel Display, sans-serif',
              fontWeight: 800,
              fontSize: 32,
              color: C.red,
              scale: `${badge2}`,
            }}
          >
            БУРГЕР +КГ
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const SceneSite: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 18, stiffness: 140 } });
  const phoneScale = interpolate(pop, [0, 1], [0.85, 1]);
  const phoneY = interpolate(pop, [0, 1], [80, 0]);

  return (
    <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 42%, #182b62 0%, ${C.night950} 72%)` }}>
      <KineticTitle kicker="На сайті вже працює" title="ВГАДАЙ ВАГУ У ФІНАЛІ" align="top" />

      <div
        style={{
          position: 'absolute',
          top: 430,
          left: '50%',
          translate: `-50% ${phoneY}px`,
          scale: `${phoneScale}`,
          width: 480,
          height: 1040,
          borderRadius: 52,
          padding: 14,
          backgroundColor: '#0c1533',
          border: `4px solid ${C.night700}`,
          boxShadow: '0 40px 90px rgba(0,0,0,0.85), 0 0 60px rgba(255,210,63,0.12)',
          overflow: 'hidden',
        }}
      >
        <div style={{ width: '100%', height: '100%', borderRadius: 40, overflow: 'hidden', backgroundColor: C.night950 }}>
          <Video
            src={staticFile('clips/site.mp4')}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: 350,
          left: 64,
          right: 120,
          textAlign: 'center',
          fontFamily: 'Fixel Text, sans-serif',
          fontWeight: 600,
          fontSize: 32,
          color: C.shirt,
          textShadow: '0 4px 16px rgba(0,0,0,0.9)',
        }}
      >
        «Рейс дня» · одна траса на всіх · топ-10 прогнозів
      </div>
    </AbsoluteFill>
  );
};

const SceneCTA: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 16, stiffness: 150 } });
  const pulse = 1 + Math.sin(frame * 0.22) * 0.025;

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 45%, #1d3270 0%, ${C.night900} 45%, ${C.night950} 85%)`,
        justifyContent: 'center',
        alignItems: 'center',
        padding: '0 64px 160px',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 32,
          scale: `${interpolate(s, [0, 1], [0.88, 1])}`,
        }}
      >
        <div
          style={{
            width: 140,
            height: 140,
            borderRadius: 34,
            backgroundColor: C.night800,
            border: `3px solid ${C.shirt}`,
            boxShadow: '0 0 60px rgba(255,210,63,0.28)',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Img src={staticFile('mark.svg')} style={{ width: 88, height: 88 }} />
        </div>

        <div
          style={{
            fontFamily: 'Fixel Text, sans-serif',
            fontWeight: 600,
            fontSize: 28,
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
            fontSize: 88,
            lineHeight: 0.96,
            letterSpacing: '-0.02em',
            color: C.ink100,
          }}
        >
          ЗАЛІЗНИЙ
          <br />
          ХЛОПЕЦЬ
        </div>

        <div
          style={{
            marginTop: 12,
            padding: '26px 46px',
            borderRadius: 24,
            backgroundColor: C.shirt,
            color: C.night950,
            fontFamily: 'Fixel Display, sans-serif',
            fontWeight: 800,
            fontSize: 42,
            lineHeight: 1.05,
            boxShadow: '0 20px 50px rgba(255, 210, 63, 0.35)',
            scale: `${pulse}`,
          }}
        >
          СКІЛЬКИ СКИНЕШ ЗА КИРИЛА?
        </div>

        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 34, color: C.ink100 }}>
          Посилання в шапці профілю 👆
        </div>
        <div style={{ fontFamily: 'Fixel Text, sans-serif', fontWeight: 600, fontSize: 30, color: C.shirt }}>
          zaliznyi-khlopets.github.io
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const PromoReels: React.FC = () => {
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ backgroundColor: C.night950 }}>
      <style>{FONT_CSS}</style>

      {/* 1. HOOK (0:00–0:03.2) */}
      <Sequence from={0} durationInFrames={96}>
        <AbsoluteFill>
          <Video
            src={staticFile('clips/cutscene.mp4')}
            trimBefore={Math.round(5.6 * fps)}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
          <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(5,9,20,0.82) 0%, rgba(5,9,20,0.05) 36%, rgba(5,9,20,0.12) 65%, rgba(5,9,20,0.88) 100%)' }} />
          <KineticTitle
            kicker="02:47 · Лозова"
            title="190 КГ. ТРЕНЕР БІЖИТЬ ПОЗАДУ."
            sub="Нічний перекус пішов не за планом"
            accent={C.red}
            align="top"
          />
        </AbsoluteFill>
      </Sequence>

      {/* 2. TWIST (0:03.2–0:06.5) */}
      <Sequence from={96} durationInFrames={99}>
        <AbsoluteFill>
          <Video
            src={staticFile('clips/gameplay.mp4')}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(8px) brightness(0.45)' }}
          />
          <KineticTitle title="ТУТ ВАГА ЗАМІСТЬ ОЧОК" align="top" />
          <SplitFlapBoard />
        </AbsoluteFill>
      </Sequence>

      {/* 3A. GAMEPLAY CUT 1 (0:06.5–0:09.0) */}
      <Sequence from={195} durationInFrames={75}>
        <AbsoluteFill>
          <Video
            src={staticFile('clips/gameplay.mp4')}
            trimBefore={0}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
          <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(5,9,20,0.1) 50%, rgba(5,9,20,0.88) 100%)' }} />
          <KineticTitle kicker="3 колії · перешкоди" title="ТІКАЙ ПО ДАХАХ ПОТЯГІВ" align="bottom" />
        </AbsoluteFill>
      </Sequence>

      {/* 3B. GAMEPLAY CUT 2 (0:09.0–0:11.2) */}
      <Sequence from={270} durationInFrames={65}>
        <AbsoluteFill>
          <Video
            src={staticFile('clips/gameplay.mp4')}
            trimBefore={Math.round(2.4 * fps)}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
          <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(5,9,20,0.1) 50%, rgba(5,9,20,0.88) 100%)' }} />
          <KineticTitle kicker="Морф тіла в 3D" title="ХУДНИ ПРЯМО НА БІГУ" accent={C.green} align="bottom" />
        </AbsoluteFill>
      </Sequence>

      {/* 3C. GAMEPLAY CUT 3 — TARPAN BOOST (0:11.2–0:13.5) */}
      <Sequence from={335} durationInFrames={70}>
        <AbsoluteFill>
          <Video
            src={staticFile('clips/gameplay.mp4')}
            trimBefore={Math.round(4.6 * fps)}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
          <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(5,9,20,0.1) 50%, rgba(5,9,20,0.88) 100%)' }} />
          <KineticTitle kicker="Буст швидкості" title="СІДАЙ НА «ТАРПАН»" align="bottom" />
        </AbsoluteFill>
      </Sequence>

      {/* 4. LIVE SITE (0:13.5–0:17.8) */}
      <Sequence from={405} durationInFrames={129}>
        <SceneSite />
      </Sequence>

      {/* 5. CTA (0:17.8–0:22.0) */}
      <Sequence from={534} durationInFrames={126}>
        <SceneCTA />
      </Sequence>
    </AbsoluteFill>
  );
};
