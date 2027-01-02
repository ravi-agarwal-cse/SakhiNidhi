import { vi } from 'vitest';

export class AudioPlayer {
  constructor(source) {
    this.source = source;
    this.volume = 1;
    this.paused = true;
    this.currentTime = 0;
    this.removed = false;
  }

  play() {
    this.paused = false;
  }

  pause() {
    this.paused = true;
  }

  async seekTo(seconds) {
    this.currentTime = seconds;
  }

  remove() {
    this.removed = true;
  }
}

export const createAudioPlayer = vi.fn((source) => new AudioPlayer(source));
export const setAudioModeAsync = vi.fn(async (mode) => mode);
