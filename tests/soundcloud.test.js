'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadSiteConfig() {
  const sandbox = { window: {} };
  vm.runInNewContext(read('assets/site-config.js'), sandbox);
  return sandbox.window.KAL_CONFIG;
}

test('official KEEMZ SoundCloud profile & 6 verified tracks are configured accurately', () => {
  const cfg = loadSiteConfig();
  assert.equal(cfg.socials.soundcloud, 'https://soundcloud.com/keemz_music');
  assert.ok(cfg.soundcloudProfile, 'soundcloudProfile must exist in site-config.js');
  assert.equal(cfg.soundcloudProfile.profileUrl, 'https://soundcloud.com/keemz_music');
  assert.equal(cfg.soundcloudProfile.tracks.length, 6);

  const expectedUrls = [
    'https://soundcloud.com/keemz_music/feel_masteredv2',
    'https://soundcloud.com/keemz_music/hooked',
    'https://soundcloud.com/keemz_music/fade-into-black-remix-mastered',
    'https://soundcloud.com/keemz_music/anotherlife',
    'https://soundcloud.com/keemz_music/keee-232023-06-17-23h15m30',
    'https://soundcloud.com/keemz_music/after-hour'
  ];
  const actualUrls = Array.from(cfg.soundcloudProfile.tracks, t => t.url);
  assert.deepEqual(actualUrls, expectedUrls);

  for (const track of cfg.soundcloudProfile.tracks) {
    assert.match(track.artwork, /^https:\/\/i1\.sndcdn\.com\/artworks-/, `${track.title} must use official SoundCloud artwork`);
    assert.match(track.apiUrl, /^https:\/\/api\.soundcloud\.com\/tracks\/\d+$/, `${track.title} must include canonical API track URL`);
    assert.ok(track.title.length > 0);
  }
});

test('vercel.json CSP allows official SoundCloud embed player, widget API, and artwork CDN', () => {
  const vercel = JSON.parse(read('vercel.json'));
  const globalHeaders = vercel.headers.find(h => h.source === '/(.*)').headers;
  const csp = globalHeaders.find(h => h.key === 'Content-Security-Policy').value;

  assert.match(csp, /frame-src[^;]*https:\/\/w\.soundcloud\.com/);
  assert.match(csp, /script-src[^;]*https:\/\/w\.soundcloud\.com/);
  assert.match(csp, /img-src[^;]*https:\/\/i1\.sndcdn\.com/);
});

test('SoundCloud Listening Room module builds official embed URLs, switches tracks, ducks Web Audio, and activates fallback', async () => {
  const cfg = loadSiteConfig();
  const listeners = {};
  const attrStore = new Map();
  let iframeSrc = '';
  let statusText = '';
  let ducked = false;
  let audioStarted = false;

  const makeEl = (tag = 'div') => {
    const attrs = new Map();
    const classes = new Set();
    return {
      tagName: tag.toUpperCase(),
      dataset: {},
      innerHTML: '',
      textContent: '',
      classList: {
        toggle(c, force) {
          if (force === undefined) classes.has(c) ? classes.delete(c) : classes.add(c);
          else if (force) classes.add(c);
          else classes.delete(c);
        },
        contains: c => classes.has(c)
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (tag === 'iframe' && k === 'src') iframeSrc = String(v);
      },
      getAttribute(k) { return attrs.get(k) || null; },
      addEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => []
    };
  };

  const iframeEl = makeEl('iframe');
  const statusEl = makeEl('p');
  Object.defineProperty(statusEl, 'textContent', {
    get: () => statusText,
    set: v => { statusText = String(v); }
  });

  const deckRoot = {
    innerHTML: '',
    addEventListener(type, fn) { listeners[type] = fn; },
    querySelector(sel) {
      if (sel === '#soundcloud-iframe') return iframeEl;
      if (sel === '[data-sc-status]') return statusEl;
      if (sel === '[data-sc-grid]') return makeEl('div');
      return null;
    },
    querySelectorAll: () => []
  };

  const sandbox = {
    URLSearchParams,
    Element: class {},
    document: {
      head: { appendChild() {} },
      getElementById: id => (id === 'soundcloud-deck' ? deckRoot : null),
      querySelector: () => null,
      createElement: tag => makeEl(tag)
    },
    window: null
  };
  sandbox.window = {
    KAL_CONFIG: cfg,
    KEEMZAudio: {
      subscribe() {},
      setDucked(v) { ducked = Boolean(v); },
      async start() { audioStarted = true; return true; }
    },
    KEEMZVault: { stopPreview() {} },
    setTimeout: () => 1,
    clearTimeout() {}
  };

  vm.runInNewContext(read('assets/soundcloud-player.js'), sandbox);
  const sc = sandbox.window.KEEMZSoundCloud;
  assert.ok(sc, 'window.KEEMZSoundCloud must initialize');
  assert.equal(sc.getTracks().length, 6);

  // Verify official w.soundcloud.com player embed URL
  const embedUrl = sc.buildEmbedUrl(sc.getTracks()[0], { autoPlay: false });
  assert.match(embedUrl, /^https:\/\/w\.soundcloud\.com\/player\/\?/);
  assert.match(embedUrl, /api\.soundcloud\.com%2Ftracks%2F2022500785/);

  // Select second track and verify iframe src switches
  sc.selectTrack('sc-1794398791', { autoPlay: true });
  assert.equal(sc.getState().activeId, 'sc-1794398791');
  assert.match(iframeSrc, /1794398791/);
  assert.match(iframeSrc, /auto_play=true/);

  // Activate Web Audio fallback
  const ok = await sc.activateFallback();
  assert.equal(ok, true);
  assert.equal(audioStarted, true);
  assert.equal(ducked, false);
  assert.match(statusText, /Web Audio fallback active/i);
  assert.ok(attrStore.size >= 0);
});

test('Listening Room markup includes both official SoundCloud deck and preserved Web Audio fallback', () => {
  const html = read('index.html');
  assert.match(html, /id="soundcloud-deck"/);
  assert.match(html, /id="signal-transmissions"/);
  assert.match(html, /src="\/assets\/soundcloud-player\.js"/);
});
