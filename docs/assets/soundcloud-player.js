/* ==========================================================================
   KEEMZ AUDIO LAB — Official SoundCloud Listening Room Integration
   --------------------------------------------------------------------------
   Streams verified original KEEMZ releases directly via SoundCloud's official
   embedded player (`https://w.soundcloud.com/player/`) and optional Widget API
   (`https://w.soundcloud.com/player/api.js`). Never downloads or rehosts
   copyrighted audio. Automatically ducks the Web Audio studio engine during
   SoundCloud playback and falls back cleanly to `window.KEEMZAudio` if the
   SoundCloud embed is unavailable or blocked.
   ========================================================================== */
(() => {
  'use strict';

  const root = document.getElementById('soundcloud-deck');
  const cfg = window.KAL_CONFIG && window.KAL_CONFIG.soundcloudProfile;
  if (!root || !cfg || !Array.isArray(cfg.tracks) || !cfg.tracks.length) return;

  const htmlEscapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = v => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, c => htmlEscapes[c]);

  const icoExternal = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.5 11.5l7-7M6 4.5h5.5V10"/></svg>';
  const icoPlay = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.5 3.2v9.6L12.5 8z" fill="currentColor" stroke="none"/></svg>';
  const icoPause = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="4" y="3.2" width="2.8" height="9.6" fill="currentColor" stroke="none"/><rect x="9.2" y="3.2" width="2.8" height="9.6" fill="currentColor" stroke="none"/></svg>';
  const icoPrev = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M10.5 3.5L6 8l4.5 4.5"/></svg>';
  const icoNext = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M5.5 3.5L10 8l-4.5 4.5"/></svg>';

  const tracks = cfg.tracks
    .filter(t => t && typeof t.url === 'string' && /^https:\/\/soundcloud\.com\/keemz_music\//i.test(t.url))
    .map((t, index) => ({
      ...t,
      index,
      category: t.category || 'Originals'
    }));

  if (!tracks.length) return;

  const state = {
    activeId: tracks[0].id,
    filter: 'All',
    playing: false,
    widgetReady: false,
    fallbackActive: false,
    statusText: 'Official SoundCloud Player · Select a release to listen'
  };

  let widget = null;
  let widgetApiPromise = null;

  function buildEmbedUrl(track, { autoPlay = false } = {}) {
    const target = track.apiUrl || track.url;
    const params = new URLSearchParams({
      url: target,
      color: '#d4af74',
      auto_play: autoPlay ? 'true' : 'false',
      hide_related: 'true',
      show_comments: 'false',
      show_user: 'true',
      show_reposts: 'false',
      show_teaser: 'false',
      visual: 'false'
    });
    return `https://w.soundcloud.com/player/?${params.toString()}`;
  }

  function currentTrack() {
    return tracks.find(t => t.id === state.activeId) || tracks[0];
  }

  function filteredTracks() {
    if (state.filter === 'All') return tracks;
    return tracks.filter(t => t.category === state.filter);
  }

  function loadWidgetApi() {
    if (window.SC && typeof window.SC.Widget === 'function') {
      return Promise.resolve({ api: window.SC, blocked: false });
    }
    if (widgetApiPromise) return widgetApiPromise;
    widgetApiPromise = new Promise(resolve => {
      const existing = document.querySelector('script[data-sc-widget-api]');
      if (existing) {
        existing.addEventListener('load', () => resolve({ api: window.SC || null, blocked: false }), { once: true });
        existing.addEventListener('error', () => resolve({ api: null, blocked: true }), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://w.soundcloud.com/player/api.js';
      script.async = true;
      script.dataset.scWidgetApi = '1';
      script.onload = () => resolve({ api: window.SC || null, blocked: false });
      script.onerror = () => resolve({ api: null, blocked: true });
      document.head.appendChild(script);
      window.setTimeout(() => {
        if (!window.SC) resolve({ api: null, blocked: false });
      }, 6500);
    });
    return widgetApiPromise;
  }

  function setStatus(text, { isFallback = false } = {}) {
    state.statusText = text;
    state.fallbackActive = isFallback;
    const slot = root.querySelector('[data-sc-status]');
    if (slot) {
      slot.textContent = text;
      slot.classList.toggle('is-fallback', isFallback);
    }
  }

  function updateTransportUi() {
    const track = currentTrack();
    const art = root.querySelector('[data-sc-now-art]');
    const title = root.querySelector('[data-sc-now-title]');
    const meta = root.querySelector('[data-sc-now-meta]');
    const link = root.querySelector('[data-sc-now-link]');
    const playBtn = root.querySelector('[data-sc-toggle]');

    if (art) {
      art.innerHTML = `<img src="${esc(track.artwork)}" alt="${esc(track.title)} artwork" width="64" height="64" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
      const img = art.querySelector('img');
      if (img) {
        img.addEventListener('error', () => {
          art.innerHTML = '<span class="sc-art-fallback mono" aria-hidden="true">K</span>';
        }, { once: true });
      }
    }
    if (title) title.textContent = track.title;
    if (meta) {
      meta.textContent = [track.typeLabel, track.genre, track.releaseDate, track.plays ? `${track.plays} plays` : '']
        .filter(Boolean)
        .join(' · ');
    }
    if (link) {
      link.setAttribute('href', track.url);
      link.setAttribute('aria-label', `Open ${track.title} on SoundCloud`);
    }
    const offlineLink = root.querySelector('[data-sc-offline-link]');
    if (offlineLink) {
      offlineLink.setAttribute('href', track.url);
    }
    if (playBtn) {
      playBtn.setAttribute('aria-pressed', String(state.playing));
      playBtn.innerHTML = state.playing
        ? `${icoPause}<span>PAUSE</span>`
        : `${icoPlay}<span>PLAY</span>`;
    }

    root.querySelectorAll('[data-sc-card]').forEach(card => {
      const isCurrent = card.getAttribute('data-sc-card') === track.id;
      const isPlayingCard = isCurrent && state.playing;
      card.classList.toggle('is-active', isCurrent);
      card.classList.toggle('is-playing', isPlayingCard);
      const btn = card.querySelector('[data-sc-select]');
      if (btn) {
        btn.setAttribute('aria-pressed', String(isPlayingCard));
        const lbl = btn.querySelector('.sc-card-btn-label');
        if (lbl) lbl.textContent = isPlayingCard ? 'PLAYING' : (isCurrent ? 'LOADED' : 'LISTEN');
      }
    });
  }

  function bindWidget(iframe) {
    if (!iframe) return;
    loadWidgetApi().then(result => {
      const SC = result && result.api ? result.api : null;
      const blocked = Boolean(result && result.blocked);
      const wrap = root.querySelector('.sc-embed-wrap');
      if (!SC || typeof SC.Widget !== 'function') {
        state.widgetReady = false;
        if (wrap && blocked) wrap.classList.add('is-offline');
        setStatus(
          blocked
            ? 'SoundCloud embed blocked or offline on this network — open directly on SoundCloud or use Live Web Audio fallback'
            : 'Official SoundCloud player embedded · Web Audio fallback ready if blocked',
          { isFallback: blocked }
        );
        return;
      }
      if (wrap) wrap.classList.remove('is-offline');
      try {
        widget = SC.Widget(iframe);
        const Events = SC.Widget.Events;
        widget.bind(Events.READY, () => {
          state.widgetReady = true;
          setStatus('Official SoundCloud Player Ready');
        });
        widget.bind(Events.PLAY, () => {
          state.playing = true;
          state.fallbackActive = false;
          window.KEEMZAudio?.setDucked?.(true);
          window.KEEMZVault?.stopPreview?.();
          setStatus(`Streaming via SoundCloud · ${currentTrack().title}`);
          updateTransportUi();
        });
        widget.bind(Events.PAUSE, () => {
          state.playing = false;
          window.KEEMZAudio?.setDucked?.(false);
          setStatus(`Paused · ${currentTrack().title}`);
          updateTransportUi();
        });
        widget.bind(Events.FINISH, () => {
          state.playing = false;
          window.KEEMZAudio?.setDucked?.(false);
          nextTrack({ autoPlay: true });
        });
        widget.bind(Events.ERROR, () => {
          state.playing = false;
          state.widgetReady = false;
          setStatus('SoundCloud stream unavailable — switch to Live Web Audio fallback below', { isFallback: true });
          updateTransportUi();
        });
      } catch {
        state.widgetReady = false;
        setStatus('SoundCloud widget API offline — embedded player or Web Audio fallback available', { isFallback: true });
      }
    });
  }

  function selectTrack(trackId, { autoPlay = false } = {}) {
    const target = tracks.find(t => t.id === trackId);
    if (!target) return;
    state.activeId = target.id;
    state.fallbackActive = false;

    const iframe = root.querySelector('#soundcloud-iframe');
    if (widget && state.widgetReady) {
      try {
        widget.load(target.apiUrl || target.url, {
          color: '#d4af74',
          auto_play: autoPlay,
          hide_related: true,
          show_comments: false,
          show_user: true,
          show_reposts: false,
          show_teaser: false,
          visual: false,
          callback: () => {
            if (autoPlay) widget.play();
          }
        });
      } catch {
        if (iframe) iframe.setAttribute('src', buildEmbedUrl(target, { autoPlay }));
      }
    } else if (iframe) {
      iframe.setAttribute('src', buildEmbedUrl(target, { autoPlay }));
    }

    if (autoPlay) {
      window.KEEMZVault?.stopPreview?.();
      setStatus(`Loading on SoundCloud · ${target.title}`);
    } else {
      setStatus(`Loaded · ${target.title}`);
    }
    updateTransportUi();
  }

  function togglePlay() {
    if (widget && state.widgetReady) {
      try {
        widget.toggle();
        return;
      } catch {
        /* fall through to iframe load */
      }
    }
    const iframe = root.querySelector('#soundcloud-iframe');
    if (iframe) {
      iframe.setAttribute('src', buildEmbedUrl(currentTrack(), { autoPlay: !state.playing }));
      setStatus(`Requested playback on SoundCloud · ${currentTrack().title}`);
    }
  }

  function pause() {
    if (widget && state.widgetReady) {
      try {
        widget.pause();
      } catch {
        /* ignore */
      }
    }
    state.playing = false;
    updateTransportUi();
  }

  function nextTrack({ autoPlay = true } = {}) {
    const list = filteredTracks();
    const pool = list.length ? list : tracks;
    const idx = pool.findIndex(t => t.id === state.activeId);
    const next = pool[(idx + 1 + pool.length) % pool.length];
    if (next) selectTrack(next.id, { autoPlay });
  }

  function prevTrack({ autoPlay = true } = {}) {
    const list = filteredTracks();
    const pool = list.length ? list : tracks;
    const idx = pool.findIndex(t => t.id === state.activeId);
    const prev = pool[(idx - 1 + pool.length) % pool.length];
    if (prev) selectTrack(prev.id, { autoPlay });
  }

  async function activateFallback() {
    pause();
    const engine = window.KEEMZAudio;
    if (engine && typeof engine.start === 'function') {
      const ok = await engine.start();
      if (ok) {
        engine.setDucked?.(false);
        setStatus('Web Audio fallback active · Live progressive house studio bus', { isFallback: true });
        return true;
      }
    }
    setStatus('Web Audio fallback unavailable in this browser', { isFallback: true });
    return false;
  }

  function renderCards() {
    const listEl = root.querySelector('[data-sc-grid]');
    if (!listEl) return;
    const list = filteredTracks();
    listEl.innerHTML = list
      .map(track => {
        const isCurrent = track.id === state.activeId;
        const isPlayingCard = isCurrent && state.playing;
        return `
          <article class="sc-track-card${isCurrent ? ' is-active' : ''}${isPlayingCard ? ' is-playing' : ''}" data-sc-card="${esc(track.id)}">
            <div class="sc-card-art">
              <img src="${esc(track.artwork)}" alt="${esc(track.title)} release artwork" width="96" height="96" loading="lazy" decoding="async" referrerpolicy="no-referrer">
              ${track.spotlight ? '<span class="sc-spotlight mono">SPOTLIGHT</span>' : ''}
            </div>
            <div class="sc-card-body">
              <div class="sc-card-meta mono">
                <span>${esc(track.typeLabel)}</span>
                <span>${esc(track.releaseDate)}</span>
              </div>
              <h3 class="sc-card-title">${esc(track.title)}</h3>
              <p class="sc-card-sub mono">${esc(track.genre)} · ${esc(track.plays)} plays</p>
              <div class="sc-card-actions">
                <button class="sc-card-play mono" type="button" data-sc-select="${esc(track.id)}" aria-pressed="${String(isPlayingCard)}">
                  ${icoPlay}
                  <span class="sc-card-btn-label">${isPlayingCard ? 'PLAYING' : (isCurrent ? 'LOADED' : 'LISTEN')}</span>
                </button>
                <a class="sc-card-ext mono" href="${esc(track.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(track.title)} on SoundCloud">
                  <span>SoundCloud</span>${icoExternal}
                </a>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    listEl.querySelectorAll('.sc-card-art img').forEach(img => {
      img.addEventListener('error', () => {
        const parent = img.parentElement;
        if (!parent) return;
        img.remove();
        const badge = document.createElement('span');
        badge.className = 'sc-art-fallback mono';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = 'KEEMZ';
        parent.prepend(badge);
      }, { once: true });
    });
  }

  function renderShell() {
    const counts = {
      All: tracks.length,
      Originals: tracks.filter(t => t.category === 'Originals').length,
      Remixes: tracks.filter(t => t.category === 'Remixes').length,
      Sets: tracks.filter(t => t.category === 'Sets').length
    };
    const first = currentTrack();

    root.innerHTML = `
      <div class="sc-profile-bar">
        <div class="sc-profile-id">
          <span class="sc-avatar">
            <img src="${esc(cfg.avatarUrl)}" alt="KEEMZ official SoundCloud profile photo" width="44" height="44" loading="lazy" decoding="async" referrerpolicy="no-referrer">
          </span>
          <div>
            <p class="sc-profile-kicker mono">OFFICIAL SOUNDCLOUD · @${esc(cfg.handle)}</p>
            <p class="sc-profile-bio">${esc(cfg.artist)} — ${esc(cfg.bio)} <span class="mono">(${tracks.length} releases · ${esc(cfg.followersCount)} followers)</span></p>
          </div>
        </div>
        <a class="sc-profile-link mono" href="${esc(cfg.profileUrl)}" target="_blank" rel="noopener noreferrer">
          <span>OPEN SOUNDCLOUD PROFILE</span>${icoExternal}
        </a>
      </div>

      <div class="sc-player-stage">
        <div class="sc-transport">
          <div class="sc-now">
            <span class="sc-now-art" data-sc-now-art></span>
            <div class="sc-now-copy">
              <span class="mono sc-now-label">NOW LOADED · OFFICIAL EMBED</span>
              <strong class="sc-now-title" data-sc-now-title>${esc(first.title)}</strong>
              <span class="mono sc-now-meta" data-sc-now-meta></span>
            </div>
          </div>

          <div class="sc-controls" role="group" aria-label="SoundCloud playback controls">
            <button class="sc-btn-icon" type="button" data-sc-prev aria-label="Previous release">${icoPrev}</button>
            <button class="sc-btn-play mono" type="button" data-sc-toggle aria-pressed="false">${icoPlay}<span>PLAY</span></button>
            <button class="sc-btn-icon" type="button" data-sc-next aria-label="Next release">${icoNext}</button>
            <button class="sc-btn-fallback mono" type="button" data-sc-fallback>WEB AUDIO FALLBACK</button>
            <a class="sc-btn-ext mono" data-sc-now-link href="${esc(first.url)}" target="_blank" rel="noopener noreferrer">
              <span>RELEASE</span>${icoExternal}
            </a>
          </div>
        </div>

        <p class="sc-status mono" data-sc-status role="status" aria-live="polite">${esc(state.statusText)}</p>

        <div class="sc-embed-wrap">
          <iframe
            id="soundcloud-iframe"
            class="sc-embed-iframe"
            title="KEEMZ official SoundCloud player"
            height="166"
            scrolling="no"
            frameborder="no"
            allow="autoplay; encrypted-media"
            loading="lazy"
            referrerpolicy="strict-origin-when-cross-origin"
            src="${esc(buildEmbedUrl(first, { autoPlay: false }))}"
          ></iframe>
          <div class="sc-embed-offline" aria-live="polite">
            <p class="mono sc-offline-kicker">SOUNDCLOUD NETWORK UNAVAILABLE</p>
            <p class="sc-offline-copy">The official SoundCloud widget could not be reached from this network. Play the live Web Audio studio fallback or open the release directly on SoundCloud.</p>
            <div class="sc-offline-actions">
              <button class="sc-btn-play mono" type="button" data-sc-fallback>${icoPlay}<span>START WEB AUDIO FALLBACK</span></button>
              <a class="sc-btn-ext mono" data-sc-offline-link href="${esc(first.url)}" target="_blank" rel="noopener noreferrer"><span>OPEN ON SOUNDCLOUD</span>${icoExternal}</a>
            </div>
          </div>
        </div>
      </div>

      <div class="sc-filter-row" role="group" aria-label="Filter official SoundCloud releases">
        ${Object.entries(counts)
          .map(
            ([cat, count]) => `
            <button class="filter-chip" type="button" data-sc-filter="${esc(cat)}" aria-pressed="${String(cat === state.filter)}">
              ${esc(cat)} <span class="mono">(${count})</span>
            </button>`
          )
          .join('')}
      </div>

      <div class="sc-track-grid" data-sc-grid></div>
    `;

    const avatarImg = root.querySelector('.sc-avatar img');
    if (avatarImg) {
      avatarImg.addEventListener('error', () => {
        const wrap = avatarImg.parentElement;
        if (wrap) wrap.innerHTML = '<span class="sc-art-fallback mono" aria-hidden="true">K</span>';
      }, { once: true });
    }

    renderCards();
    updateTransportUi();
    bindWidget(root.querySelector('#soundcloud-iframe'));
  }

  root.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const filterBtn = target.closest('[data-sc-filter]');
    if (filterBtn) {
      state.filter = filterBtn.getAttribute('data-sc-filter') || 'All';
      root.querySelectorAll('[data-sc-filter]').forEach(b => {
        b.setAttribute('aria-pressed', String(b === filterBtn));
      });
      renderCards();
      return;
    }

    const selectBtn = target.closest('[data-sc-select]');
    if (selectBtn) {
      const id = selectBtn.getAttribute('data-sc-select');
      if (id === state.activeId && state.playing) {
        pause();
      } else {
        selectTrack(id, { autoPlay: true });
      }
      return;
    }

    if (target.closest('[data-sc-toggle]')) {
      togglePlay();
      return;
    }
    if (target.closest('[data-sc-prev]')) {
      prevTrack({ autoPlay: true });
      return;
    }
    if (target.closest('[data-sc-next]')) {
      nextTrack({ autoPlay: true });
      return;
    }
    if (target.closest('[data-sc-fallback]')) {
      activateFallback();
    }
  });

  // If the Web Audio engine starts manually, pause SoundCloud to prevent clash
  if (window.KEEMZAudio && typeof window.KEEMZAudio.subscribe === 'function') {
    window.KEEMZAudio.subscribe(audioState => {
      if (audioState.playing && !audioState.ducked && state.playing) {
        pause();
      }
    });
  }

  renderShell();

  window.KEEMZSoundCloud = {
    getTracks: () => tracks.slice(),
    getState: () => ({ ...state, activeTrack: currentTrack() }),
    buildEmbedUrl,
    selectTrack,
    togglePlay,
    nextTrack,
    prevTrack,
    pause,
    activateFallback
  };
})();
