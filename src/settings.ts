import {
  copyKeyboardMapping,
  DEFAULT_GAMEPAD_MAPPING,
  DEFAULT_KEYBOARD_MAPPING,
  isGamepadMapping,
  isKeyboardMapping,
  type GamepadMapping,
  type KeyboardMapping,
} from './input/mapping';
import { isBackdrop, isStageQuality, type Backdrop, type StageQuality } from './stage/types';
import { browserLanguage, isLanguage, type Language } from './i18n';
import { isNeckStyle, isNoteStyle, isPowerEffect, type NeckStyle, type NoteStyle, type PowerEffect } from './render/styles';

export interface Settings {
  noStrum: boolean;
  /** Positive = the player hears (and therefore plays) late. */
  offsetMs: number;
  /** Seconds a note takes to travel the highway. */
  travelTime: number;
  volume: number;
  gamepad: GamepadMapping;
  keyboard: KeyboardMapping;
  neckStyle: NeckStyle;
  noteStyle: NoteStyle;
  powerEffect: PowerEffect;
  /** Behind the highway in Play mode. */
  backdrop: Backdrop;
  stageQuality: StageQuality;
  /** Interface language, picked in the header. */
  language: Language;
  /** Colours of the menus; the game itself always plays on a dark stage. */
  theme: Theme;
}

export const THEMES = ['dark', 'light'] as const;
export type Theme = (typeof THEMES)[number];
export const isTheme = (value: unknown): value is Theme => THEMES.includes(value as Theme);

/** Phones and tablets start with the record and the light stage: the band costs battery and frames. */
const smallDevice = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const KEY = 'riff-rush:settings';

export function defaultSettings(): Settings {
  return { noStrum: true, offsetMs: 0, travelTime: 1.5, volume: 0.8, gamepad: { ...DEFAULT_GAMEPAD_MAPPING }, keyboard: copyKeyboardMapping(DEFAULT_KEYBOARD_MAPPING), neckStyle: 'wood', noteStyle: 'classic', powerEffect: 'lightning', backdrop: smallDevice() ? 'vinyl' : 'band', stageQuality: smallDevice() ? 'low' : 'high', language: browserLanguage(), theme: 'dark' };
}

export function loadSettings(): Settings {
  const settings = defaultSettings();
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    if (typeof stored.noStrum === 'boolean') settings.noStrum = stored.noStrum;
    if (Number.isFinite(stored.offsetMs)) settings.offsetMs = stored.offsetMs!;
    if (Number.isFinite(stored.travelTime)) settings.travelTime = stored.travelTime!;
    if (Number.isFinite(stored.volume)) settings.volume = stored.volume!;
    if (isNeckStyle(stored.neckStyle)) settings.neckStyle = stored.neckStyle;
    if (isNoteStyle(stored.noteStyle)) settings.noteStyle = stored.noteStyle;
    if (isPowerEffect(stored.powerEffect)) settings.powerEffect = stored.powerEffect;
    if (isBackdrop(stored.backdrop)) settings.backdrop = stored.backdrop;
    if (isStageQuality(stored.stageQuality)) settings.stageQuality = stored.stageQuality;
    if (isLanguage(stored.language)) settings.language = stored.language;
    if (isTheme(stored.theme)) settings.theme = stored.theme;
    const merged = { ...DEFAULT_GAMEPAD_MAPPING, ...(stored.gamepad as object | undefined) };
    if (isGamepadMapping(merged)) settings.gamepad = merged;
    const keys = { ...DEFAULT_KEYBOARD_MAPPING, ...(stored.keyboard as object | undefined) };
    if (isKeyboardMapping(keys)) settings.keyboard = copyKeyboardMapping(keys);
  } catch {
    // Unavailable or corrupted storage: keep the defaults.
  }
  return settings;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage blocked: settings last for this session only.
  }
}
