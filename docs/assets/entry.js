/* ==========================================================================
   KEEMZ AUDIO LAB — Interactive Terminal Entry Sequence
   --------------------------------------------------------------------------
   Preserves the Cairo clock + studio boot terminal on `/`, integrates with
   the unified KEEMZAudio engine (iOS/Android gesture-safe), triggers the
   WebGL2 portrait assembly upon entry, and skips automatically when deep-
   linking directly to a page section (e.g. /#store or /#contact).
   ========================================================================== */
(() => {
  'use strict';

  const screen = document.getElementById('entry-screen');
  const enter = document.getElementById('entry-enter');
  const soundBtn = document.getElementById('entry-sound');
  const clock = document.getElementById('entry-clock');
  const date = document.getElementById('entry-date');
  const progress = document.getElementById('entry-progress');
  if (!screen || !enter) return;

  const root = document.documentElement;
  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // If visitor navigated directly to an anchor (#work, #store, #contact, etc.),
  // bypass the entry gate so in-page navigation from /signal or /licensing lands cleanly.
  const deepHash = window.location.hash && window.location.hash.length > 1 && window.location.hash !== '#top';
  if (deepHash) {
    screen.hidden = true;
    screen.setAttribute('aria-hidden', 'true');
    root.classList.remove('entry-active');
    window.KEEMZScene?.triggerAssembly?.();
    return;
  }

  root.classList.add('entry-active');

  const cairoTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });
  const cairoDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });

  function updateClock() {
    const now = new Date();
    if (clock) clock.textContent = cairoTime.format(now);
    if (date) date.textContent = cairoDate.format(now).toUpperCase();
  }
  updateClock();
  const clockTimer = window.setInterval(updateClock, 1000);

  let soundPreference = true;
  let entered = false;

  function renderSoundPref() {
    if (!soundBtn) return;
    soundBtn.textContent = soundPreference ? 'AUDIO: ON' : 'AUDIO: OFF';
    soundBtn.setAttribute('aria-pressed', String(soundPreference));
  }

  soundBtn?.addEventListener('click', () => {
    soundPreference = !soundPreference;
    renderSoundPref();
  });

  function enterExperience() {
    if (entered) return;
    entered = true;
    window.clearInterval(clockTimer);

    if (soundPreference && window.KEEMZAudio) {
      window.KEEMZAudio.start().then(started => {
        if (started) window.KEEMZAudio.playTransitionTone();
      });
    }

    screen.classList.add('is-leaving');
    root.classList.remove('entry-active');

    // Trigger dynamic light-particle portrait assembly as the veil lifts
    window.setTimeout(() => {
      window.KEEMZScene?.triggerAssembly?.();
    }, reducedMotion ? 0 : 120);

    window.setTimeout(() => {
      screen.hidden = true;
      screen.setAttribute('aria-hidden', 'true');
    }, reducedMotion ? 20 : 950);
  }

  enter.addEventListener('click', enterExperience);

  window.addEventListener('keydown', event => {
    if (!entered && (event.key === 'Enter' || event.key === ' ')) {
      if (event.target === soundBtn) return;
      event.preventDefault();
      if (!enter.disabled) enterExperience();
    }
  });

  // Boot progress: snappy & responsive (1.45s desktop, 80ms reduced-motion)
  screen.classList.add('is-booting');
  window.setTimeout(() => {
    screen.classList.add('is-ready');
    enter.disabled = false;
    if (progress) progress.setAttribute('aria-valuenow', '100');
  }, reducedMotion ? 80 : 1450);

  renderSoundPref();
})();
