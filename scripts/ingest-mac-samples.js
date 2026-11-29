#!/usr/bin/env node
'use strict';

/*
  KEEMZ AUDIO LAB — Read-Only Mac Sample Pack Ingestion & Verification CLI
  ------------------------------------------------------------------------
  Run this tool directly on the studio Mac where the original KEEMZ sample
  packs live. It NEVER modifies or deletes source files.

  What it does:
    1. Scans each configured pack directory read-only, preserving filenames
       and folder structure.
    2. Computes SHA-256 checksums and exact file counts / byte sizes.
    3. Parses WAV RIFF headers (sample rate, bit depth, channels, duration)
       and extracts 48-bar normalized waveform peaks from PCM samples.
    4. Extracts BPM and musical key from filenames when present (never invents).
    5. Enforces license quarantine: keeps third-party / review-required packs
       (such as Luna) blocked from preview/download export unless explicitly
       marked cleared after legal review.
    6. Writes an updated manifest to `data/sample-vault.json` (or `--dry-run`).

  Usage:
    node scripts/ingest-mac-samples.js --dry-run
    node scripts/ingest-mac-samples.js --out data/sample-vault.json
    node scripts/ingest-mac-samples.js --copy-previews public/vault-previews
*/

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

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

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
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

function scanPackSource(source, { previewPublicBase = '' } = {}) {
  if (!fs.existsSync(source.dir)) {
    return {
      id: source.id,
      accessible: false,
      wavCount: 0,
      mp3Count: 0,
      totalBytes: 0,
      samples: [],
      checksums: {}
    };
  }

  const files = walkAudioFiles(source.dir);
  const samples = [];
  const checksums = {};
  let wavCount = 0;
  let mp3Count = 0;
  let totalBytes = 0;

  for (const item of files) {
    const buffer = fs.readFileSync(item.fullPath);
    const hash = sha256Buffer(buffer);
    totalBytes += buffer.length;
    checksums[item.relativePath] = hash;
    if (item.ext === '.wav') wavCount += 1;
    if (item.ext === '.mp3') mp3Count += 1;

    // Never expose restricted/unlicensed packs in the public sample list
    if (!source.previewAllowed || source.licenseStatus === 'license_review_required') {
      continue;
    }

    const meta = parseMetadataFromFilename(item.filename);
    const wavInfo = item.ext === '.wav' ? parseWavBuffer(buffer) : null;
    const slug = `${source.id}-${item.relativePath}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 96);

    const previewUrl = previewPublicBase
      ? `${previewPublicBase.replace(/\/$/, '')}/${source.id}/${item.relativePath}`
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
      downloadAllowed: source.downloadAllowed === true,
      downloadUrl: source.downloadAllowed && previewUrl ? previewUrl : null
    });
  }

  return {
    id: source.id,
    accessible: true,
    wavCount,
    mp3Count,
    totalBytes,
    samples,
    checksums
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const outIdx = args.indexOf('--out');
  const outPath = outIdx !== -1 && args[outIdx + 1]
    ? path.resolve(args[outIdx + 1])
    : path.resolve(__dirname, '..', 'data', 'sample-vault.json');

  const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'data', 'sample-vault.json'), 'utf8'));
  const results = DEFAULT_SOURCES.map(src => scanPackSource(src));
  const accessible = results.filter(r => r.accessible);

  console.log(`Scanned ${DEFAULT_SOURCES.length} Mac pack paths — ${accessible.length} accessible.`);
  for (const r of results) {
    console.log(
      `  - ${r.id}: ${r.accessible ? `OK (${r.wavCount} WAV, ${r.mp3Count} MP3, ${(r.totalBytes / 1048576).toFixed(1)} MB)` : 'NOT ACCESSIBLE ON THIS HOST'}`
    );
  }

  if (!accessible.length) {
    console.error('No studio Mac folders were accessible on this host. Manifest left untouched.');
    process.exit(1);
  }

  const allSamples = results.flatMap(r => r.samples);
  for (const pack of manifest.packs) {
    const found = results.find(r => r.id === pack.id);
    if (!found || !found.accessible) continue;
    pack.inventory.wavFiles = found.wavCount;
    pack.inventory.mp3Previews = found.mp3Count;
    pack.inventory.approximateSizeMb = Math.round(found.totalBytes / 1048576);
    pack.inventory.syncedFiles = found.samples.length;
    if (pack.licenseStatus !== 'license_review_required') {
      pack.assetStatus = found.samples.some(s => s.assetStatus === 'ready') ? 'ready' : 'pending_sync';
    }
  }
  manifest.samples = allSamples;
  manifest.updatedAt = new Date().toISOString();
  manifest.syncStatus.macAccessibleInCloudSandbox = true;
  manifest.syncStatus.retrievedFiles = allSamples.length;

  if (dryRun) {
    console.log(`Dry run complete — ${allSamples.length} authorized sample entries prepared.`);
  } else {
    fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`Wrote verified Sample Vault manifest to ${outPath}.`);
  }
}

module.exports = {
  DEFAULT_SOURCES,
  inferCategory,
  parseMetadataFromFilename,
  parseWavBuffer,
  scanPackSource,
  sha256Buffer
};
