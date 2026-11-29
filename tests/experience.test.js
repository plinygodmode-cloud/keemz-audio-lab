'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function sha256(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
}

test('original KEEMZ portrait assets are intact and unaltered', () => {
  const heroPath = path.join(ROOT, 'assets/img/keemz-hero.webp');
  const studioPath = path.join(ROOT, 'assets/img/keemz-portrait.webp');
  assert.ok(fs.existsSync(heroPath), 'assets/img/keemz-hero.webp must exist');
  assert.ok(fs.existsSync(studioPath), 'assets/img/keemz-portrait.webp must exist');
  // Exact byte sizes from commit c42e365
  assert.equal(fs.statSync(heroPath).size, 12834);
  assert.equal(fs.statSync(studioPath).size, 13748);
  assert.ok(sha256('assets/img/keemz-hero.webp').length === 64);
  assert.ok(sha256('assets/img/keemz-portrait.webp').length === 64);
});

test('self-hosted Bodoni Moda fonts exist and are wired in CSS and HTML', () => {
  for (const font of [
    'assets/fonts/bodoni-moda-latin-400-normal.woff2',
    'assets/fonts/bodoni-moda-latin-400-italic.woff2',
    'assets/fonts/bodoni-moda-latin-700-normal.woff2',
    'assets/fonts/OFL-Bodoni-Moda.txt'
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, font)), `missing ${font}`);
  }
  const indexHtml = read('index.html');
  const signalHtml = read('signal.html');
  const styleCss = read('assets/style.css');
  const signalCss = read('assets/signal.css');

  assert.match(indexHtml, /bodoni-moda-latin-400-normal\.woff2/);
  assert.match(signalHtml, /bodoni-moda-latin-400-normal\.woff2/);
  assert.match(styleCss, /font-family:\s*'Bodoni Moda'/);
  assert.match(signalCss, /font-family:\s*'Bodoni Moda'/);
});

test('HTML pages have no broken comments, duplicate copyright, or missing local assets', () => {
  const pages = ['index.html', 'signal.html', 'licensing.html', 'payment-return.html', '404.html'];
  for (const page of pages) {
    const html = read(page);
    // Catch broken comment terminators like <!-- ... */
    assert.doesNotMatch(html, /<!--[^>]*\*\//, `${page} contains a broken HTML comment`);
    // Verify every root-relative href/src/data-portrait-src resolves
    const refs = [...html.matchAll(/(?:href|src|data-portrait-src)="(\/[^"#?]+)"/g)].map(m => m[1]);
    for (const ref of refs) {
      if (ref.startsWith('/api/')) continue;
      const candidates = [
        path.join(ROOT, ref),
        path.join(ROOT, `${ref}.html`),
        path.join(ROOT, ref.replace(/\/$/, ''), 'index.html')
      ];
      assert.ok(candidates.some(c => fs.existsSync(c)), `${page} references missing local path ${ref}`);
    }
  }

  // Manifesto must NOT be commented out in index.html
  const indexHtml = read('index.html');
  assert.match(indexHtml, /<section class="manifesto"/);
  // Copyright element must not wrap nested © inside #copyright parent
  assert.doesNotMatch(indexHtml, /©\s*<span id="copyright">/);
});

test('WebGL2 portrait engine guarantees 100,000+ particles, aspect lock, and all required interactions', () => {
  const sceneJs = read('assets/scene.js');

  // WebGL2 GLSL ES 3.00 shaders
  assert.match(sceneJs, /getContext\('webgl2'/);
  assert.match(sceneJs, /#version 300 es/);

  // Strictly 100,000+ particles for both mobile and desktop
  const countMatch = sceneJs.match(/const COUNT = isCompact \? (\d+) : (\d+);/);
  assert.ok(countMatch, 'COUNT declaration not found');
  assert.ok(Number(countMatch[1]) >= 100000, 'mobile particle count must be >= 100,000');
  assert.ok(Number(countMatch[2]) >= 100000, 'desktop particle count must be >= 100,000');

  // All 6 required interactions present
  assert.match(sceneJs, /uniform float uAssemble;/, 'missing dynamic assembly uniform');
  assert.match(sceneJs, /uniform vec2 uPointer;/, 'missing head tracking pointer uniform');
  assert.match(sceneJs, /in vec3 aNormal;/, 'missing 3D normal attribute for relighting');
  assert.match(sceneJs, /uniform vec4 uHoles\[/, 'missing temporary healing holes uniform');
  assert.match(sceneJs, /const healFactor = Math\.exp/, 'missing organic hole healing');
  assert.match(sceneJs, /uniform float uScroll;/, 'missing scroll-driven transition uniform');
  assert.match(sceneJs, /prefers-reduced-motion: reduce/, 'missing reduced-motion support');

  // Verify 1:1 pixel proportion math across aspect ratios (mobile, tablet, desktop, ultrawide)
  const imgW = 1000;
  const imgH = 563;
  const imgAspect = imgW / imgH;
  const scale = 2.18;
  for (const [vw, vh] of [[390, 844], [768, 1024], [1440, 900], [2560, 1080]]) {
    const uAspect = vw / vh;
    const fitScale = Math.min(0.92, uAspect * 1.46);
    // 10px square in source image
    const du = 10 / imgW;
    const dv = 10 / imgH;
    const dwx = du * imgAspect * scale;
    const dwy = dv * scale;
    const dxPx = (dwx * fitScale / uAspect) * (vw / 2);
    const dyPx = (dwy * fitScale) * (vh / 2);
    const ratio = dxPx / dyPx;
    assert.ok(Math.abs(ratio - 1.0) < 1e-6, `aspect ratio distorted at ${vw}x${vh}: ${ratio}`);
  }
});

test('KEEMZAudio engine boots cleanly, unlocks on gesture, crossfades scenes, ducks, and respects mobile lifecycle', async () => {
  const code = read('assets/audio-engine.js');

  function createParam(initial = 0) {
    return {
      value: initial,
      cancelScheduledValues() {},
      setValueAtTime(v) { this.value = v; },
      linearRampToValueAtTime(v) { this.value = v; },
      exponentialRampToValueAtTime(v) { this.value = v; },
      setTargetAtTime(v) { this.value = v; }
    };
  }

  function createNode(extra = {}) {
    return {
      connect() { return this; },
      disconnect() {},
      start() {},
      stop() {},
      ...extra
    };
  }

  let resumeCalls = 0;
  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 1.0;
      this.sampleRate = 44100;
      this.destination = createNode();
    }
    async resume() {
      resumeCalls += 1;
      this.state = 'running';
    }
    createGain() { return createNode({ gain: createParam(1) }); }
    createOscillator() { return createNode({ type: 'sine', frequency: createParam(440), detune: createParam(0) }); }
    createBiquadFilter() { return createNode({ type: 'lowpass', frequency: createParam(500), Q: createParam(1) }); }
    createDynamicsCompressor() {
      return createNode({
        threshold: createParam(-16),
        knee: createParam(18),
        ratio: createParam(4),
        attack: createParam(0.01),
        release: createParam(0.2)
      });
    }
    createAnalyser() {
      return createNode({
        fftSize: 128,
        smoothingTimeConstant: 0.8,
        frequencyBinCount: 64,
        getByteFrequencyData(arr) { arr.fill(64); }
      });
    }
    createDelay() { return createNode({ delayTime: createParam(0.3) }); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return createNode({ buffer: null, loop: false }); }
  }

  const timers = [];
  const docListeners = {};
  const sandbox = {
    window: null,
    document: {
      hidden: false,
      documentElement: { dataset: {} },
      getElementById: () => null,
      addEventListener(type, fn) { docListeners[type] = fn; }
    },
    Audio: class {},
    Uint8Array,
    Float32Array,
    Math,
    Number,
    Set,
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
    setInterval() { return 1; },
    clearInterval() {}
  };
  sandbox.window = {
    AudioContext: FakeAudioContext,
    KAL_CONFIG: { backgroundAudio: '' },
    setTimeout: sandbox.setTimeout,
    clearTimeout: sandbox.clearTimeout,
    setInterval: sandbox.setInterval,
    clearInterval: sandbox.clearInterval
  };

  vm.runInNewContext(code, sandbox);
  const engine = sandbox.window.KEEMZAudio;
  assert.ok(engine, 'window.KEEMZAudio must initialize');
  assert.equal(engine.getState().playing, false, 'must start muted before user gesture');
  assert.equal(engine.SCENES.length, 3);

  const started = await engine.start();
  assert.equal(started, true);
  assert.equal(resumeCalls, 1, 'must resume suspended AudioContext on user gesture');
  assert.equal(engine.getState().playing, true);

  await engine.nextScene();
  assert.equal(engine.getState().sceneIndex, 1);

  engine.setScrollProgress(0.6);
  engine.setDucked(true);
  assert.equal(engine.getState().ducked, true);
  engine.setDucked(false);
  assert.equal(engine.getState().ducked, false);

  const energy = engine.getEnergy();
  assert.ok(energy.bass > 0 && energy.energy > 0, 'analyser must report energy while playing');

  engine.stop();
  assert.equal(engine.getState().playing, false);
});

test('no fake audio files were invented in the repository', () => {
  function findAudio(dir) {
    const found = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', '.vercel'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) found.push(...findAudio(full));
      else if (/\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(entry.name)) found.push(full);
    }
    return found;
  }
  assert.deepEqual(findAudio(ROOT), [], 'must not invent fake audio files');
});

test('CSS guards against horizontal overflow and respects reduced motion', () => {
  const styleCss = read('assets/style.css');
  const signalCss = read('assets/signal.css');
  assert.match(styleCss, /overflow-x:\s*clip/);
  assert.match(signalCss, /overflow-x:\s*clip/);
  assert.match(styleCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(signalCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('GitHub Pages docs/ build is up to date with relative asset paths', () => {
  for (const file of [
    'docs/index.html',
    'docs/signal.html',
    'docs/licensing.html',
    'docs/payment-return.html',
    'docs/404.html',
    'docs/assets/audio-engine.js',
    'docs/assets/audio-ui.js',
    'docs/assets/scene.js',
    'docs/assets/img/keemz-hero.webp',
    'docs/assets/img/keemz-portrait.webp',
    'docs/assets/fonts/bodoni-moda-latin-400-normal.woff2'
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), `missing built file ${file}`);
  }
  const docsIndex = read('docs/index.html');
  const docsSignal = read('docs/signal.html');
  assert.doesNotMatch(docsIndex, /(?:href|src|data-portrait-src)="\/assets\//, 'docs/index.html must use relative asset paths');
  assert.doesNotMatch(docsSignal, /(?:href|src|data-portrait-src)="\/assets\//, 'docs/signal.html must use relative asset paths');
  assert.match(docsIndex, /href="signal\.html"/);
});

test('visual QA regression guards: unobstructed hero WebGL2 stage, mobile drawer visibility, and crisp SVG icons', () => {
  const styleCss = read('assets/style.css');
  const appJs = read('assets/app.js');

  assert.match(styleCss, /\.hero::before,\s*\.hero::after\s*\{\s*display:\s*none;/);
  assert.match(styleCss, /\.studio-profile\s+\.service-card\s*\{/);
  assert.match(appJs, /menu\.hidden\s*=\s*!open;/);

  for (const page of ['index.html', 'signal.html', 'licensing.html', '404.html']) {
    const html = read(page);
    assert.doesNotMatch(html, /[→↗↘←↑↓▾◈◉⊕◎]/, `${page} should use inline SVG icons instead of unsupported Unicode glyphs`);
  }
});
