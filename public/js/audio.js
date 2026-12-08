// Carmen — Ciepły syntezator akompaniamentu (Web Audio API) + Kamerton

const NOTE_SEMITONES = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4,
  F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9,
  'A#': 10, Bb: 10, B: 11,
};

function noteToFreq(note) {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(note);
  if (!m) return 440;
  const semitone = NOTE_SEMITONES[m[1]];
  const octave = Number(m[2]);
  const midi = (octave + 1) * 12 + semitone;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class CarolAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.enabled = false;
    this.volume = 0.72;
    this._scheduledKeys = new Set();
    this._lastSongId = null;
    this._lastKamertonNonce = 0;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      // Gentle warmth lowpass filter
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 2600;
      this.filter.Q.value = 0.6;

      this.filter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.enabled) {
      this.ensureContext();
    } else {
      this.resetSchedule();
    }
  }

  resetSchedule() {
    this._scheduledKeys.clear();
  }

  /**
   * Warm bell-piano / celesta voice for melody
   */
  _playMelodyNote(freq, startTime, durationSec, velocity = 0.7) {
    const ctx = this.ctx;
    if (!ctx) return;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, startTime);

    const harmGain = ctx.createGain();
    harmGain.gain.setValueAtTime(0.14 * velocity, startTime);
    harmGain.gain.exponentialRampToValueAtTime(0.001, startTime + Math.min(durationSec, 0.9));

    const peak = 0.22 * velocity;
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.025);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.38), startTime + Math.max(0.12, durationSec * 0.75));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec + 0.18);

    osc1.connect(gain);
    osc2.connect(harmGain);
    harmGain.connect(gain);
    gain.connect(this.filter);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + durationSec + 0.22);
    osc2.stop(startTime + durationSec + 0.22);
  }

  /**
   * Soft warm pad / harp chord voice
   */
  _playChordNote(freq, startTime, durationSec, velocity = 0.35) {
    const ctx = this.ctx;
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    const peak = 0.075 * velocity;
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.08);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.45), startTime + Math.max(0.25, durationSec * 0.85));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec + 0.3);

    osc.connect(gain);
    gain.connect(this.filter);

    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.35);
  }

  /**
   * Kamerton: gentle arpeggiated starting chord + singing starting pitch
   */
  playKamerton(carol, delaySec = 0.05) {
    const ctx = this.ensureContext();
    if (!ctx || !carol) return;

    const t0 = ctx.currentTime + Math.max(0.02, delaySec);
    const chord = carol.startingChord || ['C4', 'E4', 'G4', 'C5'];
    chord.forEach((n, idx) => {
      this._playChordNote(noteToFreq(n), t0 + idx * 0.09, 1.8, 0.75);
    });

    if (carol.startingNote) {
      this._playMelodyNote(noteToFreq(carol.startingNote), t0 + chord.length * 0.09 + 0.12, 1.35, 0.85);
    }
  }

  /**
   * Called from animation loop when playing in auto mode.
   * Schedules upcoming melody & chord events in a 220ms lookahead window.
   */
  syncPlayhead(carol, currentBeat, bpm, tempoScale, isPlaying, allowAudio) {
    if (!this.enabled || !allowAudio || !isPlaying || !carol) {
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    if (this._lastSongId !== carol.id) {
      this._lastSongId = carol.id;
      this.resetSchedule();
    }

    const beatsPerSec = (bpm * tempoScale) / 60;
    const lookaheadSec = 0.24;
    const lookaheadBeats = lookaheadSec * beatsPerSec;
    const totalBeats = carol.verses.length * carol.verseLengthBeats;

    if (currentBeat < -0.5 || currentBeat >= totalBeats) return;

    const nowCtx = ctx.currentTime;
    const windowStart = Math.max(0, currentBeat - 0.04);
    const windowEnd = Math.min(totalBeats, currentBeat + lookaheadBeats);

    const startVerse = Math.max(0, Math.floor(windowStart / carol.verseLengthBeats));
    const endVerse = Math.min(carol.verses.length - 1, Math.floor(windowEnd / carol.verseLengthBeats));

    for (let v = startVerse; v <= endVerse; v += 1) {
      const vOffset = v * carol.verseLengthBeats;

      for (let i = 0; i < carol.melody.length; i += 1) {
        const [bOff, bDur, note, vel] = carol.melody[i];
        const absBeat = vOffset + bOff;
        if (absBeat >= windowStart && absBeat <= windowEnd) {
          const key = `m:${carol.id}:${v}:${i}`;
          if (!this._scheduledKeys.has(key)) {
            this._scheduledKeys.add(key);
            const deltaSec = Math.max(0, (absBeat - currentBeat) / beatsPerSec);
            const durSec = Math.max(0.08, (bDur / beatsPerSec) * 0.94);
            this._playMelodyNote(noteToFreq(note), nowCtx + deltaSec, durSec, vel);
          }
        }
      }

      for (let i = 0; i < carol.chords.length; i += 1) {
        const [bOff, bDur, notes, vel] = carol.chords[i];
        const absBeat = vOffset + bOff;
        if (absBeat >= windowStart && absBeat <= windowEnd) {
          const key = `c:${carol.id}:${v}:${i}`;
          if (!this._scheduledKeys.has(key)) {
            this._scheduledKeys.add(key);
            const deltaSec = Math.max(0, (absBeat - currentBeat) / beatsPerSec);
            const durSec = Math.max(0.2, (bDur / beatsPerSec) * 0.96);
            notes.forEach((n, nIdx) => {
              this._playChordNote(noteToFreq(n), nowCtx + deltaSec + nIdx * 0.015, durSec, vel);
            });
          }
        }
      }
    }

    // Keep set bounded
    if (this._scheduledKeys.size > 400) {
      this._scheduledKeys.clear();
    }
  }
}
