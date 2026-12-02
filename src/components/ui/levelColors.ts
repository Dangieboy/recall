import type { LevelColor } from '../../lib/settings';

/**
 * Fills for rating levels, same in light and dark mode. The default scale
 * (red, amber, sky, emerald) passes the dataviz palette validator: CVD
 * separation, normal-vision floor and lightness band on both surfaces.
 * Identity is never color-only: every use shows the level label too.
 */
export const LEVEL_COLOR_HEX: Record<LevelColor, string> = {
  red: '#b91c1c',
  orange: '#ea580c',
  amber: '#d97706',
  yellow: '#ca8a04',
  lime: '#65a30d',
  emerald: '#047857',
  teal: '#0d9488',
  sky: '#0284c7',
  indigo: '#4f46e5',
  violet: '#7c3aed',
  pink: '#db2777',
  slate: '#475569',
};

/** Cards that were never rated: deliberately neutral gray. */
export const NEW_COLOR_HEX = '#94a3b8';

function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = ch.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** White or near-black text on a fill, whichever contrasts more. */
export function inkOn(hex: string): string {
  const l = luminance(hex);
  const vsWhite = 1.05 / (l + 0.05);
  const vsBlack = (l + 0.05) / (0.0331 + 0.05); // #0f172a
  return vsWhite >= vsBlack ? '#ffffff' : '#0f172a';
}
