/* ==========================================================================
   KEEMZ AUDIO LAB — Synchronized Responsive Audio Controls & Live Signal UI
   --------------------------------------------------------------------------
   Binds every sound toggle button, persistent audio dock, live signal scene
   selector, volume control, and reactive spectrum meter on `/` and `/signal`
   to window.KEEMZAudio.
   ========================================================================== */
(() => {
  'use strict';

  const engine = window.KEEMZAudio;
  if (!engine) return;

  const toggleButtons = Array.from(document.querySelectorAll('[data-audio-toggle]'));
  const prevButtons = Array.from(document.querySelectorAll('[data-audio-prev]'));
  const nextButtons = Array.from(document.querySelectorAll('[data-audio-next]'));
  const volumeSliders = Array.from(document.querySelectorAll('[data-audio-volume]'));
  const titleSlots = Array.from(document.querySelectorAll('[data-audio-title]'));
  const metaSlots = Array.from(document.querySelectorAll('[data-audio-meta]'));
  const sceneDeck = document.getElementById('signal-transmissions');
  const meterRoots = Array.from(document.querySelectorAll('[data-audio-meter]'));
  const audioDocks = Array.from(document.querySelectorAll('[data-audio-dock]'));

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Build interactive Live Signal transmission cards in the Listening Room (if present)
  if (sceneDeck) {
    sceneDeck.innerHTML = engine.SCENES.map((scene, index) => `
      <article class="transmission-card" data-scene-card="${index}">
        <div class="transmission-top">
          <span class="transmission-index mono">${scene.index}</span>
          <span class="transmission-badge mono">LIVE WEB AUDIO</span>
        </div>
        <h3 class="transmission-title">${scene.title}</h3>
        <p class="transmission-sub">${scene.subtitle}</p>
        <div class="transmission-foot">
          <span class="transmission-specs mono">${scene.bpm} BPM · ${scene.musicalKey}</span>
          <button class="transmission-play mono" type="button" data-scene-select="${index}" aria-pressed="false">
            <span class="transmission-dot" aria-hidden="true"></span>
            <span class="transmission-label">LISTEN</span>
          </button>
        </div>
      </article>
    `).join('');

    sceneDeck.addEventListener('click', event => {
      const btn = event.target instanceof Element ? event.target.closest('[data-scene-select]') : null;
      if (!btn) return;
      const idx = Number(btn.getAttribute('data-scene-select'));
      const current = engine.getState();
      if (current.playing && current.sceneIndex === idx) {
        engine.stop();
      } else {
        engine.setScene(idx, { autoStart: true });
      }
    });
  }

  toggleButtons.forEach(button => {
    button.addEventListener('click', () => {
      engine.toggle();
    });
  });

  prevButtons.forEach(button => {
    button.addEventListener('click', () => {
      engine.prevScene();
    });
  });

  nextButtons.forEach(button => {
    button.addEventListener('click', () => {
      engine.nextScene();
    });
  });

  volumeSliders.forEach(slider => {
    slider.addEventListener('input', event => {
      const val = Number(event.target.value);
      if (Number.isFinite(val)) engine.setVolume(val / 100);
    });
  });

  // Render reactive state to all controls
  engine.subscribe(state => {
    const labelOn = state.playing;
    const scene = state.scene;

    toggleButtons.forEach(button => {
      button.setAttribute('aria-pressed', String(labelOn));
      button.classList.toggle('is-playing', labelOn);
      const textEl = button.querySelector('[data-audio-label]');
      if (textEl) {
        textEl.textContent = !state.supported
          ? 'AUDIO N/A'
          : (labelOn ? 'SOUND ON' : 'SOUND OFF');
      } else {
        button.setAttribute('aria-label', labelOn ? 'Mute sound' : 'Turn sound on');
      }
    });

    titleSlots.forEach(el => {
      el.textContent = state.mode === 'track'
        ? 'KEEMZ MASTER'
        : `${scene.index} / ${scene.title.toUpperCase()}`;
    });

    metaSlots.forEach(el => {
      el.textContent = state.mode === 'track'
        ? 'ORIGINAL AUDIO'
        : `${scene.bpm} BPM · ${scene.musicalKey.toUpperCase()}`;
    });

    volumeSliders.forEach(slider => {
      slider.value = String(Math.round(state.volume * 100));
    });

    audioDocks.forEach(dock => {
      dock.classList.toggle('is-playing', labelOn);
    });

    if (sceneDeck) {
      const cards = sceneDeck.querySelectorAll('[data-scene-card]');
      cards.forEach((card, idx) => {
        const active = labelOn && state.sceneIndex === idx;
        card.classList.toggle('is-active', active);
        const btn = card.querySelector('[data-scene-select]');
        const lbl = card.querySelector('.transmission-label');
        if (btn) btn.setAttribute('aria-pressed', String(active));
        if (lbl) lbl.textContent = active ? 'ACTIVE' : 'LISTEN';
      });
    }
  });

  // Lightweight CSS transform spectrum bars when playing (paused when idle or reduced-motion)
  let meterRaf = 0;
  function paintMeters() {
    const state = engine.getState();
    if (!state.playing || document.hidden || reducedMotion) {
      meterRoots.forEach(root => {
        root.querySelectorAll('span').forEach(bar => {
          bar.style.transform = 'scaleY(0.2)';
        });
      });
      meterRaf = 0;
      return;
    }
    const { bins, bass, mid } = engine.getEnergy();
    meterRoots.forEach(root => {
      const bars = root.querySelectorAll('span');
      bars.forEach((bar, i) => {
        const level = bins
          ? Math.max(0.18, Math.min(1, (bins[Math.min(bins.length - 1, i * 3 + 1)] / 255) * 1.15))
          : Math.max(0.18, Math.min(1, 0.25 + (i % 2 ? bass : mid) * 0.8));
        bar.style.transform = `scaleY(${level.toFixed(2)})`;
      });
    });
    meterRaf = window.requestAnimationFrame(paintMeters);
  }

  engine.subscribe(state => {
    if (state.playing && !reducedMotion && !meterRaf && meterRoots.length) {
      meterRaf = window.requestAnimationFrame(paintMeters);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && engine.getState().playing && !reducedMotion && !meterRaf && meterRoots.length) {
      meterRaf = window.requestAnimationFrame(paintMeters);
    }
  });
})();
