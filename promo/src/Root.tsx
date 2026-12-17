import React from 'react';
import { Composition } from 'remotion';
import { PromoReels } from './PromoReels';
import { PromoEp11 } from './PromoEp11';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="PromoReels"
        component={PromoReels}
        durationInFrames={675}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="PromoEp11"
        component={PromoEp11}
        durationInFrames={1440}
        fps={30}
        width={1080}
        height={1920}
      />
    </>
  );
};
