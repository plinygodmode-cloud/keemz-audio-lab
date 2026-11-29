(() => {
  'use strict';
  const canvas = document.getElementById('signal-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  const clock = document.getElementById('signal-clock');
  const soundButton = document.getElementById('sound-toggle');
  const interactionCopy = document.getElementById('interaction-copy');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  let width = 0, height = 0, dpr = 1, frame = 0, running = false;
  let points = [], pointer = { x: -1000, y: -1000 }, smooth = { x: -1000, y: -1000 };
  let pressed = false, breath = 0, scroll = 0, audio = null;
  const rand = (min, max) => min + Math.random() * (max - min);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function resize() {
    width = innerWidth; height = innerHeight; dpr = Math.min(devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = width < 700 ? 620 : Math.min(1550, Math.round(width * height / 620));
    points = Array.from({ length: count }, (_, i) => {
      const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random());
      return { x: width * .5 + Math.cos(a) * r * width * .58, y: height * .48 + Math.sin(a) * r * height * .42, ox: 0, oy: 0, seed: rand(0, 10), size: rand(.35, 1.35), hue: Math.random() };
    });
    draw(0);
  }

  function draw(time) {
    ctx.clearRect(0, 0, width, height);
    const t = time * .00022;
    const cx = width * (.5 + Math.sin(t * .7) * .035), cy = height * (.48 + Math.cos(t * .55) * .035);
    smooth.x += (pointer.x - smooth.x) * .035; smooth.y += (pointer.y - smooth.y) * .035;
    breath += ((pressed ? 1 : 0) - breath) * .035;
    const inhale = breath * 34;
    const scrollShift = scroll * .00035;
    const px = smooth.x, py = smooth.y;
    const maxRadius = Math.max(width, height) * .58;
    ctx.globalCompositeOperation = 'lighter';
    for (const p of points) {
      const dx = p.x - cx, dy = p.y - cy;
      const distance = Math.sqrt(dx * dx + dy * dy) || 1;
      const angle = Math.atan2(dy, dx);
      const wave = Math.sin(distance * .012 - t * 3 + p.seed) * 8 + Math.cos(angle * 5 + t * 1.5) * 5;
      const field = Math.exp(-Math.hypot(p.x - px, p.y - py) / 155) * (coarse ? 0 : 32);
      const radius = distance + wave + inhale + field;
      const x = cx + Math.cos(angle + Math.sin(t + p.seed) * .025) * radius;
      const y = cy + Math.sin(angle + Math.cos(t * .8 + p.seed) * .025) * radius * .68;
      const edge = clamp(1 - distance / maxRadius, .08, 1);
      const alpha = (.12 + edge * .52) * (p.hue > .965 ? 1.2 : .72);
      ctx.fillStyle = p.hue > .965 ? `rgba(255,74,23,${alpha})` : `rgba(225,222,211,${alpha})`;
      ctx.beginPath(); ctx.arc(x, y, p.size * (1 + breath * .65), 0, Math.PI * 2); ctx.fill();
    }
    // Fine connective threads make the field feel like a breathing signal map.
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = `rgba(232,229,220,${.025 + breath * .025})`; ctx.lineWidth = .55;
    for (let i = 0; i < points.length; i += 13) {
      const p = points[i], q = points[(i + 17) % points.length];
      const x1 = p.x + Math.sin(t + p.seed) * 9, y1 = p.y + Math.cos(t + p.seed) * 9;
      const x2 = q.x + Math.sin(t + q.seed) * 9, y2 = q.y + Math.cos(t + q.seed) * 9;
      if (Math.hypot(x2 - x1, y2 - y1) < 90) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
    }
  }
  function tick(time) { if (!running) return; draw(time); frame = requestAnimationFrame(tick); }
  function start() { if (running || reduceMotion || document.hidden) return; running = true; frame = requestAnimationFrame(tick); }
  function stop() { running = false; cancelAnimationFrame(frame); }
  function updateClock() {
    const now = new Date();
    const stamp = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(now);
    if (clock) clock.innerHTML = `TIME ON SOUND<br>${stamp} UTC`;
    const year = document.getElementById('signal-year'); if (year) year.textContent = String(now.getFullYear());
  }
  function setPressed(value) { pressed = value; if (interactionCopy) interactionCopy.textContent = value ? 'FIELD EXPANDING · RELEASE TO LET THE SIGNAL SETTLE' : 'MOVE TO DISTURB THE FIELD · HOLD TO BREATHE IN, RELEASE'; }
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', e => { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });
  window.addEventListener('pointerdown', e => { if (e.target.closest('a,button')) return; setPressed(true); }, { passive: true });
  window.addEventListener('pointerup', () => setPressed(false), { passive: true });
  window.addEventListener('pointercancel', () => setPressed(false), { passive: true });
  window.addEventListener('scroll', () => { scroll = window.scrollY; }, { passive: true });
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start());
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => entries[0].isIntersecting ? start() : stop());
    observer.observe(canvas);
  }
  soundButton?.addEventListener('click', () => {
    if (!audio) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) { soundButton.textContent = 'SOUND UNAVAILABLE'; return; }
      audio = new AudioContext();
      const master = audio.createGain(); master.gain.value = 0; master.connect(audio.destination);
      const filter = audio.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 180; filter.connect(master);
      [55, 82.41].forEach((frequency, i) => { const osc = audio.createOscillator(); const gain = audio.createGain(); osc.type = 'sine'; osc.frequency.value = frequency; gain.gain.value = i ? .22 : .34; osc.connect(gain); gain.connect(filter); osc.start(); });
      audio.master = master;
    }
    const on = soundButton.getAttribute('aria-pressed') !== 'true';
    if (audio.state === 'suspended') audio.resume();
    audio.master.gain.setTargetAtTime(on ? .075 : 0, audio.currentTime, .22);
    soundButton.setAttribute('aria-pressed', String(on)); soundButton.innerHTML = `${on ? 'SOUND ON' : 'SOUND OFF'} <i aria-hidden="true">◖</i>`;
  });
  resize(); updateClock(); window.setInterval(updateClock, 1000); start();
})();
