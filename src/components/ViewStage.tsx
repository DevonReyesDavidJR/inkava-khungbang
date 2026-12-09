import React, { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { MOTION, useReducedMotion } from '../motion/motionTokens';

gsap.registerPlugin(useGSAP);

interface ViewStageProps {
  viewKey: string;
  children: React.ReactNode;
}

/**
 * Compositor-only (transform + opacity) route stage transition.
 * Degrades instantly under prefers-reduced-motion: reduce.
 */
export const ViewStage: React.FC<ViewStageProps> = ({ viewKey, children }) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();

  useGSAP(
    () => {
      const el = stageRef.current;
      if (!el) return;
      if (reducedMotion) {
        gsap.set(el, { opacity: 1, y: 0, clearProps: 'transform,opacity' });
        return;
      }
      gsap.fromTo(
        el,
        { opacity: 0, y: 12 },
        {
          opacity: 1,
          y: 0,
          duration: 0.28,
          ease: MOTION.EASE_OUT,
          clearProps: 'transform',
        }
      );
    },
    { scope: stageRef, dependencies: [viewKey, reducedMotion], revertOnUpdate: true }
  );

  return (
    <div ref={stageRef} key={viewKey} className="w-full min-w-0 max-w-full overflow-x-hidden">
      {children}
    </div>
  );
};
