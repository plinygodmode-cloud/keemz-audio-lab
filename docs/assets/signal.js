(() => {
  const audio = document.getElementById('background-track');
  const button = document.getElementById('music-toggle');
  if (!audio || !button) return;
  // The actual user master/sample is intentionally not replaced with generated audio.
  // Set this to the uploaded KEEMZ sample path once that file is supplied.
  const samplePath = document.documentElement.dataset.backgroundAudio || '';
  let ready = false;
  if (samplePath) { audio.src = samplePath; audio.load(); ready = true; }
  const label = (on) => {
    button.setAttribute('aria-pressed', String(on));
    button.childNodes[0].textContent = on ? 'SOUND ON ' : 'SOUND OFF ';
  };
  button.addEventListener('click', async () => {
    if (!ready) { button.textContent = 'ADD YOUR SAMPLE'; return; }
    if (audio.paused) {
      try { await audio.play(); label(true); } catch { label(false); }
    } else { audio.pause(); label(false); }
  });
  // Try playback on page entry; mobile browsers may require the visible button tap.
  if (ready) audio.play().then(() => label(true)).catch(() => label(false));
})();
