/** How the neck under the notes looks. */
export const NECK_STYLES = ['wood', 'neon', 'midnight'] as const;
export type NeckStyle = (typeof NECK_STYLES)[number];
/** Necks the highway can draw: the player's styles, plus the light one kept for practice, which is not offered in the settings. */
export type HighwayNeck = NeckStyle | 'practice';

/** How notes, star notes, sustains and the fret buttons look. */
export const NOTE_STYLES = ['classic', 'minimal', 'neon'] as const;
export type NoteStyle = (typeof NOTE_STYLES)[number];

/** What switching Star Power on looks like: lightning on the neck, a blue gradient over the screen, or nothing. */
export const POWER_EFFECTS = ['lightning', 'gradient', 'off'] as const;
export type PowerEffect = (typeof POWER_EFFECTS)[number];

export const POWER_EFFECT_NAMES: Record<PowerEffect, string> = {
  lightning: 'Lightning',
  gradient: 'Blue glow',
  off: 'Off',
};

export const NECK_STYLE_NAMES: Record<NeckStyle, string> = {
  wood: 'Classic wood',
  neon: 'Synthwave',
  midnight: 'Midnight',
};

export const NOTE_STYLE_NAMES: Record<NoteStyle, string> = {
  classic: 'Classic',
  minimal: 'Minimal',
  neon: 'Neon',
};

export const isNeckStyle = (value: unknown): value is NeckStyle => NECK_STYLES.includes(value as NeckStyle);
export const isPowerEffect = (value: unknown): value is PowerEffect => POWER_EFFECTS.includes(value as PowerEffect);
export const isNoteStyle = (value: unknown): value is NoteStyle => NOTE_STYLES.includes(value as NoteStyle);
