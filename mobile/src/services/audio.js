import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';

// Supported sound keys contract
export const VALID_SOUND_KEYS = ['tap', 'coin', 'cash', 'success', 'error', 'bell'];

// Static require() mapping ensures Metro packages audio files into standalone APK/bundle
let SOUND_ASSETS;
try {
  SOUND_ASSETS = {
    tap: require('../../assets/audio/tap.wav'),
    coin: require('../../assets/audio/coin.wav'),
    cash: require('../../assets/audio/cash.wav'),
    success: require('../../assets/audio/success.wav'),
    error: require('../../assets/audio/error.wav'),
    bell: require('../../assets/audio/bell.wav'),
  };
} catch {
  // Test/Node CJS fallback
  SOUND_ASSETS = {
    tap: 'asset://tap.wav',
    coin: 'asset://coin.wav',
    cash: 'asset://cash.wav',
    success: 'asset://success.wav',
    error: 'asset://error.wav',
    bell: 'asset://bell.wav',
  };
}

// In-memory sound cache & engine state
const soundCache = new Map();
const MAX_DEBUG_LOGS = 100;
const debugLog = [];
let currentVolume = 1.0;
let isMuted = false;
let activeSound = null;
let isAudioModeConfigured = false;

function log(message) {
  const timestamp = new Date().toISOString();
  const entry = `[${timestamp}] ${message}`;
  debugLog.push(entry);
  if (debugLog.length > MAX_DEBUG_LOGS) {
    debugLog.shift();
  }
}

/**
 * Configure native iOS & Android audio session settings
 */
async function ensureAudioMode() {
  if (isAudioModeConfigured) return;
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'duckOthers',
      shouldPlayInBackground: false
    });
    isAudioModeConfigured = true;
    log('[AudioMode] Configured: playsInSilentMode=true, interruptionMode=duckOthers');
  } catch (err) {
    log(`[AudioMode] Warning: Configuration failed: ${err?.message || err}`);
  }
}

/**
 * Preload sound assets into memory cache
 * @param {string[]} soundKeys
 */
export async function preload(soundKeys = VALID_SOUND_KEYS) {
  await ensureAudioMode();
  for (const key of soundKeys) {
    if (soundCache.has(key)) continue;
    const asset = SOUND_ASSETS[key];
    if (!asset) {
      log(`[Preload] Warning: Unknown sound key '${key}'`);
      continue;
    }
    try {
      const player = createAudioPlayer(asset);
      player.volume = isMuted ? 0 : currentVolume;
      soundCache.set(key, player);
      log(`[Preload] ${key}`);
    } catch (err) {
      log(`[Preload] Error loading '${key}': ${err?.message || err}`);
    }
  }
}

/**
 * Play a sound effect by key
 * @param {'tap' | 'coin' | 'cash' | 'success' | 'error' | 'bell'} soundKey
 */
export async function play(soundKey) {
  if (!VALID_SOUND_KEYS.includes(soundKey)) {
    log(`[Warn] Unknown sound: ${soundKey}`);
    return;
  }

  await ensureAudioMode();

  try {
    let sound = soundCache.get(soundKey);
    if (!sound) {
      const asset = SOUND_ASSETS[soundKey];
      if (!asset) {
        log(`[Play] Missing asset for '${soundKey}'`);
        return;
      }
      sound = createAudioPlayer(asset);
      sound.volume = isMuted ? 0 : currentVolume;
      soundCache.set(soundKey, sound);
    }

    activeSound = sound;

    try {
      await sound.seekTo(0);
    } catch (err) {
      log(`[Play] Error resetting '${soundKey}': ${err?.message || err}`);
    }
    sound.volume = isMuted ? 0 : currentVolume;
    sound.play();

    log(`[Play] ${soundKey}`);
  } catch (err) {
    log(`[Play] Error playing '${soundKey}': ${err?.message || err}`);
  }
}

/**
 * Stop active sound playback cleanly
 */
export async function stop() {
  try {
    if (activeSound && typeof activeSound.pause === 'function') {
      activeSound.pause();
      log('[Stop] Active audio stopped');
    }
  } catch (err) {
    log(`[Stop] Error stopping audio: ${err?.message || err}`);
  }
}

/**
 * Set master playback volume (0.0 to 1.0)
 * @param {number} volume
 */
export function setVolume(volume) {
  currentVolume = Math.max(0, Math.min(1, Number(volume) || 0));
  log(`[Volume] Set to ${currentVolume}`);
  if (activeSound && !isMuted) {
    activeSound.volume = currentVolume;
  }
}

/**
 * Toggle audio mute state
 * @param {boolean} muted
 */
export function mute(muted) {
  isMuted = Boolean(muted);
  log(`[Mute] ${isMuted}`);
  if (activeSound) {
    activeSound.volume = isMuted ? 0 : currentVolume;
  }
}

/**
 * Retrieve debug log history
 * @returns {string[]}
 */
export function getDebugLog() {
  return [...debugLog];
}

/**
 * Unload all cached sounds from memory (for app teardown)
 */
export async function unloadAll() {
  for (const sound of soundCache.values()) {
    try {
      if (typeof sound.remove === 'function') {
        sound.remove();
      }
    } catch (err) {
      log(`[Unload] Error unloading sound: ${err?.message || err}`);
    }
  }
  soundCache.clear();
  activeSound = null;
  log('[Unload] All sounds unloaded');
}

export default {
  play,
  stop,
  preload,
  setVolume,
  mute,
  getDebugLog,
  unloadAll,
  VALID_SOUND_KEYS,
};
