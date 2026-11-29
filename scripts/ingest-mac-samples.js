#!/usr/bin/env node
'use strict';

/*
  KEEMZ AUDIO LAB — Read-Only Mac Sample Pack Ingestion & Verification CLI
  ------------------------------------------------------------------------
  Run this tool directly on the studio Mac where the original KEEMZ sample
  packs live. It NEVER modifies or deletes source files.

  Safety defaults:
    - Runs in DRY-RUN mode by default unless `--write` is explicitly passed.
    - Rejects unknown flags or conflicting `--dry-run` + `--write` flags.
    - Quarantines `license_review_required` packs (such as Luna): checksums
      can be inventoried locally, but 0 samples are exported or copied.
    - Never sets public direct `downloadUrl` links; full pack downloads stay
      in private Cloudflare R2 behind verified Paymob checkout (`/api/download`).

  Usage:
    node scripts/ingest-mac-samples.js --dry-run
    node scripts/ingest-mac-samples.js --write --preview-base https://previews.example.com/samples
    node scripts/ingest-mac-samples.js --write --copy-previews public/vault-previews --preview-base /vault-previews
    node scripts/ingest-mac-samples.js --dry-run --source keemz-web-sample-library=/path/to/samples
    node scripts/ingest-mac-samples.js --help
*/

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MANIFEST_PATH = path.resolve(__dirname, '..', 'data', 'sample-vault.json');

const DEFAULT_SOURCES = [
  {
    id: 'keemz-22-progressive-house-vol-1',
    dir: '/Users/keemz/Desktop/Music/Projects/KEEMZ AUDIO LAB/KEEMZ AUDIO LAB/KEEMZ-22 Progressive House Vol.1',
    origin: 'original_keemz',
    licenseStatus: 'preview_only',
    commercialRightsConfirmed: true,
    previewAllowed: true,
    downloadAllowed: false
  },
  {
    id: 'keemz22-deep-progressive-revival',
    dir: '/Users/keemz/Desktop/Music/Projects/KEEMZ AUDIO LAB/KEEMZ22 – Deep Progressive Revival',
    origin: 'original_keemz',
    licenseStatus: 'preview_only',
    commercialRightsConfirmed: true,
    previewAllowed: true,
    downloadAllowed: false
  },
  {
    id: 'keemz-web-sample-library',
    dir: '/Users/keemz/Desktop/Projects/Lab/keemzaudio-source/public/samples',
    origin: 'original_keemz',
    licenseStatus: 'preview_only',
    commercialRightsConfirmed: true,
    previewAllowed: true,
    downloadAllowed: false
  },
  {
    id: 'luna-deep-progressive-starter-pack',
    dir: '/Users/keemz/Desktop/Music/Projects/KEEMZ AUDIO LAB/Luna - Deep Progressive Starter Pack',
    origin: 'third_party_review',
    licenseStatus: 'license_review_required',
    commercialRightsConfirmed: false,
    previewAllowed: false,
    downloadAllowed: false
  }
];

const USAGE = `KEEMZ Audio Lab — Read-Only Mac Sample Pack Ingestion CLI

Usage:
  node scripts/ingest-mac-samples.js [options]

Options:
  --dry-run                  Scan and verify without writing files (safe default)
  --write                    Write updated manifest (and copy previews if --copy-previews is set)
  --preview-base <url|path>  Public preview base URL (https://...) or site path (/vault-previews)
  --copy-previews <dir>      Copy ONLY license-cleared preview audio to <dir> (read-only on source)
  --out <path>               Destination manifest JSON path (default: data/sample-vault.json)
  --manifest <path>          Base manifest template JSON path (default: data/sample-vault.json)
  --source <packId>=<dir>    Override a pack source directory (repeatable)
  -h, --help                 Show this help message

Security guarantees:
  - Source files are opened read-only and are never modified or deleted.
  - Restricted/quarantined packs (e.g. Luna) are never exported or copied.
  - Direct file download URLs are never generated; paid full packs remain behind
    Paymob payment verification + expiring signed Cloudflare R2 links (/api/download).
`;

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function validatePreviewBase(raw) {
  const value = String(raw || '').trim().replace(/\/+$/, '');
  if (!value) return '';
  if (value.includes('..')) {
    throw new Error(`Invalid --preview-base (path traversal not allowed): ${value}`);
  }
  if (value.startsWith('/') && !value.startsWith('//')) {
    if (!/^\/[A-Za-z0-9._~\-/]*$/.test(value)) {
      throw new Error(`Invalid local --preview-base path: ${value}`);
    }
    return value;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') {
      throw new Error('--preview-base remote URL must use https://');
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error('--preview-base must not contain credentials, query params, or fragments');
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch (err) {
    throw new Error(`Invalid --preview-base "${value}": ${err.message}`);
  }
}

function encodeRelativePathForUrl(relativePath) {
  return String(relativePath || '')
    .split('/')
    .filter(Boolean)
    .map(seg => encodeURIComponent(seg))
    .join('/');
}

function parseCliArgs(argv) {
  const opts = {
    help: false,
    dryRun: false,
    write: false,
    previewBase: '',
    copyPreviewsDir: null,
    manifestPath: DEFAULT_MANIFEST_PATH,
    outPath: DEFAULT_MANIFEST_PATH,
    sourceOverrides: {}
  };

  const readValue = (flag, index) => {
    const val = argv[index + 1];
    if (!val || val.startsWith('-')) {
      throw new Error(`Flag ${flag} requires a value.`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--write') {
      opts.write = true;
    } else if (arg === '--preview-base') {
      opts.previewBase = validatePreviewBase(readValue(arg, i));
      i += 1;
    } else if (arg.startsWith('--preview-base=')) {
      opts.previewBase = validatePreviewBase(arg.slice('--preview-base='.length));
    } else if (arg === '--copy-previews') {
      opts.copyPreviewsDir = path.resolve(readValue(arg, i));
      i += 1;
    } else if (arg.startsWith('--copy-previews=')) {
      opts.copyPreviewsDir = path.resolve(arg.slice('--copy-previews='.length));
    } else if (arg === '--out') {
      opts.outPath = path.resolve(readValue(arg, i));
      i += 1;
    } else if (arg.startsWith('--out=')) {
      opts.outPath = path.resolve(arg.slice('--out='.length));
    } else if (arg === '--manifest') {
      opts.manifestPath = path.resolve(readValue(arg, i));
      i += 1;
    } else if (arg.startsWith('--manifest=')) {
      opts.manifestPath = path.resolve(arg.slice('--manifest='.length));
    } else if (arg === '--source') {
      const pair = readValue(arg, i);
      const eq = pair.indexOf('=');
      if (eq <= 0 || eq === pair.length - 1) {
        throw new Error(`Invalid --source "${pair}". Expected format: <packId>=<directory>`);
      }
      opts.sourceOverrides[pair.slice(0, eq).trim()] = path.resolve(pair.slice(eq + 1).trim());
      i += 1;
    } else if (arg.startsWith('--source=')) {
      const pair = arg.slice('--source='.length);
      const eq = pair.indexOf('=');
      if (eq <= 0 || eq === pair.length - 1) {
        throw new Error(`Invalid --source "${pair}". Expected format: <packId>=<directory>`);
      }
      opts.sourceOverrides[pair.slice(0, eq).trim()] = path.resolve(pair.slice(eq + 1).trim());
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (opts.dryRun && opts.write) {
    throw new Error('Cannot combine --dry-run and --write. Use --dry-run to preview or --write to commit changes.');
  }

  // Safe default: dry-run unless --write is explicitly requested
  if (!opts.write) {
    opts.dryRun = true;
  }

  return opts;
}

function inferCategory(relativePath) {
  const lower = relativePath.toLowerCase();
  if (/(drum|kick|hat|snare|clap|perc|top[_\s-]?loop|hihat)/.test(lower)) return 'Drum Loops';
  if (/(bass|sub|808|low)/.test(lower)) return 'Bass Loops';
  if (/(synth|pad|arp|lead|chord|melod|pluck|piano|keys|atmos)/.test(lower)) return 'Synth Loops';
  if (/(fx|riser|sweep|impact|downlifter|uplifter|noise|transition|vox|vocal)/.test(lower)) return 'FX';
  return 'Full Packs';
}

function parseMetadataFromFilename(filename) {
  const base = path.basename(filename, path.extname(filename));
  let bpm = null;
  const bpmMatch =
    base.match(/(?:^|[^a-z0-9])(8\d|9\d|1[0-6]\d)\s*bpm(?=$|[^a-z0-9])/i) ||
    base.match(/(?:^|[_\-\s])(1[0-4]\d)(?:[_\-\s]|$)/);
  if (bpmMatch) {
    const candidate = Number(bpmMatch[1]);
    if (candidate >= 70 && candidate <= 170) bpm = candidate;
  }

  let musicalKey = null;
  const keyMatch = base.match(/(?:^|[_\-\s])([A-G](?:#|b)?\s?(?:min|maj|minor|major|m))(?=[_\-\s.]|$)/i);
  if (keyMatch) {
    const raw = keyMatch[1].replace(/\s+/g, '');
    musicalKey = raw.charAt(0).toUpperCase() + raw.slice(1).replace(/minor/i, 'm').replace(/major/i, 'maj');
  }

  const title = base.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return { title, bpm, musicalKey };
}

/**
 * Parse standard RIFF/WAVE PCM header and extract 48 normalized waveform peaks.
 * Safe against truncated or non-PCM WAV chunks.
 */
function parseWavBuffer(buffer, barCount = 48) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = null;
  let channels = null;
  let sampleRate = null;
  let bitsPerSample = null;
  let dataOffset = null;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ' && bodyStart + 16 <= buffer.length) {
      audioFormat = buffer.readUInt16LE(bodyStart);
      channels = buffer.readUInt16LE(bodyStart + 2);
      sampleRate = buffer.readUInt32LE(bodyStart + 4);
      bitsPerSample = buffer.readUInt16LE(bodyStart + 14);
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, Math.max(0, buffer.length - bodyStart));
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (!channels || !sampleRate || !bitsPerSample || dataOffset === null || !dataSize) {
    return null;
  }

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const frameSize = bytesPerSample * channels;
  const totalFrames = Math.floor(dataSize / frameSize);
  const durationSec = sampleRate > 0 ? Math.round((totalFrames / sampleRate) * 100) / 100 : null;

  const peaks = [];
  if (totalFrames > 0 && (audioFormat === 1 || audioFormat === 3)) {
    const framesPerBar = Math.max(1, Math.floor(totalFrames / barCount));
    const maxStep = Math.max(1, Math.floor(framesPerBar / 64));
    for (let bar = 0; bar < barCount; bar += 1) {
      const startFrame = bar * framesPerBar;
      const endFrame = Math.min(totalFrames, startFrame + framesPerBar);
      let peak = 0;
      for (let frame = startFrame; frame < endFrame; frame += maxStep) {
        const pos = dataOffset + frame * frameSize;
        let sample = 0;
        if (audioFormat === 1 && bitsPerSample === 16 && pos + 2 <= buffer.length) {
          sample = Math.abs(buffer.readInt16LE(pos)) / 32768;
        } else if (audioFormat === 1 && bitsPerSample === 24 && pos + 3 <= buffer.length) {
          const val = (buffer[pos] | (buffer[pos + 1] << 8) | (buffer[pos + 2] << 16)) << 8 >> 8;
          sample = Math.abs(val) / 8388608;
        } else if (audioFormat === 3 && bitsPerSample === 32 && pos + 4 <= buffer.length) {
          sample = Math.min(1, Math.abs(buffer.readFloatLE(pos)));
        }
        if (sample > peak) peak = sample;
      }
      peaks.push(Math.round(Math.max(0.06, Math.min(1, peak)) * 1000) / 1000);
    }
  }

  return { channels, sampleRate, bitsPerSample, durationSec, peaks };
}

function walkAudioFiles(dir, rootDir = dir) {
  const found = [];
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...walkAudioFiles(full, rootDir));
    } else if (/\.(wav|mp3)$/i.test(entry.name)) {
      found.push({
        fullPath: full,
        relativePath: path.relative(rootDir, full).split(path.sep).join('/'),
        filename: entry.name,
        ext: path.extname(entry.name).toLowerCase()
      });
    }
  }
  return found.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

function scanPackSource(source, { previewPublicBase = '', copyPreviewsDir = null, writeCopy = false } = {}) {
  if (!fs.existsSync(source.dir)) {
    return {
      id: source.id,
      accessible: false,
      wavCount: 0,
      mp3Count: 0,
      totalBytes: 0,
      copiedCount: 0,
      samples: [],
      checksums: {}
    };
  }

  const normalizedBase = previewPublicBase ? validatePreviewBase(previewPublicBase) : '';
  const files = walkAudioFiles(source.dir);
  const samples = [];
  const checksums = {};
  let wavCount = 0;
  let mp3Count = 0;
  let totalBytes = 0;
  let copiedCount = 0;

  for (const item of files) {
    const buffer = fs.readFileSync(item.fullPath);
    const hash = sha256Buffer(buffer);
    totalBytes += buffer.length;
    checksums[item.relativePath] = hash;
    if (item.ext === '.wav') wavCount += 1;
    if (item.ext === '.mp3') mp3Count += 1;

    // Never expose or copy restricted/unlicensed packs
    if (!source.previewAllowed || source.licenseStatus === 'license_review_required') {
      continue;
    }

    if (copyPreviewsDir && writeCopy) {
      const destPath = path.join(copyPreviewsDir, source.id, ...item.relativePath.split('/'));
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(item.fullPath, destPath);
      const copiedHash = sha256Buffer(fs.readFileSync(destPath));
      if (copiedHash !== hash) {
        throw new Error(`SHA-256 verification failed after copying ${item.relativePath}`);
      }
      copiedCount += 1;
    }

    const meta = parseMetadataFromFilename(item.filename);
    const wavInfo = item.ext === '.wav' ? parseWavBuffer(buffer) : null;
    const slug = `${source.id}-${item.relativePath}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 96);

    const previewUrl = normalizedBase
      ? `${normalizedBase}/${encodeURIComponent(source.id)}/${encodeRelativePathForUrl(item.relativePath)}`
      : null;

    samples.push({
      id: slug,
      packId: source.id,
      title: meta.title,
      filename: item.filename,
      relativePath: item.relativePath,
      category: inferCategory(item.relativePath),
      bpm: meta.bpm,
      musicalKey: meta.musicalKey,
      durationSec: wavInfo?.durationSec || null,
      sampleRate: wavInfo?.sampleRate || null,
      bitsPerSample: wavInfo?.bitsPerSample || null,
      sizeBytes: buffer.length,
      sha256: hash,
      peaks: wavInfo?.peaks || [],
      assetStatus: previewUrl ? 'ready' : 'pending_sync',
      previewUrl,
      // Full downloads are ALWAYS served via private R2 + Paymob verification (/api/download)
      downloadAllowed: false,
      downloadUrl: null,
      downloadDelivery: 'signed_r2_after_payment'
    });
  }

  return {
    id: source.id,
    accessible: true,
    wavCount,
    mp3Count,
    totalBytes,
    copiedCount,
    samples,
    checksums
  };
}

function runCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    console.log(USAGE);
    return { exitCode: 0 };
  }

  const manifest = JSON.parse(fs.readFileSync(opts.manifestPath, 'utf8'));
  const sources = DEFAULT_SOURCES.map(src => ({
    ...src,
    dir: opts.sourceOverrides[src.id] || src.dir
  }));

  const results = sources.map(src =>
    scanPackSource(src, {
      previewPublicBase: opts.previewBase,
      copyPreviewsDir: opts.copyPreviewsDir,
      writeCopy: opts.write && !opts.dryRun
    })
  );
  const accessible = results.filter(r => r.accessible);

  console.log(`Scanned ${sources.length} Mac pack paths — ${accessible.length} accessible (${opts.dryRun ? 'DRY RUN' : 'WRITE MODE'}).`);
  for (const r of results) {
    const copyNote = r.copiedCount ? `, copied ${r.copiedCount} verified previews` : '';
    console.log(
      `  - ${r.id}: ${r.accessible ? `OK (${r.wavCount} WAV, ${r.mp3Count} MP3, ${(r.totalBytes / 1048576).toFixed(1)} MB${copyNote})` : 'NOT ACCESSIBLE ON THIS HOST'}`
    );
  }

  if (!accessible.length) {
    console.error('No studio Mac folders were accessible on this host. Manifest left untouched.');
    return { exitCode: 1 };
  }

  const allSamples = results.flatMap(r => r.samples);
  for (const pack of manifest.packs) {
    const found = results.find(r => r.id === pack.id);
    if (!found || !found.accessible) continue;
    pack.inventory.wavFiles = found.wavCount;
    pack.inventory.mp3Previews = found.mp3Count;
    pack.inventory.approximateSizeMb = Math.round(found.totalBytes / 1048576);
    pack.inventory.syncedFiles = found.samples.filter(s => s.assetStatus === 'ready').length;
    if (pack.licenseStatus !== 'license_review_required') {
      const hasReadyPreviews = found.samples.some(s => s.assetStatus === 'ready');
      pack.assetStatus = hasReadyPreviews ? 'ready' : 'pending_sync';
      if (hasReadyPreviews) {
        pack.licenseStatus = 'preview_only';
        pack.licenseLabel = 'Original KEEMZ · Previews Synced · Paid Signed R2 Download';
      }
    }
  }

  manifest.samples = allSamples;
  manifest.updatedAt = new Date().toISOString();
  manifest.syncStatus = {
    ...manifest.syncStatus,
    retrievedFiles: allSamples.filter(s => s.assetStatus === 'ready').length,
    syncedFromStudioMac: true,
    lastSyncedAt: manifest.updatedAt
  };

  if (opts.dryRun) {
    console.log(`Dry run complete — ${allSamples.length} authorized sample entries prepared (no files modified).`);
    return { exitCode: 0, manifest, results };
  }

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.writeFileSync(opts.outPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Wrote verified Sample Vault manifest to ${opts.outPath} (${allSamples.length} authorized entries).`);
  return { exitCode: 0, manifest, results };
}

if (require.main === module) {
  try {
    const { exitCode } = runCli(process.argv.slice(2));
    process.exit(exitCode);
  } catch (error) {
    console.error(`Error: ${error.message}\n`);
    console.error(USAGE);
    process.exit(2);
  }
}

module.exports = {
  DEFAULT_SOURCES,
  USAGE,
  parseCliArgs,
  validatePreviewBase,
  encodeRelativePathForUrl,
  inferCategory,
  parseMetadataFromFilename,
  parseWavBuffer,
  scanPackSource,
  sha256Buffer,
  runCli
};
