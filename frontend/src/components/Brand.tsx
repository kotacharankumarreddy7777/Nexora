import React from 'react';

/** NEXORA brand mark — geometric N built from three pillars (create / code / ship).
 *  Light-surface variant keeps the existing #0E7F00 green + #43C62E accent on
 *  the #F7FBF6 design canvas. Size via width/height props (SVG scales cleanly
 *  for sidebar, favicon and PWA masks). */
export function NexoraLogo({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} role="img" aria-label="NEXORA logo">
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#F7FBF6" />
      <rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="#0E7F00" strokeOpacity="0.25" strokeWidth="1.5" />
      <rect x="14" y="14" width="9" height="36" rx="2.5" fill="#0E7F00" />
      <path d="M23 15 L41 44 L50 44 L32 15 Z" fill="#43C62E" />
      <rect x="41" y="14" width="9" height="36" rx="2.5" fill="#0E7F00" />
    </svg>
  );
}

export const NEXORA_TAGLINE = 'One Workspace. Every Project. Unlimited Possibilities.';
export const NEXORA_NAME = 'NEXORA';
