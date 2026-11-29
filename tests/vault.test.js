'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const { loadVault, filterVault, evaluateDownloadPermission } = require('../lib/vault');
const vaultHandler = require('../api/vault');
const {
  parseMetadataFromFilename,
  parseWavBuffer,
  scanPackSource,
  inferCategory
} = require('../scripts/ingest-mac-samples');

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    status(c) { this.statusCode = c; return this; },
    setHeader(k, v) { this.headers[k] = v; return this; },
    json(payload) { this.body = payload; return this; },
    end(payload) { this.body = payload; return this; }
  };
}

/** Generate a tiny valid 16-bit PCM RIFF/WAVE buffer in memory (for unit tests only). */
function createTestWavBuffer({ sampleRate = 44100, channels = 1, durationSec = 0.25 } = {}) {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = numSamples * channels * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const val = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 20000);
    buf.writeInt16LE(val, 44 + i * 2);
  }
  return buf;
}

/* =========================================================================
   1. SAMPLE CATALOG & API TESTS
   ========================================================================= */
test('Sample Vault catalog loads honest Mac inventory without fabricated audio or private path leaks', async () => {
  const vault = loadVault();
  assert.equal(vault.packs.length, 4);
  assert.equal(vault.syncStatus.originalCatalogedWavCount, 523); // 157 + 216 + 150
  assert.equal(vault.syncStatus.restrictedCatalogedWavCount, 109); // Luna
  assert.equal(vault.samples.length, 0, 'must not fabricate WAV sample entries when Mac is inaccessible');

  // Verify every pack cover asset actually exists locally
  for (const pack of vault.packs) {
    assert.ok(fs.existsSync(path.join(ROOT, pack.artwork)), `missing cover artwork ${pack.artwork}`);
  }

  // Test GET /api/vault handler
  const res = mockRes();
  await vaultHandler({ method: 'GET', url: '/api/vault', query: {}, headers: { host: 'localhost' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.packs.length, 4);
  assert.ok(!JSON.stringify(res.body).includes('/Users/keemz'), 'must never leak local Mac filesystem paths');

  // Method enforcement
  const postRes = mockRes();
  await vaultHandler({ method: 'POST', url: '/api/vault', query: {}, headers: {} }, postRes);
  assert.equal(postRes.statusCode, 405);
});

/* =========================================================================
   2. SEARCH & FILTERING TESTS
   ========================================================================= */
test('Sample Vault search and category filtering works across packs and individual WAV samples', async () => {
  const fixture = loadVault({
    categories: ['All', 'Full Packs', 'Drum Loops', 'Bass Loops', 'Synth Loops', 'FX'],
    packs: [
      {
        id: 'prog-v1',
        name: 'KEEMZ-22 Progressive House Vol.1',
        origin: 'original_keemz',
        categories: ['Full Packs', 'Drum Loops', 'Bass Loops'],
        artwork: '/assets/img/vault-prog-house-v1.svg',
        inventory: { wavFiles: 157, approximateSizeMb: 368 },
        licenseStatus: 'cleared_for_download',
        commercialRightsConfirmed: true,
        previewAllowed: true,
        downloadAllowed: true,
        assetStatus: 'ready'
      },
      {
        id: 'web-lib',
        name: 'Studio Sample Library',
        origin: 'original_keemz',
        categories: ['Synth Loops', 'FX'],
        artwork: '/assets/img/vault-web-library.svg',
        inventory: { wavFiles: 150, approximateSizeMb: 150 },
        licenseStatus: 'preview_only',
        commercialRightsConfirmed: true,
        previewAllowed: true,
        downloadAllowed: false,
        assetStatus: 'ready'
      }
    ],
    samples: [
      {
        id: 's1',
        packId: 'prog-v1',
        title: 'Cairo Sub Drive 122 BPM Fm',
        filename: 'Cairo_Sub_Drive_122bpm_Fm.wav',
        category: 'Bass Loops',
        bpm: 122,
        musicalKey: 'Fm',
        durationSec: 8,
        assetStatus: 'ready',
        previewUrl: '/vault/s1.wav',
        downloadUrl: '/vault/s1.wav'
      },
      {
        id: 's2',
        packId: 'prog-v1',
        title: 'Deep Kick Top 124 BPM',
        filename: 'Deep_Kick_Top_124bpm.wav',
        category: 'Drum Loops',
        bpm: 124,
        assetStatus: 'ready',
        previewUrl: '/vault/s2.wav',
        downloadUrl: '/vault/s2.wav'
      },
      {
        id: 's3',
        packId: 'web-lib',
        title: 'Nocturne Pad 118 BPM Dm',
        filename: 'Nocturne_Pad_118bpm_Dm.wav',
        category: 'Synth Loops',
        bpm: 118,
        musicalKey: 'Dm',
        assetStatus: 'ready',
        previewUrl: '/vault/s3.wav',
        downloadUrl: '/vault/s3.wav'
      }
    ]
  });

  // Category filtering
  const drums = filterVault(fixture, { category: 'Drum Loops' });
  assert.deepEqual(drums.samples.map(s => s.id), ['s2']);
  assert.deepEqual(drums.packs.map(p => p.id), ['prog-v1']);

  // Search by BPM
  const byBpm = filterVault(fixture, { query: '118' });
  assert.deepEqual(byBpm.samples.map(s => s.id), ['s3']);

  // Search by musical key
  const byKey = filterVault(fixture, { query: 'Fm' });
  assert.deepEqual(byKey.samples.map(s => s.id), ['s1']);

  // Pack filter + category combined
  const combined = filterVault(fixture, { packId: 'prog-v1', category: 'Bass Loops' });
  assert.deepEqual(combined.samples.map(s => s.id), ['s1']);

  // API route query filtering
  const res = mockRes();
  await vaultHandler({ method: 'GET', url: '/api/vault?category=FX&q=Library', query: { category: 'FX', q: 'Library' }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.packs.length, 1);
  assert.equal(res.body.packs[0].id, 'keemz-web-sample-library');
});

/* =========================================================================
   3. DOWNLOAD PERMISSIONS & LICENSING ENFORCEMENT TESTS
   ========================================================================= */
test('Download permissions strictly block restricted, unverified, preview-only, and unsafe files', () => {
  // Luna / third-party pack under license review must ALWAYS be blocked even if someone flips downloadAllowed
  const lunaPack = {
    id: 'luna-deep-progressive-starter-pack',
    licenseStatus: 'license_review_required',
    commercialRightsConfirmed: false,
    previewAllowed: false,
    downloadAllowed: true,
    assetStatus: 'ready'
  };
  const lunaPerm = evaluateDownloadPermission(lunaPack, {
    assetStatus: 'ready',
    downloadUrl: '/vault/luna.wav'
  });
  assert.equal(lunaPerm.allowed, false);

  // Preview-only pack allows previews but NEVER exposes downloads
  const previewOnlyPack = {
    id: 'keemz-preview-only',
    licenseStatus: 'preview_only',
    commercialRightsConfirmed: true,
    previewAllowed: true,
    downloadAllowed: true,
    assetStatus: 'ready'
  };
  assert.equal(
    evaluateDownloadPermission(previewOnlyPack, { assetStatus: 'ready', downloadUrl: '/vault/a.wav' }).allowed,
    false
  );

  // Pending sync pack blocked
  const pendingPack = {
    id: 'pending-pack',
    licenseStatus: 'owner_original_pending_sync',
    commercialRightsConfirmed: true,
    downloadAllowed: false,
    assetStatus: 'pending_sync'
  };
  assert.equal(evaluateDownloadPermission(pendingPack).allowed, false);

  // Cleared & synced pack: rejects path traversal & remote URLs, allows safe local path
  const clearedPack = {
    id: 'cleared-pack',
    licenseStatus: 'cleared_for_download',
    commercialRightsConfirmed: true,
    previewAllowed: true,
    downloadAllowed: true,
    assetStatus: 'ready'
  };
  assert.equal(
    evaluateDownloadPermission(clearedPack, { assetStatus: 'ready', downloadUrl: '/../etc/passwd' }).allowed,
    false
  );
  assert.equal(
    evaluateDownloadPermission(clearedPack, { assetStatus: 'ready', downloadUrl: 'https://evil.example/a.wav' }).allowed,
    false
  );
  assert.equal(
    evaluateDownloadPermission(clearedPack, { assetStatus: 'missing', downloadUrl: '/vault/a.wav' }).allowed,
    false
  );
  const allowed = evaluateDownloadPermission(clearedPack, { assetStatus: 'ready', downloadUrl: '/api/download?token=abc' });
  // Query strings are rejected by safeLocalAssetPath for static WAVs; clean path succeeds:
  assert.equal(allowed.allowed, false);
  const cleanAllowed = evaluateDownloadPermission(clearedPack, { assetStatus: 'ready', downloadUrl: '/vault/authorized-loop.wav' });
  assert.equal(cleanAllowed.allowed, true);
  assert.equal(cleanAllowed.url, '/vault/authorized-loop.wav');

  // Verify Luna samples are stripped completely during loadVault sanitization
  const sanitized = loadVault({
    packs: [lunaPack],
    samples: [{ id: 'luna-1', packId: lunaPack.id, title: 'Leak Test', previewUrl: '/vault/luna.wav', downloadUrl: '/vault/luna.wav', assetStatus: 'ready' }]
  });
  assert.equal(sanitized.samples.length, 0, 'samples from restricted packs must never be published');
});

/* =========================================================================
   4. AUDIO PREVIEWS & MISSING AUDIO FILES RESILIENCE TESTS
   ========================================================================= */
test('Sample Vault frontend plays authorized previews, coordinates ducking, and handles missing audio files cleanly', async () => {
  let ducked = false;
  let scPaused = false;
  const audioInstances = [];

  class MockAudio {
    constructor() {
      this.src = '';
      this.preload = '';
      this.paused = true;
      this.ended = false;
      this.currentTime = 0;
      this.duration = 8.0;
      this.listeners = {};
      audioInstances.push(this);
    }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    removeAttribute(attr) { if (attr === 'src') this.src = ''; }
    load() {}
    pause() { this.paused = true; }
    play() {
      this.paused = false;
      if (this.src.includes('missing-404')) {
        if (this.listeners.error) this.listeners.error();
        return Promise.reject(new Error('HTTP 404'));
      }
      return Promise.resolve();
    }
  }

  const fakeNode = () => ({
    innerHTML: '',
    textContent: '',
    hidden: false,
    value: '',
    classList: { toggle() {} },
    setAttribute() {},
    getAttribute: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  });

  const explorerRoot = {
    innerHTML: '',
    addEventListener() {},
    querySelector: () => fakeNode(),
    querySelectorAll: () => []
  };

  const sandbox = {
    Element: class {},
    document: {
      getElementById: id => (id === 'vault-explorer' ? explorerRoot : null)
    },
    fetch: async () => ({
      ok: true,
      json: async () => ({
        categories: ['All', 'Drum Loops', 'Bass Loops'],
        syncStatus: { originalCatalogedWavCount: 523, syncedSampleCount: 2, restrictedCatalogedWavCount: 109 },
        packs: [
          {
            id: 'pack-1',
            name: 'Test Pack',
            artwork: '/assets/img/vault-prog-house-v1.svg',
            categories: ['Drum Loops', 'Bass Loops'],
            inventory: { wavFiles: 2, approximateSizeMb: 5, breakdown: [] },
            licenseStatus: 'cleared_for_download',
            licenseLabel: 'Cleared',
            downloadAllowed: true,
            assetStatus: 'ready'
          }
        ],
        samples: [
          {
            id: 'valid-wav',
            packId: 'pack-1',
            packName: 'Test Pack',
            title: 'Bass Loop 122 Fm',
            category: 'Bass Loops',
            bpm: 122,
            musicalKey: 'Fm',
            durationSec: 8,
            peaks: [0.3, 0.8, 0.5],
            assetStatus: 'ready',
            previewUrl: '/vault/valid.wav',
            canDownload: true,
            downloadUrl: '/vault/valid.wav',
            licenseStatus: 'cleared_for_download'
          },
          {
            id: 'null-preview',
            packId: 'pack-1',
            packName: 'Test Pack',
            title: 'Unsynced Loop',
            category: 'Drum Loops',
            assetStatus: 'pending_sync',
            previewUrl: null,
            canDownload: false,
            downloadUrl: null,
            licenseStatus: 'owner_original_pending_sync'
          },
          {
            id: 'broken-404',
            packId: 'pack-1',
            packName: 'Test Pack',
            title: 'Broken 404 Loop',
            category: 'Drum Loops',
            assetStatus: 'ready',
            previewUrl: '/vault/missing-404.wav',
            canDownload: false,
            downloadUrl: null,
            licenseStatus: 'preview_only'
          }
        ]
      })
    }),
    window: null
  };
  sandbox.window = {
    Audio: MockAudio,
    KEEMZAudio: { setDucked(v) { ducked = Boolean(v); } },
    KEEMZSoundCloud: { pause() { scPaused = true; } },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {}
  };

  vm.runInNewContext(read('assets/sample-vault.js'), sandbox);
  await new Promise(r => setImmediate(r));

  const vaultApi = sandbox.window.KEEMZVault;
  assert.ok(vaultApi, 'window.KEEMZVault must initialize');
  assert.equal(vaultApi.getState().status, 'ready');

  // 1. Valid audio preview plays, pauses SoundCloud, ducks Web Audio, and seeks cleanly
  const playValid = vaultApi.playSample('valid-wav');
  assert.equal(playValid.ok, true);
  assert.equal(vaultApi.getState().playingSampleId, 'valid-wav');
  assert.equal(scPaused, true);
  assert.equal(ducked, true);

  vaultApi.seekSample('valid-wav', 0.5);
  assert.equal(audioInstances[0].currentTime, 4.0);

  // Stop preview restores ducking
  vaultApi.stopPreview();
  assert.equal(vaultApi.getState().playingSampleId, null);
  assert.equal(ducked, false);

  // 2. Missing previewUrl handled without crash
  const playNull = vaultApi.playSample('null-preview');
  assert.equal(playNull.ok, false);
  assert.equal(playNull.reason, 'missing_audio');
  assert.ok(vaultApi.getState().missingSampleIds.includes('null-preview'));

  // 3. HTTP 404 audio load failure caught cleanly and recorded in missingSampleIds
  vaultApi.playSample('broken-404');
  await new Promise(r => setImmediate(r));
  assert.equal(vaultApi.getState().playingSampleId, null);
  assert.ok(vaultApi.getState().missingSampleIds.includes('broken-404'));

  // 4. Download permission helper check
  assert.equal(vaultApi.canDownloadSample(vaultApi.filteredData().samples[0]), true);
  assert.equal(vaultApi.canDownloadSample(vaultApi.filteredData().samples[1]), false);
});

/* =========================================================================
   5. MOBILE CONTROLS & RESPONSIVE RULES TEST
   ========================================================================= */
test('SoundCloud Listening Room and Sample Vault include dedicated mobile-friendly CSS controls', () => {
  const css = read('assets/style.css');
  assert.match(css, /\.vault-filter-row\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(css, /\.vault-sample-play\s*\{[^}]*width:\s*44px;\s*height:\s*44px/);
  assert.match(css, /@media\s*\(max-width:\s*700px\)[\s\S]*\.sc-btn-play[\s\S]*min-height:\s*44px/);
  assert.match(css, /@media\s*\(max-width:\s*700px\)[\s\S]*\.vault-sample-row\s*\{[^}]*grid-template-columns:\s*44px/);
});

/* =========================================================================
   6. MAC READ-ONLY INGESTION SCRIPT VERIFICATION
   ========================================================================= */
test('Mac ingestion CLI scans WAV files read-only, computes checksums & peaks, extracts BPM/key, and quarantines Luna', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'keemz-mac-ingest-'));
  try {
    const drumDir = path.join(tmpDir, 'original', 'Drum Loops');
    const lunaDir = path.join(tmpDir, 'luna');
    fs.mkdirSync(drumDir, { recursive: true });
    fs.mkdirSync(lunaDir, { recursive: true });

    const wavBuf = createTestWavBuffer({ sampleRate: 48000, channels: 1, durationSec: 0.25 });
    const wavPath = path.join(drumDir, 'KEEMZ_Kick_Groove_122bpm_Fm.wav');
    const lunaPath = path.join(lunaDir, 'Luna_Pad_120bpm_Cm.wav');
    fs.writeFileSync(wavPath, wavBuf);
    fs.writeFileSync(lunaPath, wavBuf);

    // WAV parser check
    const parsed = parseWavBuffer(wavBuf, 32);
    assert.equal(parsed.sampleRate, 48000);
    assert.equal(parsed.bitsPerSample, 16);
    assert.equal(parsed.peaks.length, 32);
    assert.ok(parsed.durationSec > 0.2 && parsed.durationSec < 0.3);

    // Filename metadata extraction
    assert.deepEqual(parseMetadataFromFilename('KEEMZ_Kick_Groove_122bpm_Fm.wav'), {
      title: 'KEEMZ Kick Groove 122bpm Fm',
      bpm: 122,
      musicalKey: 'Fm'
    });
    assert.deepEqual(parseMetadataFromFilename('Atmosphere_Riser.wav'), {
      title: 'Atmosphere Riser',
      bpm: null,
      musicalKey: null
    });
    assert.equal(inferCategory('Drum Loops/Kick.wav'), 'Drum Loops');
    assert.equal(inferCategory('Bass Loops/Sub.wav'), 'Bass Loops');

    // Original pack scan (read-only + preserves folder structure)
    const origResult = scanPackSource({
      id: 'keemz-test-pack',
      dir: path.join(tmpDir, 'original'),
      licenseStatus: 'preview_only',
      previewAllowed: true,
      downloadAllowed: false
    });
    assert.equal(origResult.accessible, true);
    assert.equal(origResult.wavCount, 1);
    assert.equal(origResult.samples.length, 1);
    assert.equal(origResult.samples[0].relativePath, 'Drum Loops/KEEMZ_Kick_Groove_122bpm_Fm.wav');
    assert.equal(origResult.samples[0].bpm, 122);
    assert.equal(origResult.samples[0].musicalKey, 'Fm');
    assert.equal(origResult.samples[0].sha256.length, 64);
    assert.equal(origResult.samples[0].peaks.length, 48);

    // Restricted pack quarantine: counts checksums but exposes 0 public samples
    const lunaResult = scanPackSource({
      id: 'luna-deep-progressive-starter-pack',
      dir: lunaDir,
      licenseStatus: 'license_review_required',
      previewAllowed: false,
      downloadAllowed: false
    });
    assert.equal(lunaResult.wavCount, 1);
    assert.equal(lunaResult.samples.length, 0, 'quarantined pack must expose 0 samples');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
