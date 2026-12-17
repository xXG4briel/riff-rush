import type { Highway } from '../render/highway';
import type { ActionEvent, Input } from '../input/input';
import type { Settings } from '../settings';
import type { Song } from '../songs/library';
import type { Difficulty } from '../chart/types';
import type { Duel } from '../net/duel';
import type { PracticeOptions } from '../game/practice';
import type { Language } from '../i18n';
import type { Theme } from '../settings';

export interface Screen {
  element: HTMLElement;
  /** Called once per animation frame. */
  frame?(): void;
  /** Receives actions; when absent, the app uses the gamepad to navigate buttons. */
  action?(event: ActionEvent): void;
  /** Escape key / back. */
  back?(): void;
  dispose?(): void;
}

export interface AppContext {
  settings: Settings;
  save(): void;
  input: Input;
  highway: Highway;
  /** Second highway, only shown in duels. */
  rival: Highway;
  songs: Song[];
  show(screen: Screen): void;
  /** Frets currently held, as a lane bit mask. */
  heldFrets(): number;
  /** The default gamepad menu navigation, for screens that handle actions but still want it. */
  navigate(event: ActionEvent): void;
  /** Switches the interface language, saves it and redraws the header and the menu. */
  setLanguage(language: Language): void;
  /** Switches between the dark and the light menus, and saves it. */
  setTheme(theme: Theme): void;
  /** Runs the first-visit walkthrough again. */
  startTutorial(): void;
  go: {
    menu(): void;
    /** The game modes: solo, practice and duel. */
    play(): void;
    /** `practice` picks the list's mode; left out, the list keeps the last one. */
    songSelect(message?: string, practice?: boolean): void;
    settings(): void;
    calibration(): void;
    controller(): void;
    game(song: Song, difficulty: Difficulty, practice?: PracticeOptions): void;
    duelSetup(): void;
    duel(song: Song, duel: Duel, leadIn: number): void;
  };
}
