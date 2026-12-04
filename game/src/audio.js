// audio.js — synthesised sound effects with WebAudio, no audio files. Everything is
// guarded: if the browser has no AudioContext (or it is suspended), every call is a
// silent no-op and the game keeps running.

export function createSound() {
  const sound = {
    ctx: null,
    master: null,
    thrustOsc: null,
    thrustGain: null,
    muted: false,
    unlocked: false,
  };

  /** Create the context on the first user gesture; safe to call any time. */
  function unlock() {
    if (sound.unlocked) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      sound.ctx = new AC();
      sound.master = sound.ctx.createGain();
      sound.master.gain.value = 0.5;
      sound.master.connect(sound.ctx.destination);
      sound.unlocked = true;
    } catch {
      // No audio on this machine: stay silent, never throw.
      sound.ctx = null;
    }
  }

  function resumeIfNeeded() {
    if (sound.ctx && sound.ctx.state === 'suspended') {
      sound.ctx.resume().catch(() => {});
    }
  }

  /** A short tone with an exponential fade. */
  function blip(freq, duration, type, volume, slideTo) {
    if (!sound.ctx || sound.muted) return;
    try {
      resumeIfNeeded();
      const t = sound.ctx.currentTime;
      const osc = sound.ctx.createOscillator();
      const gain = sound.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + duration);
      gain.gain.setValueAtTime(volume, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain);
      gain.connect(sound.master);
      osc.start(t);
      osc.stop(t + duration + 0.05);
    } catch {
      // A failed blip must never break the game.
    }
  }

  return {
    /** Call from any key/click handler so audio is allowed to start. */
    unlock,
    get muted() { return sound.muted; },
    toggleMute() {
      sound.muted = !sound.muted;
      if (sound.muted) this.setThrust(0);
      return sound.muted;
    },
    /** Continuous engine hum while thrusting; 0 silences it. */
    setThrust(level) {
      if (!sound.ctx || sound.muted) return;
      try {
        resumeIfNeeded();
        if (level <= 0) {
          if (sound.thrustGain) sound.thrustGain.gain.setTargetAtTime(0, sound.ctx.currentTime, 0.08);
          return;
        }
        if (!sound.thrustOsc) {
          sound.thrustOsc = sound.ctx.createOscillator();
          sound.thrustOsc.type = 'sawtooth';
          sound.thrustOsc.frequency.value = 52;
          sound.thrustGain = sound.ctx.createGain();
          sound.thrustGain.gain.value = 0;
          const filter = sound.ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 320;
          sound.thrustOsc.connect(filter);
          filter.connect(sound.thrustGain);
          sound.thrustGain.connect(sound.master);
          sound.thrustOsc.start();
        }
        sound.thrustOsc.frequency.setTargetAtTime(48 + level * 30, sound.ctx.currentTime, 0.1);
        sound.thrustGain.gain.setTargetAtTime(0.05 + level * 0.05, sound.ctx.currentTime, 0.1);
      } catch {
        // Silence on failure.
      }
    },
    /** The scanner's rising ping. */
    scanTick(progress) {
      blip(660 + progress * 440, 0.12, 'sine', 0.12);
    },
    /** A scan finished: two-note chime. */
    scanDone() {
      blip(880, 0.25, 'sine', 0.18);
      setTimeout(() => blip(1318, 0.4, 'sine', 0.16), 120);
    },
    /** A world discovered: a small major arpeggio. */
    discovery() {
      const notes = [523, 659, 784, 1046];
      notes.forEach((freq, i) => {
        setTimeout(() => blip(freq, 0.5, 'triangle', 0.16), i * 110);
      });
    },
    /** Mining clink. */
    mine() {
      blip(190, 0.09, 'square', 0.08, 120);
    },
    /** Refuel thunk. */
    refuel() {
      blip(320, 0.3, 'sine', 0.15, 640);
    },
    /** Hull hit thud. */
    thud() {
      blip(110, 0.25, 'sawtooth', 0.2, 55);
    },
    /** Mission complete fanfare. */
    fanfare() {
      const notes = [523, 659, 784, 1046, 1318];
      notes.forEach((freq, i) => {
        setTimeout(() => blip(freq, 0.6, 'triangle', 0.16), i * 140);
      });
    },
    /** Mission failed: low descending notes. */
    fail() {
      blip(330, 0.5, 'sawtooth', 0.14, 220);
      setTimeout(() => blip(220, 0.8, 'sawtooth', 0.14, 110), 300);
    },
    /** UI click. */
    click() {
      blip(980, 0.06, 'sine', 0.08);
    },
  };
}
