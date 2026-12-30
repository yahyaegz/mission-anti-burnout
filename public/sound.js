/* Synthesized Web Audio sound effects (zero external assets) */
(function () {
  'use strict';

  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, duration, type, gainVal, startDelay) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime + (startDelay || 0);
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal || 0.08, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  window.SoundFX = {
    isMuted() {
      return muted;
    },
    setMuted(val) {
      muted = Boolean(val);
    },
    toggle() {
      muted = !muted;
      if (!muted) this.playJoin();
      return muted;
    },
    playJoin() {
      tone(587.33, 0.14, 'triangle', 0.07, 0);
      tone(880, 0.18, 'sine', 0.06, 0.06);
    },
    playStart() {
      tone(440, 0.14, 'triangle', 0.08, 0);
      tone(554.37, 0.14, 'triangle', 0.08, 0.09);
      tone(659.25, 0.24, 'triangle', 0.09, 0.18);
    },
    playTick(urgent) {
      tone(urgent ? 920 : 620, 0.07, 'sine', urgent ? 0.07 : 0.04, 0);
    },
    playReveal() {
      tone(523.25, 0.18, 'triangle', 0.08, 0);
      tone(659.25, 0.22, 'triangle', 0.08, 0.09);
      tone(783.99, 0.34, 'sine', 0.09, 0.18);
    },
    playPodium() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        tone(n, 0.35, 'triangle', 0.09, idx * 0.11);
      });
    },
    playTap() {
      tone(740, 0.06, 'sine', 0.04, 0);
    }
  };
})();
