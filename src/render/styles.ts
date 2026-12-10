/** How the neck under the notes looks. */
export const NECK_STYLES = ['wood', 'neon', 'midnight'] as const;
export type NeckStyle = (typeof NECK_STYLES)[number];

/** How notes, star notes, sustains and the fret buttons look. */
export const NOTE_STYLES = ['classic', 'minimal', 'neon'] as const;
export type NoteStyle = (typeof NOTE_STYLES)[number];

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
export const isNoteStyle = (value: unknown): value is NoteStyle => NOTE_STYLES.includes(value as NoteStyle);
