/**
 * PomodoroTaskWeb — Web Audio Soft Chime & Custom Local Audio Player
 */

import { getCustomAudio } from './storage-idb.js';

let audioCtx = null;
let currentHtmlAudio = null;
let currentObjectUrl = null;

export function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
}

function getAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playSoftTone(ctx, freq, startOffset, duration, peakGain, wave = 'sine', overtoneWave = 'triangle', overtoneRatio = 0.12) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);

  osc2.type = overtoneWave;
  osc2.frequency.setValueAtTime(freq * 2, now);

  const overtoneGain = ctx.createGain();
  overtoneGain.gain.setValueAtTime(overtoneRatio, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  osc2.connect(overtoneGain);
  overtoneGain.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc2.start(now);
  osc.stop(now + duration + 0.05);
  osc2.stop(now + duration + 0.05);
}

function playBuiltinChime(slot, volume, preset = 'builtin') {
  const ctx = getAudioContext();
  if (!ctx) return;
  const v = Math.max(0, Math.min(1, Number(volume) || 0.7)) * 0.35;
  if (v <= 0.0001) return;

  if (preset === 'bell') {
    // Crisp crystal twin bell
    playSoftTone(ctx, 1046.5, 0.0, 0.55, v * 0.85, 'sine', 'sine', 0.22);
    playSoftTone(ctx, 1567.98, 0.16, 0.85, v * 0.9, 'sine', 'sine', 0.18);
    return;
  }

  if (preset === 'marimba') {
    // Warm wooden pluck arpeggio
    const notes = slot === 'workStart'
      ? [523.25, 659.25, 783.99]
      : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      playSoftTone(ctx, f, idx * 0.11, 0.28, v * 0.95, 'triangle', 'sine', 0.08);
    });
    return;
  }

  if (preset === 'bowl') {
    // Deep warm singing bowl
    playSoftTone(ctx, 396.0, 0.0, 1.65, v * 0.9, 'sine', 'sine', 0.15);
    playSoftTone(ctx, 594.0, 0.05, 1.35, v * 0.55, 'sine', 'triangle', 0.06);
    return;
  }

  if (preset === 'digital') {
    // Clean modern soft double-beep
    playSoftTone(ctx, 880.0, 0.0, 0.13, v * 0.85, 'sine', 'triangle', 0.05);
    playSoftTone(ctx, 880.0, 0.19, 0.16, v * 0.85, 'sine', 'triangle', 0.05);
    if (slot !== 'workStart') {
      playSoftTone(ctx, 1174.66, 0.39, 0.24, v * 0.9, 'sine', 'triangle', 0.05);
    }
    return;
  }

  // Default 'builtin': soft wind chime
  if (slot === 'workStart') {
    playSoftTone(ctx, 523.25, 0.0, 0.55, v * 0.85);
    playSoftTone(ctx, 783.99, 0.16, 0.75, v);
  } else if (slot === 'breakEnd') {
    playSoftTone(ctx, 783.99, 0.0, 0.55, v * 0.85);
    playSoftTone(ctx, 659.25, 0.18, 0.55, v * 0.85);
    playSoftTone(ctx, 1046.5, 0.36, 0.95, v);
  } else {
    playSoftTone(ctx, 659.25, 0.0, 0.7, v * 0.85);
    playSoftTone(ctx, 783.99, 0.2, 0.8, v * 0.9);
    playSoftTone(ctx, 1046.5, 0.42, 1.2, v);
  }
}

function dataUrlToBlobUrl(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;]+);base64$/i.exec(header);
  const mime = mimeMatch ? mimeMatch[1] : 'audio/mpeg';

  const binStr = atob(base64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}

export function stopSound() {
  if (currentHtmlAudio) {
    try {
      currentHtmlAudio.pause();
      currentHtmlAudio.currentTime = 0;
      currentHtmlAudio.src = '';
    } catch (_) {}
    currentHtmlAudio = null;
  }
  if (currentObjectUrl) {
    try {
      URL.revokeObjectURL(currentObjectUrl);
    } catch (_) {}
    currentObjectUrl = null;
  }
}

export async function playSoundSlot(settings, slot) {
  if (!settings || settings.soundMuted) return { played: false, reason: 'muted' };
  const modeKey =
    slot === 'workStart'
      ? 'workStartSoundMode'
      : slot === 'breakEnd'
        ? 'breakEndSoundMode'
        : 'workEndSoundMode';
  const mode = settings[modeKey] || 'builtin';
  if (mode === 'none') return { played: false, reason: 'none' };

  const vol = Math.max(0, Math.min(1, typeof settings.soundVolume === 'number' ? settings.soundVolume : 0.7));
  if (vol <= 0) return { played: false, reason: 'muted' };

  stopSound();

  if (mode === 'custom') {
    try {
      const custom = await getCustomAudio(slot);
      if (custom && custom.dataUrl) {
        const blobUrl = dataUrlToBlobUrl(custom.dataUrl);
        const src = blobUrl || custom.dataUrl;
        if (blobUrl) currentObjectUrl = blobUrl;

        const audio = new Audio(src);
        audio.volume = vol;
        currentHtmlAudio = audio;
        audio.addEventListener('ended', () => {
          if (currentHtmlAudio === audio) stopSound();
        });
        await audio.play();
        return { played: true, mode: 'custom' };
      }
    } catch (err) {
      console.warn('Custom sound playback failed, falling back to builtin chime:', err);
    }
  }

  playBuiltinChime(slot, vol, mode === 'custom' ? 'builtin' : mode);
  return { played: true, mode: mode === 'custom' ? 'builtin' : mode };
}
