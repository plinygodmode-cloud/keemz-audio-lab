/* ==========================================================================
   KEEMZ AUDIO LAB — Unified Interactive Audio Engine
   --------------------------------------------------------------------------
   Supports two modes seamlessly without inventing fake audio files:
     1. Original KEEMZ audio file playback (if KAL_CONFIG.backgroundAudio or
        documentElement.dataset.backgroundAudio supplies a real local track).
     2. Live Web Audio Deep Progressive House Engine (evolved from the
        original Web Audio studio synth in entry.js): 3 harmonic studio
        transmissions with smooth crossfades, scroll-driven filter sweeps,
        real-time AnalyserNode energy readout, single-audio arbitration, and
        iOS / Android mobile gesture unlock.
   ========================================================================== */
(() => {
  'use strict';

  const SCENES = [
    {
      id: 'deep-pulse',
      index: '01',
      title: 'Deep Pulse',
      subtitle: 'Live Studio Signal · Sub-bass & analog pad',
      bpm: 122,
      musicalKey: 'F minor',
      baseFilter: 520,
      rootHz: 43.65, // F1
      chordHz: [174.61, 207.65, 261.63, 311.13], // Fm7 (F3, Ab3, C4, Eb4)
      arpHz: [261.63, 311.13, 349.23, 311.13, 207.65, 261.63, 392.0, 311.13],
      pulseDepth: 0.28
    },
    {
      id: 'cairo-midnight',
      index: '02',
      title: 'Cairo Midnight',
      subtitle: 'Live Studio Signal · Nocturnal harmonic bed',
      bpm: 118,
      musicalKey: 'D minor',
      baseFilter: 440,
      rootHz: 36.71, // D1
      chordHz: [146.83, 174.61, 220.0, 261.63], // Dm7 (D3, F3, A3, C4)
      arpHz: [220.0, 261.63, 293.66, 261.63, 174.61, 220.0, 329.63, 261.63],
      pulseDepth: 0.22
    },
    {
      id: 'signal-horizon',
      index: '03',
      title: 'Signal Horizon',
      subtitle: 'Live Studio Signal · Driving progressive resonance',
      bpm: 124,
      musicalKey: 'A minor',
      baseFilter: 640,
      rootHz: 55.0, // A1
      chordHz: [110.0, 164.81, 220.0, 261.63, 329.63], // Am9 color
      arpHz: [220.0, 261.63, 329.63, 392.0, 329.63, 261.63, 440.0, 329.63],
      pulseDepth: 0.34
    }
  ];

  const AudioContextClass = window.AudioContext || window.webkitAudioContext || null;

  const state = {
    supported: Boolean(AudioContextClass),
    playing: false,
    ducked: false,
    volume: 0.72,
    sceneIndex: 0,
    scrollProgress: 0,
    pointerX: 0,
    pointerY: 0,
    externalSrc: '',
    mode: 'synth' // 'synth' | 'track'
  };

  let ctx = null;
  let masterGain = null;
  let synthBus = null;
  let trackBus = null;
  let masterFilter = null;
  let compressor = null;
  let analyser = null;
  let freqData = null;

  // Live synth voice nodes
  let voiceGroup = null;
  let stepTimer = 0;
  let stepCount = 0;
  let wasPlayingBeforeHide = false;

  // Optional native <audio> element when a real KEEMZ audio file is configured
  let trackAudio = null;
  let trackSource = null;

  const listeners = new Set();

  function getConfiguredTrack() {
    const fromAttr = document.documentElement?.dataset?.backgroundAudio || '';
    const fromConfig = window.KAL_CONFIG && typeof window.KAL_CONFIG.backgroundAudio === 'string'
      ? window.KAL_CONFIG.backgroundAudio
      : '';
    const candidate = (fromAttr || fromConfig).trim();
    if (!candidate) return '';
    if (candidate.startsWith('//') || !/^(\/|assets\/|audio\/)/.test(candidate)) return '';
    return candidate;
  }

  function snapshot() {
    const scene = SCENES[state.sceneIndex] || SCENES[0];
    return {
      supported: state.supported,
      playing: state.playing,
      ducked: state.ducked,
      volume: state.volume,
      sceneIndex: state.sceneIndex,
      scene,
      scenes: SCENES,
      mode: state.mode,
      externalSrc: state.externalSrc
    };
  }

  function emit() {
    const data = snapshot();
    listeners.forEach(fn => {
      try { fn(data); } catch { /* listener error isolated */ }
    });
  }

  function ensureContext() {
    if (!AudioContextClass) return false;
    if (!ctx) {
      ctx = new AudioContextClass();

      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.015;
      compressor.release.value = 0.22;

      analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      freqData = new Uint8Array(analyser.frequencyBinCount);

      masterGain = ctx.createGain();
      masterGain.gain.value = 0.0001;

      masterFilter = ctx.createBiquadFilter();
      masterFilter.type = 'lowpass';
      masterFilter.frequency.value = SCENES[state.sceneIndex].baseFilter;
      masterFilter.Q.value = 1.4;

      synthBus = ctx.createGain();
      synthBus.gain.value = 1;

      trackBus = ctx.createGain();
      trackBus.gain.value = 0;

      synthBus.connect(masterFilter);
      masterFilter.connect(masterGain);
      trackBus.connect(masterGain);

      masterGain.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);
    }

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return true;
  }

  function createNoiseBuffer(audioCtx) {
    const length = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.025 * white) / 1.025;
      data[i] = last * 2.4;
    }
    return buffer;
  }

  function disposeVoiceGroup(group, fadeSeconds = 0.45) {
    if (!group || !ctx) return;
    const now = ctx.currentTime;
    try {
      group.gain.gain.cancelScheduledValues(now);
      group.gain.gain.setValueAtTime(Math.max(0.0001, group.gain.gain.value), now);
      group.gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
    } catch { /* ignore */ }
    window.setTimeout(() => {
      group.nodes.forEach(node => {
        try { if (typeof node.stop === 'function') node.stop(); } catch { /* ignore */ }
        try { node.disconnect(); } catch { /* ignore */ }
      });
      try { group.gain.disconnect(); } catch { /* ignore */ }
    }, Math.round((fadeSeconds + 0.12) * 1000));
  }

  function buildSceneVoices(scene) {
    if (!ctx || !synthBus) return null;
    const now = ctx.currentTime;
    const groupGain = ctx.createGain();
    groupGain.gain.setValueAtTime(0.0001, now);
    groupGain.gain.exponentialRampToValueAtTime(1.0, now + 0.65);
    groupGain.connect(synthBus);

    const nodes = [];

    // 1. Warm analog sub-bass oscillator + octave harmonic
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.value = scene.rootHz;
    subGain.gain.value = 0.24;
    subOsc.connect(subGain);
    subGain.connect(groupGain);
    subOsc.start(now);
    nodes.push(subOsc, subGain);

    const subHarm = ctx.createOscillator();
    const subHarmGain = ctx.createGain();
    subHarm.type = 'triangle';
    subHarm.frequency.value = scene.rootHz * 2;
    subHarmGain.gain.value = 0.075;
    subHarm.connect(subHarmGain);
    subHarmGain.connect(groupGain);
    subHarm.start(now);
    nodes.push(subHarm, subHarmGain);

    // 2. Detuned progressive-house minor chord pad with slow LFO drift
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 720;
    padFilter.Q.value = 0.9;
    padFilter.connect(groupGain);
    nodes.push(padFilter);

    const filterLfo = ctx.createOscillator();
    const filterLfoGain = ctx.createGain();
    filterLfo.type = 'sine';
    filterLfo.frequency.value = 0.085;
    filterLfoGain.gain.value = 210;
    filterLfo.connect(filterLfoGain);
    filterLfoGain.connect(padFilter.frequency);
    filterLfo.start(now);
    nodes.push(filterLfo, filterLfoGain);

    scene.chordHz.forEach((hz, idx) => {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      oscA.type = idx === 0 ? 'sawtooth' : 'triangle';
      oscB.type = 'sine';
      oscA.frequency.value = hz;
      oscB.frequency.value = hz * 1.0032; // subtle analog chorus detune
      oscA.detune.value = (idx % 2 ? -5 : 4);
      voiceGain.gain.value = 0.048 / Math.sqrt(idx + 1);

      oscA.connect(voiceGain);
      oscB.connect(voiceGain);
      voiceGain.connect(padFilter);
      oscA.start(now);
      oscB.start(now);
      nodes.push(oscA, oscB, voiceGain);
    });

    // 3. Subtle dark vinyl / atmospheric room breath (band-passed brown noise)
    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx);
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 340;
    noiseFilter.Q.value = 0.7;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.022;
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(groupGain);
    noise.start(now);
    nodes.push(noise, noiseFilter, noiseGain);

    // 4. Stereo feedback shimmer bus for plucked progressive motifs
    const delay = ctx.createDelay(1.0);
    const beatSec = 60 / scene.bpm;
    delay.delayTime.value = beatSec * 0.75; // dotted 8th classic progressive delay
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 1200;
    const delayWet = ctx.createGain();
    delayWet.gain.value = 0.36;

    delay.connect(delayFilter);
    delayFilter.connect(feedback);
    feedback.connect(delay);
    delayFilter.connect(delayWet);
    delayWet.connect(groupGain);
    nodes.push(delay, feedback, delayFilter, delayWet);

    return {
      scene,
      gain: groupGain,
      delayInput: delay,
      nodes
    };
  }

  function triggerStep() {
    if (!state.playing || state.mode !== 'synth' || !ctx || !voiceGroup) return;
    if (ctx.state !== 'running') return;

    const scene = voiceGroup.scene;
    const now = ctx.currentTime;
    const step = stepCount++;

    // Subtle deep progressive house low-end pulse on every quarter beat (steps 0, 2, 4, 6)
    if (step % 2 === 0) {
      const kick = ctx.createOscillator();
      const kickGain = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(92, now);
      kick.frequency.exponentialRampToValueAtTime(scene.rootHz, now + 0.14);
      kickGain.gain.setValueAtTime(0.0001, now);
      kickGain.gain.linearRampToValueAtTime(0.18 * (0.7 + scene.pulseDepth), now + 0.012);
      kickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
      kick.connect(kickGain);
      kickGain.connect(voiceGroup.gain);
      kick.start(now);
      kick.stop(now + 0.35);
    }

    // Soft filtered hypnotic pluck on syncopated 8th-note grid
    if (step % 2 === 1 || step % 8 === 0 || step % 8 === 6) {
      const noteHz = scene.arpHz[step % scene.arpHz.length];
      const pluck = ctx.createOscillator();
      const pluckFilter = ctx.createBiquadFilter();
      const pluckGain = ctx.createGain();

      pluck.type = 'triangle';
      pluck.frequency.setValueAtTime(noteHz, now);

      const cutoff = 520 + state.scrollProgress * 900 + (step % 4 === 0 ? 320 : 0);
      pluckFilter.type = 'lowpass';
      pluckFilter.frequency.setValueAtTime(cutoff, now);
      pluckFilter.frequency.exponentialRampToValueAtTime(220, now + 0.28);
      pluckFilter.Q.value = 2.4;

      pluckGain.gain.setValueAtTime(0.0001, now);
      pluckGain.gain.linearRampToValueAtTime(0.048, now + 0.014);
      pluckGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

      pluck.connect(pluckFilter);
      pluckFilter.connect(pluckGain);
      pluckGain.connect(voiceGroup.gain);
      pluckGain.connect(voiceGroup.delayInput);

      pluck.start(now);
      pluck.stop(now + 0.38);
    }
  }

  function startSequencer() {
    stopSequencer();
    const scene = SCENES[state.sceneIndex] || SCENES[0];
    const eighthMs = Math.round((60 / scene.bpm / 2) * 1000);
    stepTimer = window.setInterval(triggerStep, eighthMs);
  }

  function stopSequencer() {
    if (stepTimer) {
      window.clearInterval(stepTimer);
      stepTimer = 0;
    }
  }

  function updateMasterGain(timeConstant = 0.45) {
    if (!ctx || !masterGain) return;
    const target = state.playing ? (state.ducked ? state.volume * 0.14 : state.volume * 0.62) : 0.0001;
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setTargetAtTime(Math.max(0.0001, target), now, timeConstant);
  }

  function updateFilterModulation() {
    if (!ctx || !masterFilter) return;
    const scene = SCENES[state.sceneIndex] || SCENES[0];
    const scrollBoost = state.scrollProgress * 780;
    const pointerBoost = (state.pointerY * 0.5 + 0.5) * 260 + Math.abs(state.pointerX) * 140;
    const targetHz = Math.max(240, Math.min(2600, scene.baseFilter + scrollBoost + pointerBoost));
    masterFilter.frequency.setTargetAtTime(targetHz, ctx.currentTime, 0.22);
  }

  async function ensureExternalTrack(src) {
    if (!trackAudio) {
      trackAudio = document.getElementById('background-track') || new Audio();
      trackAudio.loop = true;
      trackAudio.preload = 'auto';
      trackAudio.playsInline = true;
      trackAudio.crossOrigin = 'anonymous';
    }
    if (trackAudio.getAttribute('src') !== src) {
      trackAudio.src = src;
      trackAudio.load();
    }
    if (ctx && !trackSource && trackBus) {
      try {
        trackSource = ctx.createMediaElementSource(trackAudio);
        trackSource.connect(trackBus);
      } catch {
        // Fallback if media element already connected
      }
    }
  }

  async function start() {
    const src = getConfiguredTrack();
    state.externalSrc = src;

    if (!ensureContext()) {
      state.supported = false;
      emit();
      return false;
    }

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    if (src) {
      state.mode = 'track';
      await ensureExternalTrack(src);
      if (voiceGroup) {
        disposeVoiceGroup(voiceGroup, 0.4);
        voiceGroup = null;
        stopSequencer();
      }
      if (synthBus && trackBus) {
        synthBus.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
        trackBus.gain.setTargetAtTime(1, ctx.currentTime, 0.35);
      }
      try {
        await trackAudio.play();
      } catch {
        // If configured file cannot play, fall back cleanly to live studio signal
        state.mode = 'synth';
      }
    } else {
      state.mode = 'synth';
    }

    if (state.mode === 'synth') {
      if (synthBus && trackBus) {
        trackBus.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
        synthBus.gain.setTargetAtTime(1, ctx.currentTime, 0.3);
      }
      if (!voiceGroup) {
        voiceGroup = buildSceneVoices(SCENES[state.sceneIndex]);
        startSequencer();
      }
    }

    state.playing = true;
    updateFilterModulation();
    updateMasterGain(0.55);
    emit();
    return true;
  }

  function stop() {
    state.playing = false;
    updateMasterGain(0.24);
    stopSequencer();
    if (voiceGroup) {
      const oldGroup = voiceGroup;
      voiceGroup = null;
      disposeVoiceGroup(oldGroup, 0.42);
    }
    if (trackAudio && !trackAudio.paused) {
      window.setTimeout(() => {
        if (!state.playing && trackAudio) trackAudio.pause();
      }, 360);
    }
    emit();
  }

  async function toggle() {
    if (state.playing) {
      stop();
      return false;
    }
    return start();
  }

  async function setScene(indexOrId, { autoStart = false } = {}) {
    let idx = typeof indexOrId === 'number'
      ? ((indexOrId % SCENES.length) + SCENES.length) % SCENES.length
      : SCENES.findIndex(item => item.id === indexOrId);
    if (idx < 0) idx = 0;

    const changed = idx !== state.sceneIndex;
    state.sceneIndex = idx;

    if (autoStart && !state.playing) {
      await start();
      return;
    }

    if (state.playing && state.mode === 'synth' && changed) {
      const previous = voiceGroup;
      voiceGroup = buildSceneVoices(SCENES[state.sceneIndex]);
      if (previous) disposeVoiceGroup(previous, 0.55);
      startSequencer();
      updateFilterModulation();
    }
    emit();
  }

  function nextScene() {
    return setScene(state.sceneIndex + 1, { autoStart: state.playing });
  }

  function prevScene() {
    return setScene(state.sceneIndex - 1, { autoStart: state.playing });
  }

  function setVolume(value) {
    const clamped = Math.max(0, Math.min(1, Number(value)));
    if (!Number.isFinite(clamped)) return;
    state.volume = clamped;
    updateMasterGain(0.12);
    emit();
  }

  function setDucked(ducked) {
    const next = Boolean(ducked);
    if (state.ducked === next) return;
    state.ducked = next;
    updateMasterGain(0.22);
    emit();
  }

  function setScrollProgress(progress) {
    state.scrollProgress = Math.max(0, Math.min(1, Number(progress) || 0));
    updateFilterModulation();
  }

  function setPointer(nx, ny) {
    state.pointerX = Math.max(-1, Math.min(1, Number(nx) || 0));
    state.pointerY = Math.max(-1, Math.min(1, Number(ny) || 0));
    updateFilterModulation();
  }

  function playTransitionTone() {
    if (!state.playing || !ctx || !masterGain || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const freqs = [174.61, 261.63];
    freqs.forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(hz, now + i * 0.08);
      osc.frequency.exponentialRampToValueAtTime(hz * 0.72, now + 0.65 + i * 0.08);
      gain.gain.setValueAtTime(0.0001, now + i * 0.08);
      gain.gain.linearRampToValueAtTime(i === 0 ? 0.08 : 0.032, now + 0.04 + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.68 + i * 0.08);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(now + i * 0.08);
      osc.stop(now + 0.74 + i * 0.08);
    });
  }

  function getEnergy() {
    if (!state.playing || !analyser || !freqData || !ctx || ctx.state !== 'running') {
      return { bass: 0, mid: 0, energy: 0, bins: null };
    }
    analyser.getByteFrequencyData(freqData);
    let bass = 0;
    let mid = 0;
    for (let i = 0; i < 8; i++) bass += freqData[i];
    for (let i = 8; i < 28; i++) mid += freqData[i];
    bass /= (8 * 255);
    mid /= (20 * 255);
    return { bass, mid, energy: bass * 0.65 + mid * 0.35, bins: freqData };
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    listener(snapshot());
    return () => listeners.delete(listener);
  }

  // Mobile-friendly tab backgrounding: suspend cleanly when hidden, resume on return
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) {
      wasPlayingBeforeHide = state.playing;
      if (state.playing) {
        updateMasterGain(0.12);
        if (trackAudio && !trackAudio.paused) trackAudio.pause();
        stopSequencer();
      }
    } else if (wasPlayingBeforeHide && state.playing) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (state.mode === 'track' && trackAudio) trackAudio.play().catch(() => {});
      else if (state.mode === 'synth' && voiceGroup) startSequencer();
      updateMasterGain(0.4);
    }
  });

  window.KEEMZAudio = {
    SCENES,
    start,
    stop,
    toggle,
    setScene,
    nextScene,
    prevScene,
    setVolume,
    setDucked,
    setScrollProgress,
    setPointer,
    playTransitionTone,
    getEnergy,
    getState: snapshot,
    subscribe
  };
})();
