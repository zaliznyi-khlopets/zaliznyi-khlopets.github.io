import React from 'react';
import { Composition, Still } from 'remotion';
import { PromoReels } from './PromoReels';
import { PromoEp11, WantedCover } from './PromoEp11';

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
        durationInFrames={1500}
        fps={30}
        width={1080}
        height={1920}
      />
      <Still
        id="PromoEp11Cover"
        component={WantedCover}
        width={1080}
        height={1920}
      />
    </>
  );
};
