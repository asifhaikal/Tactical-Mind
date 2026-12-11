"use strict";

// Sound effects, generated with the Web Audio API (no audio files).
// tone() = oscillator note, noise() = filtered white noise.
// Audio starts after the first click or key press.

function createSound() {
  let context = null;
  let master = null;       // main volume
  let noiseBuffer = null;
  let muted = false;
  // saved mute setting
  try { muted = localStorage.getItem("tactical-mind-muted") === "1"; } catch (error) { /* storage blocked */ }

  // Sets up audio on first use.
  function unlock() {
    if (!context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      context = new AudioContext();
      const compressor = context.createDynamicsCompressor();
      compressor.connect(context.destination);
      master = context.createGain();
      master.gain.value = muted ? 0 : .35;
      master.connect(compressor);
      // 1 second of white noise
      noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    if (context.state === "suspended") context.resume();
  }
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);

  const ready = () => context && !muted;

  // Fade in and out (avoids clicks).
  function envelope(gainNode, start, duration, volume) {
    const g = gainNode.gain;
    g.setValueAtTime(0, start);
    g.linearRampToValueAtTime(volume, start + .01);
    g.exponentialRampToValueAtTime(.0001, start + duration);
  }

  // One note. `to` slides the pitch.
  function tone(freq, delay, duration, { type = "sine", volume = .5, to = null } = {}) {
    if (!ready()) return;
    const start = context.currentTime + delay;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, start + duration);
    envelope(gain, start, duration, volume);
    osc.connect(gain).connect(master);
    osc.start(start);
    osc.stop(start + duration + .05);
  }

  // Filtered noise burst. `to` sweeps the filter.
  function noise(delay, duration, { filter = "lowpass", freq = 1000, to = null, volume = .5 } = {}) {
    if (!ready()) return;
    const start = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    const shape = context.createBiquadFilter();
    shape.type = filter;
    shape.frequency.setValueAtTime(freq, start);
    if (to) shape.frequency.exponentialRampToValueAtTime(to, start + duration);
    const gain = context.createGain();
    envelope(gain, start, duration, volume);
    source.connect(shape).connect(gain).connect(master);
    source.start(start);
    source.stop(start + duration + .05);
  }

  // Sound effects (names match the commands).
  const sounds = {
    // select pawn
    select() { tone(880, 0, .07, { type: "triangle", volume: .35 }); },
    // choose command
    choose() {
      tone(660, 0, .06, { type: "triangle", volume: .3 });
      tone(990, .06, .08, { type: "triangle", volume: .3 });
    },
    // upgrade: rising arpeggio
    upgrade() {
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .06, .14, { type: "triangle", volume: .35 }));
    },
    // spawn: upward sweep
    spawn() {
      tone(300, 0, .25, { type: "sine", volume: .45, to: 900 });
      tone(1400, .15, .15, { type: "triangle", volume: .2, to: 2000 });
    },
    // attack: thump + buzz
    attack() {
      noise(0, .18, { filter: "lowpass", freq: 1800, to: 200, volume: .7 });
      tone(180, 0, .22, { type: "square", volume: .25, to: 55 });
    },
    // disable: power-down zap
    disable() {
      tone(440, 0, .35, { type: "sawtooth", volume: .18, to: 110 });
      tone(446, 0, .35, { type: "sawtooth", volume: .18, to: 112 });
    },
    // move: whoosh
    move() { noise(0, .3, { filter: "bandpass", freq: 400, to: 2400, volume: .5 }); },
    // pass turn: chime
    pass() {
      tone(587, 0, .12, { type: "sine", volume: .3 });
      tone(440, .1, .18, { type: "sine", volume: .3 });
    },
    // invalid click: low buzz
    invalid() { tone(140, 0, .12, { type: "square", volume: .12 }); },
    // victory: shatter + fanfare (Blue is pitched higher)
    victory(team) {
      noise(0, .7, { filter: "highpass", freq: 3000, volume: .5 });
      noise(0, .25, { filter: "lowpass", freq: 900, to: 120, volume: .8 });
      for (let i = 0; i < 8; i += 1) {
        tone(2200 + Math.random() * 2600, .02 + i * .05, .12, { type: "triangle", volume: .12 });
      }
      const k = team === "Blue" ? 9 / 8 : 1;
      [392, 523, 659].forEach((f, i) => tone(f * k, .55 + i * .13, .2, { type: "triangle", volume: .4 }));
      [523, 659, 784, 1047].forEach(f => tone(f * k, .95, 1.1, { type: "triangle", volume: .22 }));
    },
  };

  return {
    ...sounds,
    get muted() { return muted; },
    // mute toggle (button / M key)
    setMuted(on) {
      muted = on;
      if (master) master.gain.setValueAtTime(on ? 0 : .35, context.currentTime);
      try { localStorage.setItem("tactical-mind-muted", on ? "1" : "0"); } catch (error) { /* storage blocked */ }
    },
  };
}
