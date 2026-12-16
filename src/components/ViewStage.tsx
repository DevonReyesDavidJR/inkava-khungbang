import React from 'react';

interface ViewStageProps {
  viewKey: string;
  children: React.ReactNode;
}

/**
 * Compositor-only (transform + opacity) route stage transition via CSS (`ink-panel-in`).
 * Degrades automatically under prefers-reduced-motion: reduce.
 */
export const ViewStage: React.FC<ViewStageProps> = ({ viewKey, children }) => {
  return (
    <div key={viewKey} className="ink-panel-in w-full min-w-0 max-w-full overflow-x-hidden">
      {children}
    </div>
  );
};
