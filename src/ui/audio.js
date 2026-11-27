/** Optional tactile cues. Starts muted; the toggle is the only way sound plays. */

export function createAudio() {
  let ctx = null;
  let muted = true;

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type = 'sine', gain = 0.04, at = 0) {
    const ac = ensure();
    if (!ac) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = 0.0001;
    o.connect(g);
    g.connect(ac.destination);
    const t0 = ac.currentTime + at;
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  return {
    get muted() { return muted; },
    setMuted(next) { muted = !!next; if (muted && ctx) ctx.suspend(); },
    chime() { tone(392, 0.12, 'sine', 0.03); tone(588, 0.16, 'sine', 0.025, 0.05); },
    stone() { tone(180, 0.18, 'triangle', 0.05); tone(270, 0.22, 'sine', 0.02, 0.04); },
    warn() { tone(220, 0.2, 'triangle', 0.04); },
  };
}
