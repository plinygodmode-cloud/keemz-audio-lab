/* ==========================================================================
   KEEMZ AUDIO LAB — Sample Vault Explorer & Preview Engine
   --------------------------------------------------------------------------
   Loads `/api/vault`, renders Sample Pack cards with bespoke artwork,
   category filters, instant search, license badges, individual WAV preview
   playback with interactive canvas waveform visualization, BPM/key badges,
   authorized download gating, and resilient handling of missing audio files.
   ========================================================================== */
(() => {
  'use strict';

  const root = document.getElementById('vault-explorer');
  if (!root) return;

  const htmlEscapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = v => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, c => htmlEscapes[c]);

  const icoPlay = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.5 3.2v9.6L12.5 8z" fill="currentColor" stroke="none"/></svg>';
  const icoPause = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="4" y="3.2" width="2.8" height="9.6" fill="currentColor" stroke="none"/><rect x="9.2" y="3.2" width="2.8" height="9.6" fill="currentColor" stroke="none"/></svg>';
  const icoDownload = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2.5v7.5M5 7.5L8 10.5l3-3M3 13h10"/></svg>';
  const icoLock = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
  const icoSearch = '<svg class="ico" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="8.6" cy="8.6" r="5.6"/><path d="m13 13 4 4"/></svg>';

  const state = {
    status: 'loading',
    vault: null,
    category: 'All',
    query: '',
    packId: '',
    playingSampleId: null,
    progress: 0,
    duration: 0,
    currentTime: 0,
    missingSampleIds: new Set(),
    sampleErrors: new Map()
  };

  let audioEl = null;
  let rafId = 0;

  function formatDuration(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const whole = Math.floor(sec);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  }

  const SAFE_SIGNED_DOWNLOAD_ROUTE = /^\/api\/download\?token=[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}$/;

  function canDownloadSample(sample) {
    if (!sample) return false;
    return (
      sample.canDownload === true &&
      sample.assetStatus === 'ready' &&
      sample.licenseStatus === 'cleared_for_download' &&
      typeof sample.downloadUrl === 'string' &&
      SAFE_SIGNED_DOWNLOAD_ROUTE.test(sample.downloadUrl)
    );
  }

  function formatMoney(cents, currency) {
    if (!Number.isFinite(Number(cents)) || Number(cents) <= 0) return '';
    const amount = (Number(cents) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
    return `${amount} ${currency || 'EGP'}`;
  }

  function filteredData() {
    const vault = state.vault || { packs: [], samples: [], categories: ['All'] };
    const q = state.query.trim().toLowerCase();
    const matchText = parts => !q || parts.filter(Boolean).join(' ').toLowerCase().includes(q);

    const packs = (vault.packs || []).filter(pack => {
      if (state.packId && pack.id !== state.packId) return false;
      if (state.category !== 'All' && !(pack.categories || []).includes(state.category)) return false;
      return matchText([
        pack.name,
        pack.artist,
        pack.description,
        pack.format,
        pack.licenseLabel,
        ...(pack.categories || []),
        ...(pack.inventory?.breakdown || [])
      ]);
    });

    const samples = (vault.samples || []).filter(sample => {
      if (state.packId && sample.packId !== state.packId) return false;
      if (state.category !== 'All' && sample.category !== state.category) return false;
      return matchText([
        sample.title,
        sample.filename,
        sample.packName,
        sample.category,
        sample.bpm ? `${sample.bpm} bpm` : '',
        sample.musicalKey || ''
      ]);
    });

    return { packs, samples };
  }

  function stopPreview() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.removeAttribute('src');
        audioEl.load();
      } catch {
        /* ignore cleanup errors in restricted runtimes */
      }
      audioEl = null;
    }
    state.playingSampleId = null;
    state.progress = 0;
    state.currentTime = 0;
    window.KEEMZAudio?.setDucked?.(false);
    updateSampleRowStates();
  }

  function markSampleMissing(sampleId, reason) {
    state.missingSampleIds.add(sampleId);
    state.sampleErrors.set(sampleId, reason || 'Audio preview file is missing or could not be loaded.');
    if (state.playingSampleId === sampleId) {
      stopPreview();
    } else {
      updateSampleRowStates();
    }
  }

  function paintWaveform(canvas, peaks, progress, isPlaying, isMissing) {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bars = Array.isArray(peaks) && peaks.length ? peaks : Array.from({ length: 40 }, (_, i) => {
      const wave = 0.28 + Math.abs(Math.sin(i * 0.48 + 0.6) * Math.cos(i * 0.21)) * 0.58;
      return Math.round(wave * 100) / 100;
    });

    const gap = 2;
    const barW = Math.max(2, (w - gap * (bars.length - 1)) / bars.length);
    const midY = h / 2;
    const activeBars = Math.floor(progress * bars.length);

    bars.forEach((amp, i) => {
      const barH = Math.max(4, amp * (h - 6));
      const x = i * (barW + gap);
      const y = midY - barH / 2;
      if (isMissing) {
        ctx.fillStyle = 'rgba(255, 118, 102, 0.28)';
      } else if (i <= activeBars && progress > 0) {
        ctx.fillStyle = isPlaying ? '#e6c68a' : '#d4af74';
      } else {
        ctx.fillStyle = 'rgba(242, 235, 224, 0.22)';
      }
      ctx.fillRect(x, y, barW, barH);
    });
  }

  function updateSampleRowStates() {
    const listEl = root.querySelector('[data-vault-samples]');
    if (!listEl) return;
    const samples = state.vault?.samples || [];
    const byId = new Map(samples.map(s => [s.id, s]));

    listEl.querySelectorAll('[data-sample-row]').forEach(row => {
      const id = row.getAttribute('data-sample-row');
      const sample = byId.get(id);
      const isPlaying = state.playingSampleId === id;
      const isMissing = state.missingSampleIds.has(id) || !sample?.previewUrl || sample?.assetStatus === 'missing';
      row.classList.toggle('is-playing', isPlaying);
      row.classList.toggle('is-missing', isMissing);

      const btn = row.querySelector('[data-sample-play]');
      if (btn) {
        btn.setAttribute('aria-pressed', String(isPlaying));
        btn.innerHTML = isPlaying ? icoPause : icoPlay;
        btn.setAttribute('aria-label', `${isPlaying ? 'Pause' : 'Play'} ${sample?.title || 'sample'}`);
      }

      const canvas = row.querySelector('canvas.vault-waveform');
      paintWaveform(canvas, sample?.peaks, isPlaying ? state.progress : 0, isPlaying, isMissing);

      const timeEl = row.querySelector('[data-sample-time]');
      if (timeEl) {
        const dur = isPlaying && state.duration ? state.duration : (sample?.durationSec || 0);
        const cur = isPlaying ? state.currentTime : 0;
        timeEl.textContent = dur ? `${formatDuration(cur)} / ${formatDuration(dur)}` : '--:--';
      }

      const errEl = row.querySelector('[data-sample-error]');
      if (errEl) {
        const msg = state.sampleErrors.get(id) || (!sample?.previewUrl ? 'Audio preview file not yet synced.' : '');
        errEl.textContent = msg;
        errEl.hidden = !msg;
      }
    });
  }

  function tickPlayback() {
    if (!audioEl || !state.playingSampleId) {
      rafId = 0;
      return;
    }
    const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : state.duration;
    state.duration = dur || 0;
    state.currentTime = audioEl.currentTime || 0;
    state.progress = dur > 0 ? Math.max(0, Math.min(1, audioEl.currentTime / dur)) : 0;
    updateSampleRowStates();
    if (!audioEl.paused && !audioEl.ended) {
      rafId = window.requestAnimationFrame(tickPlayback);
    } else {
      rafId = 0;
    }
  }

  function playSample(sampleId) {
    const sample = (state.vault?.samples || []).find(s => s.id === sampleId);
    if (!sample) return { ok: false, reason: 'Sample not found.' };

    if (state.playingSampleId === sampleId && audioEl) {
      if (audioEl.paused) {
        audioEl.play().catch(() => markSampleMissing(sampleId, 'Playback blocked by browser. Tap play again.'));
        rafId = window.requestAnimationFrame(tickPlayback);
      } else {
        stopPreview();
      }
      return { ok: true };
    }

    stopPreview();

    if (!sample.previewUrl || sample.assetStatus === 'missing') {
      markSampleMissing(sampleId, 'Audio file is missing or not yet synced from the studio archive.');
      return { ok: false, reason: 'missing_audio' };
    }

    // Coordinate with other studio audio sources
    window.KEEMZSoundCloud?.pause?.();
    window.KEEMZAudio?.setDucked?.(true);

    const AudioCtor = window.Audio;
    if (typeof AudioCtor !== 'function') {
      markSampleMissing(sampleId, 'HTML5 audio playback is not available in this environment.');
      return { ok: false, reason: 'unsupported' };
    }

    const audio = new AudioCtor();
    audio.preload = 'metadata';
    audio.src = sample.previewUrl;
    audioEl = audio;
    state.playingSampleId = sampleId;
    state.duration = sample.durationSec || 0;
    state.currentTime = 0;
    state.progress = 0;
    state.sampleErrors.delete(sampleId);
    state.missingSampleIds.delete(sampleId);

    audio.addEventListener('loadedmetadata', () => {
      if (audioEl !== audio) return;
      state.duration = Number.isFinite(audio.duration) ? audio.duration : (sample.durationSec || 0);
      updateSampleRowStates();
    });
    audio.addEventListener('ended', () => {
      if (audioEl !== audio) return;
      stopPreview();
    });
    audio.addEventListener('error', () => {
      if (audioEl !== audio) return;
      markSampleMissing(sampleId, 'Audio file could not be loaded (missing or unsupported format).');
    });

    updateSampleRowStates();
    try {
      const promise = audio.play();
      if (promise && typeof promise.then === 'function') {
        promise.then(
          () => {
            if (audioEl === audio) rafId = window.requestAnimationFrame(tickPlayback);
          },
          () => {
            if (audioEl === audio) {
              markSampleMissing(sampleId, 'Preview playback failed or audio file is missing.');
            }
          }
        );
      }
    } catch {
      markSampleMissing(sampleId, 'Preview playback failed or audio file is missing.');
      return { ok: false, reason: 'play_error' };
    }
    return { ok: true };
  }

  function seekSample(sampleId, ratio) {
    if (state.playingSampleId !== sampleId || !audioEl) return;
    const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
    const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : state.duration;
    if (dur > 0) {
      audioEl.currentTime = clamped * dur;
      state.currentTime = audioEl.currentTime;
      state.progress = clamped;
      updateSampleRowStates();
    }
  }

  function renderPackCard(pack) {
    const isRestricted = pack.licenseStatus === 'license_review_required';
    const isSynced = pack.assetStatus === 'ready';
    const isSelected = state.packId === pack.id;
    const statusClass = isRestricted ? 'is-restricted' : (isSynced ? 'is-ready' : 'is-pending');

    return `
      <article class="vault-pack-card ${statusClass}${isSelected ? ' is-selected' : ''}" data-vault-pack="${esc(pack.id)}">
        <div class="vault-pack-cover">
          <img src="${esc(pack.artwork)}" alt="${esc(pack.name)} artwork" width="600" height="600" loading="lazy" decoding="async">
          <span class="vault-pack-code mono">${esc(pack.code)}</span>
          <span class="vault-license-pill mono ${statusClass}">${esc(pack.licenseLabel)}</span>
        </div>

        <div class="vault-pack-body">
          <div class="vault-pack-meta mono">
            <span>${esc(pack.inventory?.wavFiles || 0)} WAV</span>
            <span>~${esc(pack.inventory?.approximateSizeMb || 0)} MB</span>
            <span>${esc(pack.format)}</span>
          </div>
          <h3 class="vault-pack-title">${esc(pack.name)}</h3>
          <p class="vault-pack-desc">${esc(pack.description)}</p>

          ${
            pack.inventory?.breakdown?.length
              ? `<ul class="vault-pack-list">${pack.inventory.breakdown.map(line => `<li>${esc(line)}</li>`).join('')}</ul>`
              : ''
          }

          ${
            isRestricted && pack.restrictionReason
              ? `<p class="vault-restriction-note mono">${icoLock}<span>${esc(pack.restrictionReason)}</span></p>`
              : ''
          }

          <div class="vault-pack-cats">
            ${(pack.categories || []).map(cat => `<span class="mono">${esc(cat)}</span>`).join('')}
          </div>
        </div>

        <div class="vault-pack-foot">
          <button class="vault-btn-filter mono" type="button" data-pack-select="${esc(pack.id)}" aria-pressed="${String(isSelected)}">
            ${isSelected ? 'SHOWING PACK' : 'FILTER PACK'}
          </button>
          ${
            isRestricted
              ? `<span class="vault-btn-locked mono" aria-label="Downloads blocked pending license review">${icoLock}<span>LICENSE REVIEW</span></span>`
              : pack.storeAvailable && pack.storeProductId
                ? `<button class="vault-btn-dl mono" type="button" data-vault-buy="${esc(pack.storeProductId)}">${icoDownload}<span>${pack.storePriceMinor ? `BUY · ${esc(formatMoney(pack.storePriceMinor, pack.storeCurrency))}` : 'BUY LICENSED PACK'}</span></button>`
                : `<button class="vault-btn-locked mono" type="button" disabled aria-disabled="true" title="Full downloads unlock exclusively through verified Paymob checkout and expiring signed Cloudflare R2 links (/api/download).">${icoLock}<span>SIGNED R2 · CHECKOUT PENDING</span></button>`
          }
        </div>
      </article>
    `;
  }

  function renderSampleRow(sample) {
    const downloadable = canDownloadSample(sample);
    const isPlaying = state.playingSampleId === sample.id;
    const isMissing = state.missingSampleIds.has(sample.id) || !sample.previewUrl || sample.assetStatus === 'missing';
    const metaBadges = [
      `<span class="vault-badge mono">${esc(sample.category)}</span>`,
      sample.bpm ? `<span class="vault-badge mono">${esc(sample.bpm)} BPM</span>` : '',
      sample.musicalKey ? `<span class="vault-badge mono">${esc(sample.musicalKey)}</span>` : '',
      sample.sampleRate ? `<span class="vault-badge mono">${Math.round(sample.sampleRate / 1000)}kHz</span>` : ''
    ].filter(Boolean).join('');

    const pack = (state.vault?.packs || []).find(p => p.id === sample.packId);
    const dlControl = downloadable
      ? `<a class="vault-sample-dl mono" href="${esc(sample.downloadUrl)}" rel="noopener noreferrer" aria-label="Download ${esc(sample.title)} via signed R2">${icoDownload}<span>SIGNED R2</span></a>`
      : sample.licenseStatus === 'license_review_required'
        ? `<button class="vault-sample-dl is-locked mono" type="button" disabled aria-disabled="true" title="${esc(sample.downloadBlockReason || 'Download blocked pending license review')}">${icoLock}<span>BLOCKED</span></button>`
        : pack?.storeAvailable && pack?.storeProductId
          ? `<button class="vault-sample-dl mono" type="button" data-vault-buy="${esc(pack.storeProductId)}" title="Purchase pack via Paymob to receive an expiring signed R2 download link">${icoDownload}<span>UNLOCK PACK</span></button>`
          : `<button class="vault-sample-dl is-locked mono" type="button" disabled aria-disabled="true" title="${esc(sample.downloadBlockReason || 'Full WAV downloads require verified Paymob payment and signed R2 delivery via /api/download')}">${icoLock}<span>PREVIEW</span></button>`;

    return `
      <article class="vault-sample-row${isPlaying ? ' is-playing' : ''}${isMissing ? ' is-missing' : ''}" data-sample-row="${esc(sample.id)}">
        <button class="vault-sample-play" type="button" data-sample-play="${esc(sample.id)}" aria-pressed="${String(isPlaying)}" aria-label="Play ${esc(sample.title)}">
          ${isPlaying ? icoPause : icoPlay}
        </button>

        <div class="vault-sample-info">
          <div class="vault-sample-head">
            <h4 class="vault-sample-title">${esc(sample.title)}</h4>
            <span class="vault-sample-pack mono">${esc(sample.packName)}</span>
          </div>
          <div class="vault-sample-badges">${metaBadges}</div>
          <p class="vault-sample-error mono" data-sample-error role="status" aria-live="polite" ${isMissing ? '' : 'hidden'}>${esc(state.sampleErrors.get(sample.id) || (!sample.previewUrl ? 'Audio preview file not yet synced.' : ''))}</p>
        </div>

        <div class="vault-wave-box">
          <canvas class="vault-waveform" data-wave-for="${esc(sample.id)}" width="240" height="40" aria-label="Waveform for ${esc(sample.title)}"></canvas>
          <span class="vault-sample-time mono" data-sample-time>${sample.durationSec ? `0:00 / ${formatDuration(sample.durationSec)}` : '--:--'}</span>
        </div>

        <div class="vault-sample-actions">
          ${dlControl}
        </div>
      </article>
    `;
  }

  function renderContent() {
    const packGrid = root.querySelector('[data-vault-packs]');
    const sampleList = root.querySelector('[data-vault-samples]');
    const summaryEl = root.querySelector('[data-vault-count]');
    if (!packGrid || !sampleList) return;

    const { packs, samples } = filteredData();
    if (summaryEl) {
      summaryEl.textContent = `${packs.length} ${packs.length === 1 ? 'pack' : 'packs'} · ${samples.length} synced WAV ${samples.length === 1 ? 'preview' : 'previews'}`;
    }

    if (!packs.length) {
      packGrid.innerHTML = `<div class="vault-empty">
        <b>No sample packs match this filter.</b>
        <small>Clear your search query or switch back to All categories.</small>
        <button class="vault-btn-filter mono" type="button" data-vault-reset>RESET FILTERS</button>
      </div>`;
    } else {
      packGrid.innerHTML = packs.map(renderPackCard).join('');
    }

    const totalSamplesInManifest = (state.vault?.samples || []).length;
    if (!totalSamplesInManifest) {
      const sync = state.vault?.syncStatus || {};
      sampleList.innerHTML = `
        <div class="vault-sync-card">
          <div class="vault-sync-head">
            <span class="mono vault-sync-kicker">INDIVIDUAL WAV PREVIEW DECK</span>
            <span class="mono vault-sync-badge">0 / ${esc(sync.originalCatalogedWavCount || 523)} ORIGINAL WAVS SYNCED</span>
          </div>
          <h4>Original Mac WAV files are not accessible from this cloud environment.</h4>
          <p>
            Zero audio files were fabricated. Once the studio Mac archive is verified with the read-only CLI
            (<code>node scripts/ingest-mac-samples.js --dry-run</code> then <code>--write --preview-base &lt;url&gt;</code>)
            and previews are uploaded, individual WAV waveforms and play controls populate here. Full pack downloads
            always stay behind verified Paymob checkout and expiring signed Cloudflare R2 links (<code>/api/download</code>).
          </p>
          <div class="vault-sync-stats mono">
            <span>50 DRUM LOOPS</span>
            <span>40 BASS LOOPS</span>
            <span>40 SYNTH LOOPS</span>
            <span>20 FX</span>
            <span>+ 373 VOL.1 &amp; REVIVAL WAVS</span>
          </div>
        </div>
      `;
    } else if (!samples.length) {
      sampleList.innerHTML = `<div class="vault-empty">
        <b>No individual WAV previews match that filter.</b>
        <small>Try a different keyword, BPM, musical key, or category.</small>
      </div>`;
    } else {
      sampleList.innerHTML = samples.map(renderSampleRow).join('');
      updateSampleRowStates();
    }
  }

  function renderShell() {
    if (state.status === 'loading') {
      root.innerHTML = `<div class="store-state"><span class="loader" aria-hidden="true"></span><span>Loading Sample Vault index…</span></div>`;
      return;
    }
    if (state.status === 'error' || !state.vault) {
      root.innerHTML = `<div class="store-state">
        <b>Sample Vault index could not be loaded.</b>
        <small>The vault endpoint did not respond. Try again, or contact the studio directly.</small>
        <button class="button retry" type="button" data-vault-retry>Try again</button>
      </div>`;
      return;
    }

    const categories = state.vault.categories || ['All'];
    const sync = state.vault.syncStatus || {};

    root.innerHTML = `
      <div class="vault-summary-bar">
        <div class="vault-stat">
          <strong class="mono">${esc(sync.originalCatalogedWavCount || 523)}</strong>
          <span class="mono">ORIGINAL KEEMZ WAVS CATALOGED</span>
        </div>
        <div class="vault-stat">
          <strong class="mono">${esc(sync.syncedSampleCount || 0)}</strong>
          <span class="mono">PREVIEWS SYNCED TO CLOUD</span>
        </div>
        <div class="vault-stat">
          <strong class="mono">${esc(sync.restrictedCatalogedWavCount || 109)}</strong>
          <span class="mono">QUARANTINED (LICENSE REVIEW)</span>
        </div>
        <div class="vault-stat vault-stat--status">
          <strong class="mono" data-vault-count></strong>
          <span class="mono">LICENSING &amp; PERMISSIONS ENFORCED</span>
        </div>
      </div>

      <div class="vault-toolbar">
        <div class="filter-row vault-filter-row" role="group" aria-label="Filter Sample Vault by category">
          ${categories
            .map(
              cat => `<button type="button" class="filter-chip" data-vault-cat="${esc(cat)}" aria-pressed="${String(
                state.category === cat
              )}">${esc(cat)}</button>`
            )
            .join('')}
        </div>

        <div class="search-field vault-search-field">
          ${icoSearch}
          <input id="vault-search" type="search" value="${esc(state.query)}" placeholder="Search packs, drums, BPM, key…" aria-label="Search Sample Vault" autocomplete="off" spellcheck="false">
        </div>
      </div>

      <div class="vault-pack-grid" data-vault-packs></div>

      <div class="vault-samples-wrap">
        <div class="vault-samples-head">
          <span class="mono">WAV PREVIEW BROWSER &amp; WAVEFORMS</span>
          <span class="mono">PLAYBACK · BPM / KEY · LICENSE-GATED DOWNLOADS</span>
        </div>
        <div class="vault-sample-list" data-vault-samples></div>
      </div>
    `;

    renderContent();
  }

  root.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const catBtn = target.closest('[data-vault-cat]');
    if (catBtn) {
      state.category = catBtn.getAttribute('data-vault-cat') || 'All';
      root.querySelectorAll('[data-vault-cat]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn === catBtn));
      });
      renderContent();
      return;
    }

    const packBtn = target.closest('[data-pack-select]');
    if (packBtn) {
      const id = packBtn.getAttribute('data-pack-select') || '';
      state.packId = state.packId === id ? '' : id;
      renderContent();
      return;
    }

    if (target.closest('[data-vault-reset]')) {
      state.category = 'All';
      state.query = '';
      state.packId = '';
      const input = root.querySelector('#vault-search');
      if (input) input.value = '';
      root.querySelectorAll('[data-vault-cat]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.getAttribute('data-vault-cat') === 'All'));
      });
      renderContent();
      return;
    }

    if (target.closest('[data-vault-retry]')) {
      loadVaultFromApi();
      return;
    }

    const buyBtn = target.closest('[data-vault-buy]');
    if (buyBtn) {
      const productId = buyBtn.getAttribute('data-vault-buy') || '';
      if (productId && window.KEEMZStore?.addToBag?.(productId)) {
        return;
      }
      document.getElementById('store-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const playBtn = target.closest('[data-sample-play]');
    if (playBtn) {
      playSample(playBtn.getAttribute('data-sample-play'));
      return;
    }

    const canvas = target.closest('canvas.vault-waveform');
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0;
      const sampleId = canvas.getAttribute('data-wave-for');
      if (sampleId && state.playingSampleId === sampleId) {
        seekSample(sampleId, ratio);
      } else if (sampleId) {
        playSample(sampleId);
      }
    }
  });

  root.addEventListener('input', event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.id !== 'vault-search') return;
    state.query = target.value.slice(0, 80);
    renderContent();
  });

  function loadData(payload) {
    state.vault = payload;
    state.status = 'ready';
    renderShell();
  }

  async function loadVaultFromApi() {
    state.status = 'loading';
    renderShell();
    try {
      const res = await fetch('/api/vault', { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`Vault responded ${res.status}`);
      const data = await res.json();
      loadData(data);
    } catch {
      state.status = 'error';
      renderShell();
    }
  }

  loadVaultFromApi();

  window.KEEMZVault = {
    getState: () => ({
      status: state.status,
      category: state.category,
      query: state.query,
      packId: state.packId,
      playingSampleId: state.playingSampleId,
      missingSampleIds: Array.from(state.missingSampleIds)
    }),
    filteredData,
    canDownloadSample,
    setCategory(category) {
      state.category = category || 'All';
      renderContent();
    },
    setQuery(query) {
      state.query = String(query || '').slice(0, 80);
      const input = root.querySelector('#vault-search');
      if (input) input.value = state.query;
      renderContent();
    },
    setPack(packId) {
      state.packId = packId || '';
      renderContent();
    },
    playSample,
    stopPreview,
    seekSample,
    loadData,
    reload: loadVaultFromApi
  };
})();
