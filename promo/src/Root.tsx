import React from 'react';
import { Composition } from 'remotion';
import { PromoReels } from './PromoReels';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="PromoReels"
      component={PromoReels}
      durationInFrames={675}
      fps={30}
      width={1080}
      height={1920}
    />
  );
};
