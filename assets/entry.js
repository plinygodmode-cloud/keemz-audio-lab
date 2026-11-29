/* ==========================================================================
   KEEMZ AUDIO LAB — Live Cairo Studio Clock & Hero Telemetry
   --------------------------------------------------------------------------
   No blocking preloader veil: the opening frame immediately reveals KEEMZ's
   138,000-particle WebGL2 portrait assembling over the monumental Bodoni
   wordmark. This lightweight module keeps the live Cairo studio clock ticking
   and coordinates subtle dock visibility as the visitor explores.
   ========================================================================== */
(() => {
  'use strict';

  const clock = document.getElementById('entry-clock');
  if (clock) {
    const cairoTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    const tick = () => {
      clock.textContent = `${cairoTime.format(new Date())} EET`;
    };
    tick();
    window.setInterval(tick, 1000);
  }

  // Keep the studio audio dock discreetly tucked on the opening hero frame until
  // scrolled past the portrait or explicitly playing audio, preserving a pure,
  // uncluttered artistic first impression.
  const dock = document.querySelector('[data-audio-dock]');
  if (dock) {
    const syncDockReveal = () => {
      const playing = dock.classList.contains('is-playing');
      const pastHero = window.scrollY > window.innerHeight * 0.42;
      dock.classList.toggle('is-revealed', playing || pastHero);
    };
    window.addEventListener('scroll', syncDockReveal, { passive: true });
    window.KEEMZAudio?.subscribe?.(syncDockReveal);
    syncDockReveal();
  }
})();
