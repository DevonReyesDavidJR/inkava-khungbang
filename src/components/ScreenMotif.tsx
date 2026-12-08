import React from 'react';

/**
 * Minimal silkscreen frame visual used strictly for empty states
 * to clearly communicate that no frames are currently queued.
 */
export const EmptyFrameIllustration: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  return (
    <div aria-hidden="true" className={`mx-auto flex items-center justify-center ${compact ? 'mb-2' : 'mb-3'}`}>
      <svg
        viewBox="0 0 96 64"
        className={`${compact ? 'h-10 w-16' : 'h-12 w-20'} text-ink-cobalt`}
        fill="none"
      >
        <rect x="8" y="8" width="80" height="48" rx="2" stroke="currentColor" strokeOpacity="0.32" strokeWidth="2.2" />
        <rect x="15" y="15" width="66" height="34" stroke="#0ea5e9" strokeOpacity="0.4" strokeWidth="1" strokeDasharray="3 3" />
        <line x1="48" y1="22" x2="48" y2="42" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
        <line x1="36" y1="32" x2="60" y2="32" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
        <circle cx="48" cy="32" r="5" stroke="currentColor" strokeOpacity="0.24" strokeWidth="1" />
        {/* Gentle standby pass indicating empty queue waiting for frames */}
        <rect x="17" y="16" width="8" height="32" rx="1" fill="#0ea5e9" fillOpacity="0.24" className="ink-empty-scan-bar" />
      </svg>
    </div>
  );
};
