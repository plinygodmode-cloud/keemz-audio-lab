'use strict';

/*
  Sample Vault domain layer.
  --------------------------
  Loads and validates the Sample Vault manifest (`data/sample-vault.json` or
  optional `VAULT_MANIFEST_JSON` environment override), enforces licensing &
  download permissions, performs category/text filtering, and produces a
  browser-safe payload that never leaks local paths or private storage keys.
*/

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MANIFEST_PATH = path.resolve(__dirname, '..', 'data', 'sample-vault.json');

const ALLOWED_LICENSE_STATES = new Set([
  'cleared_for_download',
  'preview_only',
  'owner_original_pending_sync',
  'license_review_required'
]);

const ALLOWED_ASSET_STATES = new Set(['ready', 'pending_sync', 'missing', 'restricted']);

const SAFE_LOCAL_PATH = /^\/[A-Za-z0-9._~\-/]+$/;

function cleanText(value, max = 240) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function safeLocalAssetPath(value) {
  const raw = cleanText(value, 320);
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return null;
  if (raw.includes('..') || !SAFE_LOCAL_PATH.test(raw)) return null;
  return raw;
}

/**
 * Determine whether a sample or pack is authorized for public download.
 * Never permits downloads for packs under license review, pending sync,
 * missing files, or without confirmed commercial redistribution rights.
 */
function evaluateDownloadPermission(pack, sample = null) {
  if (!pack || typeof pack !== 'object') {
    return { allowed: false, reason: 'Pack metadata is unavailable.' };
  }
  if (pack.licenseStatus === 'license_review_required' || pack.commercialRightsConfirmed !== true) {
    return {
      allowed: false,
      reason: pack.restrictionReason || 'Commercial redistribution rights are not confirmed for this pack.'
    };
  }
  if (pack.licenseStatus === 'preview_only') {
    return {
      allowed: false,
      reason: 'Preview playback only — full download rights are not enabled.'
    };
  }
  if (pack.licenseStatus !== 'cleared_for_download' || pack.downloadAllowed !== true) {
    return {
      allowed: false,
      reason: 'Files are awaiting studio sync and authorized private storage configuration.'
    };
  }
  if (pack.assetStatus !== 'ready') {
    return {
      allowed: false,
      reason: 'Pack audio assets are not yet synced.'
    };
  }

  if (sample) {
    if (sample.downloadAllowed === false) {
      return {
        allowed: false,
        reason: 'This individual sample is preview-only.'
      };
    }
    if (sample.assetStatus !== 'ready') {
      return {
        allowed: false,
        reason: 'Audio file is missing or not yet synced.'
      };
    }
    const safeUrl = safeLocalAssetPath(sample.downloadUrl);
    if (!safeUrl) {
      return {
        allowed: false,
        reason: 'No authorized download route is configured for this sample.'
      };
    }
    return { allowed: true, reason: 'Authorized download', url: safeUrl };
  }

  return { allowed: true, reason: 'Authorized pack download' };
}

function normalizePeaks(peaks) {
  if (!Array.isArray(peaks) || !peaks.length) return [];
  return peaks
    .slice(0, 96)
    .map(v => {
      const n = Number(v);
      if (!Number.isFinite(n)) return 0.1;
      return Math.round(Math.max(0.05, Math.min(1, n)) * 1000) / 1000;
    });
}

function sanitizePack(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanText(raw.id, 80).toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(id)) return null;

  const licenseStatus = ALLOWED_LICENSE_STATES.has(raw.licenseStatus)
    ? raw.licenseStatus
    : 'license_review_required';
  const assetStatus = ALLOWED_ASSET_STATES.has(raw.assetStatus)
    ? raw.assetStatus
    : 'pending_sync';

  const commercialRightsConfirmed = raw.commercialRightsConfirmed === true && licenseStatus !== 'license_review_required';
  const previewAllowed = raw.previewAllowed === true && licenseStatus !== 'license_review_required';
  const downloadAllowed =
    raw.downloadAllowed === true &&
    commercialRightsConfirmed &&
    licenseStatus === 'cleared_for_download' &&
    assetStatus === 'ready';

  const inventory = raw.inventory && typeof raw.inventory === 'object' ? raw.inventory : {};
  return {
    id,
    code: cleanText(raw.code, 24) || 'KAL / VAULT',
    name: cleanText(raw.name, 140) || id,
    artist: cleanText(raw.artist, 80) || 'KEEMZ',
    origin: cleanText(raw.origin, 40) || 'original_keemz',
    description: cleanText(raw.description, 500),
    artwork: safeLocalAssetPath(raw.artwork) || '/assets/img/vault-prog-house-v1.svg',
    categories: Array.isArray(raw.categories)
      ? raw.categories.map(c => cleanText(c, 40)).filter(Boolean)
      : ['Full Packs'],
    format: cleanText(raw.format, 60) || 'WAV',
    inventory: {
      wavFiles: Math.max(0, Number(inventory.wavFiles) || 0),
      mp3Previews: Math.max(0, Number(inventory.mp3Previews) || 0),
      approximateSizeMb: Math.max(0, Number(inventory.approximateSizeMb) || 0),
      syncedFiles: Math.max(0, Number(inventory.syncedFiles) || 0),
      breakdown: Array.isArray(inventory.breakdown)
        ? inventory.breakdown.map(line => cleanText(line, 120)).filter(Boolean).slice(0, 8)
        : [],
      categoryCounts:
        inventory.categoryCounts && typeof inventory.categoryCounts === 'object'
          ? { ...inventory.categoryCounts }
          : null
    },
    bpmRange: cleanText(raw.bpmRange, 32) || null,
    licenseStatus,
    licenseLabel: cleanText(raw.licenseLabel, 80) || licenseStatus,
    commercialRightsConfirmed,
    previewAllowed,
    downloadAllowed,
    assetStatus,
    restrictionReason: cleanText(raw.restrictionReason, 240) || null
  };
}

function sanitizeSample(raw, packById) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanText(raw.id, 100).toLowerCase();
  const packId = cleanText(raw.packId, 80).toLowerCase();
  const pack = packById.get(packId);
  if (!id || !pack) return null;

  // Never publish samples from restricted packs that disallow previews
  if (pack.licenseStatus === 'license_review_required' && !pack.previewAllowed) {
    return null;
  }

  const assetStatus = ALLOWED_ASSET_STATES.has(raw.assetStatus) ? raw.assetStatus : 'missing';
  const previewUrl = pack.previewAllowed ? safeLocalAssetPath(raw.previewUrl) : null;
  const permission = evaluateDownloadPermission(pack, {
    ...raw,
    assetStatus,
    downloadUrl: raw.downloadUrl
  });

  const bpm = Number(raw.bpm);
  const durationSec = Number(raw.durationSec);

  return {
    id,
    packId,
    packName: pack.name,
    title: cleanText(raw.title || raw.filename, 140) || id,
    filename: cleanText(raw.filename, 180) || '',
    relativePath: cleanText(raw.relativePath, 240) || '',
    category: cleanText(raw.category, 40) || 'Full Packs',
    bpm: Number.isFinite(bpm) && bpm >= 40 && bpm <= 240 ? Math.round(bpm) : null,
    musicalKey: cleanText(raw.musicalKey || raw.key, 16) || null,
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 100) / 100 : null,
    sampleRate: Number.isFinite(Number(raw.sampleRate)) && Number(raw.sampleRate) > 0 ? Math.round(Number(raw.sampleRate)) : null,
    bitsPerSample: Number.isFinite(Number(raw.bitsPerSample)) && Number(raw.bitsPerSample) > 0 ? Math.round(Number(raw.bitsPerSample)) : null,
    sizeBytes: Number.isFinite(Number(raw.sizeBytes)) && Number(raw.sizeBytes) > 0 ? Math.round(Number(raw.sizeBytes)) : null,
    sha256: /^[a-f0-9]{64}$/i.test(String(raw.sha256 || '')) ? String(raw.sha256).toLowerCase() : null,
    peaks: normalizePeaks(raw.peaks),
    assetStatus: previewUrl ? assetStatus : (assetStatus === 'ready' ? 'missing' : assetStatus),
    previewUrl,
    canDownload: permission.allowed,
    downloadUrl: permission.allowed ? permission.url : null,
    downloadBlockReason: permission.allowed ? null : permission.reason,
    licenseStatus: pack.licenseStatus
  };
}

function loadVault(manifestInput = null) {
  let raw = null;
  if (manifestInput && typeof manifestInput === 'object') {
    raw = manifestInput;
  } else if (typeof manifestInput === 'string' && fs.existsSync(manifestInput)) {
    raw = JSON.parse(fs.readFileSync(manifestInput, 'utf8'));
  } else if (process.env.VAULT_MANIFEST_JSON) {
    try {
      raw = JSON.parse(process.env.VAULT_MANIFEST_JSON);
    } catch {
      raw = null;
    }
  }
  if (!raw) {
    try {
      raw = JSON.parse(fs.readFileSync(DEFAULT_MANIFEST_PATH, 'utf8'));
    } catch {
      raw = { packs: [], samples: [], categories: ['All'] };
    }
  }

  const packs = (Array.isArray(raw.packs) ? raw.packs : []).map(sanitizePack).filter(Boolean);
  const packById = new Map(packs.map(pack => [pack.id, pack]));
  const samples = (Array.isArray(raw.samples) ? raw.samples : [])
    .map(sample => sanitizeSample(sample, packById))
    .filter(Boolean);

  const categories = Array.isArray(raw.categories) && raw.categories.length
    ? raw.categories.map(c => cleanText(c, 40)).filter(Boolean)
    : ['All', 'Full Packs', 'Drum Loops', 'Bass Loops', 'Synth Loops', 'FX'];

  const originalWavCount = packs
    .filter(p => p.origin === 'original_keemz')
    .reduce((sum, p) => sum + p.inventory.wavFiles, 0);
  const restrictedWavCount = packs
    .filter(p => p.licenseStatus === 'license_review_required')
    .reduce((sum, p) => sum + p.inventory.wavFiles, 0);
  const syncedSampleCount = samples.filter(s => s.assetStatus === 'ready').length;

  return {
    schemaVersion: Number(raw.schemaVersion) || 1,
    updatedAt: cleanText(raw.updatedAt, 40) || null,
    syncStatus: {
      macAccessibleInCloudSandbox: Boolean(raw.syncStatus?.macAccessibleInCloudSandbox),
      retrievedFiles: Math.max(syncedSampleCount, Number(raw.syncStatus?.retrievedFiles) || 0),
      originalCatalogedWavCount: originalWavCount,
      restrictedCatalogedWavCount: restrictedWavCount,
      syncedSampleCount,
      note: cleanText(raw.syncStatus?.note, 400)
    },
    categories,
    packs,
    samples
  };
}

function filterVault(vault, { category = 'All', query = '', packId = '' } = {}) {
  const normalizedCategory = cleanText(category, 40) || 'All';
  const normalizedPack = cleanText(packId, 80).toLowerCase();
  const q = cleanText(query, 80).toLowerCase();

  const matchesQuery = fields => {
    if (!q) return true;
    return fields
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  };

  const packs = vault.packs.filter(pack => {
    if (normalizedPack && pack.id !== normalizedPack) return false;
    if (normalizedCategory !== 'All' && !pack.categories.includes(normalizedCategory)) return false;
    return matchesQuery([
      pack.name,
      pack.artist,
      pack.description,
      pack.format,
      pack.licenseLabel,
      ...pack.categories,
      ...(pack.inventory.breakdown || [])
    ]);
  });

  const samples = vault.samples.filter(sample => {
    if (normalizedPack && sample.packId !== normalizedPack) return false;
    if (normalizedCategory !== 'All' && sample.category !== normalizedCategory) return false;
    return matchesQuery([
      sample.title,
      sample.filename,
      sample.packName,
      sample.category,
      sample.bpm ? `${sample.bpm} bpm` : '',
      sample.musicalKey || ''
    ]);
  });

  return {
    ...vault,
    filters: {
      category: normalizedCategory,
      query: cleanText(query, 80),
      packId: normalizedPack || null
    },
    packs,
    samples,
    counts: {
      totalPacks: vault.packs.length,
      visiblePacks: packs.length,
      totalSamples: vault.samples.length,
      visibleSamples: samples.length
    }
  };
}

module.exports = {
  DEFAULT_MANIFEST_PATH,
  evaluateDownloadPermission,
  loadVault,
  filterVault,
  safeLocalAssetPath,
  normalizePeaks
};
