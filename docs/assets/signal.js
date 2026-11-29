/* ==========================================================================
   KEEMZ AUDIO LAB — /signal Exhibition Scroll & Telemetry Controller
   --------------------------------------------------------------------------
   Drives the Cairo live clock, topbar scroll state, scroll progress bar, and
   scroll-scrubbed SVG signal path on `/signal`. Audio is managed centrally
   by window.KEEMZAudio + assets/audio-ui.js.
   ========================================================================== */
(() => {
  'use strict';

  const topbar = document.getElementById('signal-topbar');
  const scrollBar = document.getElementById('signal-scroll-bar');
  const clockEl = document.getElementById('signal-clock');
  const yearEl = document.getElementById('signal-year');
  const pathSection = document.getElementById('signal-path');
  const pathEl = document.querySelector('[data-signal-path]');
  const readoutEl = document.getElementById('signal-readout');
  const beats = Array.from(document.querySelectorAll('[data-signal-beat]'));
  const labels = ['INPUT', 'DESIGN', 'BUILD', 'MIX', 'MASTER'];

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Live Cairo time telemetry
  const cairoFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });

  function updateClock() {
    const now = new Date();
    if (clockEl) clockEl.textContent = `CAIRO ${cairoFormat.format(now)}`;
    if (yearEl) yearEl.textContent = String(now.getFullYear());
  }
  updateClock();
  window.setInterval(updateClock, 1000);

  let pathLength = 0;
  if (pathEl && typeof pathEl.getTotalLength === 'function') {
    pathLength = pathEl.getTotalLength();
    pathEl.style.strokeDasharray = `${pathLength}`;
    pathEl.style.strokeDashoffset = reducedMotion ? '0' : `${pathLength}`;
  }

  let ticking = false;
  function paintScroll() {
    const y = window.scrollY;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);

    if (topbar) topbar.classList.toggle('is-scrolled', y > 28);
    if (scrollBar) scrollBar.style.width = `${Math.min(100, (y / maxScroll) * 100).toFixed(2)}%`;

    const dock = document.querySelector('[data-audio-dock]');
    if (dock) {
      dock.classList.toggle('is-revealed', dock.classList.contains('is-playing') || y > window.innerHeight * 0.42);
    }

    if (pathSection && pathEl && pathLength) {
      const travel = pathSection.offsetHeight - window.innerHeight;
      const progress = reducedMotion
        ? 1
        : Math.max(0, Math.min(1, travel > 0 ? -pathSection.getBoundingClientRect().top / travel : 1));
      pathEl.style.strokeDashoffset = String(pathLength * (1 - progress));
      const activeIndex = Math.min(beats.length - 1, Math.floor(progress * beats.length));
      beats.forEach((node, idx) => node.classList.toggle('is-active', idx <= activeIndex));
      if (readoutEl) {
        const pct = String(Math.round(progress * 100)).padStart(2, '0');
        readoutEl.textContent = `${pct}% / ${labels[activeIndex] || 'MASTER'}`;
      }
    }
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(() => {
      paintScroll();
      ticking = false;
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  paintScroll();
})();
