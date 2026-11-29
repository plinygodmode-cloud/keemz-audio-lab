'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const {
  loadVault,
  filterVault,
  evaluateDownloadPermission,
  safeSignedDownloadUrl,
  isPackRestricted
} = require('../lib/vault');
const { issueDownloadToken } = require('../lib/security');
const vaultHandler = require('../api/vault');
const { applyEnv } = require('./helpers');
const {
  parseCliArgs,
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
   1. SAMPLE CATALOG & API TESTS (INCLUDING SIGNED R2 STORE BRIDGE)
   ========================================================================= */
test('Sample Vault catalog loads honest Mac inventory without fabricated audio or private path leaks', async () => {
  const vault = loadVault();
  assert.equal(vault.packs.length, 4);
  assert.equal(vault.syncStatus.originalCatalogedWavCount, 523); // 157 + 216 + 150
  assert.equal(vault.syncStatus.restrictedCatalogedWavCount, 109); // Luna
  assert.equal(vault.samples.length, 0, 'must not fabricate WAV sample entries when Mac is inaccessible');

  // Verify every pack cover asset actually exists locally and Luna is quarantined
  for (const pack of vault.packs) {
    assert.ok(fs.existsSync(path.join(ROOT, pack.artwork)), `missing cover artwork ${pack.artwork}`);
    assert.equal(pack.downloadAllowed, false, 'unauthenticated vault must never allow unverified direct downloads');
  }
  assert.equal(isPackRestricted('luna-deep-progressive-starter-pack'), true);
  assert.equal(isPackRestricted('keemz-22-progressive-house-vol-1'), false);

  // Test GET /api/vault handler when store is unconfigured
  const res = mockRes();
  await vaultHandler({ method: 'GET', url: '/api/vault', query: {}, headers: { host: 'localhost' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.packs.length, 4);
  assert.ok(!JSON.stringify(res.body).includes('/Users/keemz'), 'must never leak local Mac filesystem paths');

  // Test GET /api/vault cross-referencing live Paymob + R2 catalog without leaking R2 object keys
  const restore = applyEnv({
    PRODUCTS_JSON: JSON.stringify([
      {
        id: 'keemz-22-progressive-house-vol-1',
        name: 'KEEMZ-22 Progressive House Vol.1',
        priceMinor: 49900,
        currency: 'EGP',
        active: true
      }
    ]),
    DOWNLOAD_OBJECTS_JSON: JSON.stringify({
      'keemz-22-progressive-house-vol-1': 'private/r2-secret/keemz-vol-1.zip',
      'luna-deep-progressive-starter-pack': 'private/r2-secret/luna.zip'
    })
  });
  try {
    const liveRes = mockRes();
    await vaultHandler({ method: 'GET', url: '/api/vault', query: {}, headers: { host: 'localhost' } }, liveRes);
    assert.equal(liveRes.statusCode, 200);
    const vol1 = liveRes.body.packs.find(p => p.id === 'keemz-22-progressive-house-vol-1');
    const luna = liveRes.body.packs.find(p => p.id === 'luna-deep-progressive-starter-pack');
    assert.equal(vol1.storeAvailable, true);
    assert.equal(vol1.storePriceMinor, 49900);
    assert.equal(vol1.storeCurrency, 'EGP');
    assert.equal(vol1.downloadDelivery, 'signed_r2_after_payment');
    assert.equal(luna.storeAvailable, false, 'quarantined Luna pack must NEVER become purchasable');
    assert.ok(!JSON.stringify(liveRes.body).includes('r2-secret'), 'must NEVER leak R2 object keys in /api/vault');
  } finally {
    restore();
  }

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
        licenseStatus: 'preview_only',
        commercialRightsConfirmed: true,
        previewAllowed: true,
        downloadAllowed: false,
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
        previewUrl: 'https://previews.keemzaudiolab.com/prog-v1/Deep%20Kick.wav',
        downloadUrl: 'https://previews.keemzaudiolab.com/prog-v1/Deep%20Kick.wav'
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
        downloadUrl: null
      }
    ]
  });

  // Public vault load MUST strip any direct downloadUrl even if accidentally present in JSON
  for (const s of fixture.samples) {
    assert.equal(s.canDownload, false, 'public vault must never expose direct unverified download links');
    assert.equal(s.downloadUrl, null);
  }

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
   3. SIGNED-R2 DOWNLOAD PERMISSIONS & LICENSING ENFORCEMENT TESTS
   ========================================================================= */
test('Download permissions strictly require signed /api/download tokens and reject direct file links & restricted packs', () => {
  const realToken = issueDownloadToken(
    {
      ref: 'KAL-0123456789abcdef01234567',
      productId: 'keemz-22-progressive-house-vol-1',
      transactionId: '991100',
      email: 'buyer@example.com'
    },
    'unit-test-download-secret'
  );
  const signedDownloadRoute = `/api/download?token=${realToken}`;

  // Luna / third-party pack under license review must ALWAYS be blocked even with a signed token
  const lunaPack = {
    id: 'luna-deep-progressive-starter-pack',
    licenseStatus: 'license_review_required',
    commercialRightsConfirmed: false,
    previewAllowed: false,
    downloadAllowed: true,
    assetStatus: 'ready',
    signedDownloadUrl: signedDownloadRoute
  };
  assert.equal(
    evaluateDownloadPermission(lunaPack, { assetStatus: 'ready', downloadUrl: signedDownloadRoute }).allowed,
    false
  );
  assert.equal(evaluateDownloadPermission(lunaPack).allowed, false);

  // Preview-only pack allows previews but NEVER exposes downloads
  const previewOnlyPack = {
    id: 'keemz-preview-only',
    licenseStatus: 'preview_only',
    commercialRightsConfirmed: true,
    previewAllowed: true,
    downloadAllowed: true,
    assetStatus: 'ready',
    signedDownloadUrl: signedDownloadRoute
  };
  assert.equal(
    evaluateDownloadPermission(previewOnlyPack, { assetStatus: 'ready', downloadUrl: signedDownloadRoute }).allowed,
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

  // Cleared & synced pack: MUST reject ALL direct file URLs (static WAV/ZIP, remote CDN, raw R2, traversal)
  const clearedPack = {
    id: 'keemz-22-progressive-house-vol-1',
    licenseStatus: 'cleared_for_download',
    commercialRightsConfirmed: true,
    previewAllowed: true,
    downloadAllowed: true,
    assetStatus: 'ready',
    signedDownloadUrl: signedDownloadRoute
  };
  const rejectedUrls = [
    '/vault/authorized-loop.wav',
    '/samples/pack.zip',
    '/../etc/passwd',
    'https://evil.example/a.wav',
    'https://bucket.acct.r2.cloudflarestorage.com/packs/a.zip',
    '/api/download?token=unsigned-no-dot',
    '/api/download?token=abc.def&extra=1'
  ];
  for (const badUrl of rejectedUrls) {
    assert.equal(safeSignedDownloadUrl(badUrl), null, `must reject unsafe/direct download URL: ${badUrl}`);
    assert.equal(
      evaluateDownloadPermission(clearedPack, { assetStatus: 'ready', downloadUrl: badUrl }).allowed,
      false,
      `evaluateDownloadPermission must reject direct/unsafe URL: ${badUrl}`
    );
  }

  // Missing asset rejected even with valid signed token
  assert.equal(
    evaluateDownloadPermission(clearedPack, { assetStatus: 'missing', downloadUrl: signedDownloadRoute }).allowed,
    false
  );

  // Valid signed `/api/download?token=<payload>.<sig>` succeeds ONLY for cleared & ready pack
  const samplePerm = evaluateDownloadPermission(clearedPack, { assetStatus: 'ready', downloadUrl: signedDownloadRoute });
  assert.equal(samplePerm.allowed, true);
  assert.equal(samplePerm.url, signedDownloadRoute);

  const packPerm = evaluateDownloadPermission(clearedPack);
  assert.equal(packPerm.allowed, true);
  assert.equal(packPerm.url, signedDownloadRoute);

  // Verify Luna samples and raw R2 preview URLs are stripped completely during loadVault sanitization
  const sanitized = loadVault({
    packs: [lunaPack, clearedPack],
    samples: [
      { id: 'luna-1', packId: lunaPack.id, title: 'Leak Test', previewUrl: '/vault/luna.wav', downloadUrl: signedDownloadRoute, assetStatus: 'ready' },
      { id: 'r2-leak', packId: clearedPack.id, title: 'R2 Leak', previewUrl: 'https://bucket.acct.r2.cloudflarestorage.com/private.wav', downloadUrl: '/vault/private.wav', assetStatus: 'ready' }
    ]
  });
  assert.equal(sanitized.samples.find(s => s.id === 'luna-1'), undefined, 'samples from restricted packs must never be published');
  const r2Sample = sanitized.samples.find(s => s.id === 'r2-leak');
  assert.equal(r2Sample.previewUrl, null, 'private R2 S3 endpoint URLs must be rejected as public previews');
  assert.equal(r2Sample.downloadUrl, null, 'direct download URLs must be stripped');
});

/* =========================================================================
   4. AUDIO PREVIEWS, SIGNED-R2 CLIENT GATE & MISSING AUDIO RESILIENCE TESTS
   ========================================================================= */
test('Sample Vault frontend plays previews, blocks direct download URLs, ducks audio, and handles 404 audio cleanly', async () => {
  let ducked = false;
  let scPaused = false;
  const audioInstances = [];

  const validSignedRoute = `/api/download?token=${issueDownloadToken(
    {
      ref: 'KAL-0123456789abcdef01234567',
      productId: 'pack-1',
      transactionId: '777001',
      email: 'buyer@example.com'
    },
    'unit-test-secret'
  )}`;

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
            downloadAllowed: false,
            storeAvailable: true,
            storeProductId: 'pack-1',
            storePriceMinor: 35000,
            storeCurrency: 'EGP',
            assetStatus: 'ready'
          }
        ],
        samples: [
          {
            id: 'valid-signed',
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
            downloadUrl: validSignedRoute,
            licenseStatus: 'cleared_for_download'
          },
          {
            id: 'direct-wav-attempt',
            packId: 'pack-1',
            packName: 'Test Pack',
            title: 'Blocked Direct Download',
            category: 'Drum Loops',
            assetStatus: 'ready',
            previewUrl: '/vault/direct.wav',
            canDownload: true,
            downloadUrl: '/vault/direct.wav',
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
  const playValid = vaultApi.playSample('valid-signed');
  assert.equal(playValid.ok, true);
  assert.equal(vaultApi.getState().playingSampleId, 'valid-signed');
  assert.equal(scPaused, true);
  assert.equal(ducked, true);

  vaultApi.seekSample('valid-signed', 0.5);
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

  // 4. Client download gate accepts ONLY signed `/api/download?token=...` and REJECTS direct `/vault/*.wav`
  const samples = vaultApi.filteredData().samples;
  assert.equal(vaultApi.canDownloadSample(samples.find(s => s.id === 'valid-signed')), true);
  assert.equal(vaultApi.canDownloadSample(samples.find(s => s.id === 'direct-wav-attempt')), false);
  assert.equal(vaultApi.canDownloadSample(samples.find(s => s.id === 'null-preview')), false);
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
   6. MAC READ-ONLY INGESTION CLI — FLAGS, SAFETY & END-TO-END VERIFICATION
   ========================================================================= */
test('Mac ingestion CLI parses all documented flags strictly, defaults to safe dry-run, copies only cleared previews, and quarantines Luna', () => {
  // Flag parser unit assertions
  assert.equal(parseCliArgs([]).dryRun, true, 'must default safely to dry-run when --write is omitted');
  assert.equal(parseCliArgs(['--dry-run']).dryRun, true);
  assert.equal(parseCliArgs(['--write']).dryRun, false);
  assert.equal(
    parseCliArgs(['--write', '--preview-base', 'https://previews.keemz.audio/samples/']).previewBase,
    'https://previews.keemz.audio/samples'
  );
  assert.throws(() => parseCliArgs(['--dry-run', '--write']), /Cannot combine/);
  assert.throws(() => parseCliArgs(['--unknown-flag']), /Unknown argument/);
  assert.throws(() => parseCliArgs(['--preview-base', 'http://insecure.example/x']), /https/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'keemz-mac-ingest-'));
  const cliPath = path.join(ROOT, 'scripts', 'ingest-mac-samples.js');
  try {
    const drumDir = path.join(tmpDir, 'original', 'Drum Loops');
    const lunaDir = path.join(tmpDir, 'luna');
    const copyDest = path.join(tmpDir, 'copied-previews');
    const outManifest = path.join(tmpDir, 'out-vault.json');
    fs.mkdirSync(drumDir, { recursive: true });
    fs.mkdirSync(lunaDir, { recursive: true });

    const wavBuf = createTestWavBuffer({ sampleRate: 48000, channels: 1, durationSec: 0.25 });
    const wavPath = path.join(drumDir, 'KEEMZ_Kick_Groove_122bpm_Fm.wav');
    const lunaPath = path.join(lunaDir, 'Luna_Pad_120bpm_Cm.wav');
    fs.writeFileSync(wavPath, wavBuf);
    fs.writeFileSync(lunaPath, wavBuf);

    // WAV parser + filename extraction checks
    const parsed = parseWavBuffer(wavBuf, 32);
    assert.equal(parsed.sampleRate, 48000);
    assert.equal(parsed.bitsPerSample, 16);
    assert.equal(parsed.peaks.length, 32);
    assert.ok(parsed.durationSec > 0.2 && parsed.durationSec < 0.3);

    assert.deepEqual(parseMetadataFromFilename('KEEMZ_Kick_Groove_122bpm_Fm.wav'), {
      title: 'KEEMZ Kick Groove 122bpm Fm',
      bpm: 122,
      musicalKey: 'Fm'
    });
    assert.equal(inferCategory('Drum Loops/Kick.wav'), 'Drum Loops');

    // Subprocess: --help succeeds
    const helpOut = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
    assert.match(helpOut, /--dry-run/);
    assert.match(helpOut, /--write/);
    assert.match(helpOut, /--preview-base/);
    assert.match(helpOut, /--copy-previews/);

    // Subprocess: unknown flag exits 2 cleanly without writing
    const badRun = spawnSync(process.execPath, [cliPath, '--invalid-flag', '--out', outManifest], { encoding: 'utf8' });
    assert.equal(badRun.status, 2);
    assert.equal(fs.existsSync(outManifest), false);

    // Subprocess: --dry-run does NOT write manifest or copy previews
    const dryOut = execFileSync(
      process.execPath,
      [
        cliPath,
        '--dry-run',
        '--source', `keemz-web-sample-library=${path.join(tmpDir, 'original')}`,
        '--source', `luna-deep-progressive-starter-pack=${lunaDir}`,
        '--preview-base', 'https://previews.keemzaudiolab.com/samples',
        '--copy-previews', copyDest,
        '--out', outManifest
      ],
      { encoding: 'utf8' }
    );
    assert.match(dryOut, /DRY RUN/);
    assert.equal(fs.existsSync(outManifest), false, '--dry-run must NOT write output manifest');
    assert.equal(fs.existsSync(copyDest), false, '--dry-run must NOT copy preview files');

    // Subprocess: --write writes manifest, URL-encodes previewUrl, sets downloadUrl=null, copies ONLY cleared previews, quarantines Luna
    execFileSync(
      process.execPath,
      [
        cliPath,
        '--write',
        '--source', `keemz-web-sample-library=${path.join(tmpDir, 'original')}`,
        '--source', `luna-deep-progressive-starter-pack=${lunaDir}`,
        '--preview-base', 'https://previews.keemzaudiolab.com/samples',
        '--copy-previews', copyDest,
        '--out', outManifest
      ],
      { encoding: 'utf8' }
    );

    assert.equal(fs.existsSync(outManifest), true, '--write must create output manifest');
    const written = JSON.parse(fs.readFileSync(outManifest, 'utf8'));
    assert.equal(written.samples.length, 1, 'must export ONLY cleared original sample and 0 Luna samples');
    const sample = written.samples[0];
    assert.equal(sample.packId, 'keemz-web-sample-library');
    assert.equal(sample.bpm, 122);
    assert.equal(sample.musicalKey, 'Fm');
    assert.equal(
      sample.previewUrl,
      'https://previews.keemzaudiolab.com/samples/keemz-web-sample-library/Drum%20Loops/KEEMZ_Kick_Groove_122bpm_Fm.wav'
    );
    assert.equal(sample.downloadAllowed, false, 'CLI must never enable direct static downloads');
    assert.equal(sample.downloadUrl, null, 'CLI must never set downloadUrl to a public preview URL');
    assert.equal(sample.downloadDelivery, 'signed_r2_after_payment');

    // Verify cleared preview was copied intact and Luna was NOT copied
    const copiedOrig = path.join(copyDest, 'keemz-web-sample-library', 'Drum Loops', 'KEEMZ_Kick_Groove_122bpm_Fm.wav');
    assert.equal(fs.existsSync(copiedOrig), true);
    assert.equal(fs.readFileSync(copiedOrig).equals(wavBuf), true, 'copied WAV must match source byte-for-byte');
    assert.equal(fs.existsSync(path.join(copyDest, 'luna-deep-progressive-starter-pack')), false, 'Luna must NEVER be copied');

    // Source files untouched (read-only guarantee)
    assert.equal(fs.readFileSync(wavPath).equals(wavBuf), true);
    assert.equal(fs.readFileSync(lunaPath).equals(wavBuf), true);

    // Verify scanPackSource helper directly as well
    const lunaScan = scanPackSource({
      id: 'luna-deep-progressive-starter-pack',
      dir: lunaDir,
      licenseStatus: 'license_review_required',
      previewAllowed: false,
      downloadAllowed: false
    });
    assert.equal(lunaScan.wavCount, 1);
    assert.equal(lunaScan.samples.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
