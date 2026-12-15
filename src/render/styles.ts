import { tr } from '../i18n';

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

// Names are read in the current language each time.
export const POWER_EFFECT_NAMES: Record<PowerEffect, string> = {
  get lightning() { return tr('Lightning', 'Raios'); },
  get gradient() { return tr('Blue glow', 'Brilho azul'); },
  get off() { return tr('Off', 'Desligado'); },
};

export const NECK_STYLE_NAMES: Record<NeckStyle, string> = {
  get wood() { return tr('Classic wood', 'Madeira clássica'); },
  neon: 'Synthwave',
  get midnight() { return tr('Midnight', 'Meia-noite'); },
};

export const NOTE_STYLE_NAMES: Record<NoteStyle, string> = {
  get classic() { return tr('Classic', 'Clássico'); },
  get minimal() { return tr('Minimal', 'Minimalista'); },
  neon: 'Neon',
};

export const isNeckStyle = (value: unknown): value is NeckStyle => NECK_STYLES.includes(value as NeckStyle);
export const isPowerEffect = (value: unknown): value is PowerEffect => POWER_EFFECTS.includes(value as PowerEffect);
export const isNoteStyle = (value: unknown): value is NoteStyle => NOTE_STYLES.includes(value as NoteStyle);
