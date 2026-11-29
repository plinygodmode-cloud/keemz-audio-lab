'use strict';

/*
  Sample Vault domain layer.
  --------------------------
  Loads and validates the Sample Vault manifest (`data/sample-vault.json` or
  optional `VAULT_MANIFEST_JSON` environment override), enforces licensing &
  signed-R2 download permissions, performs category/text filtering, and
  produces a browser-safe payload that never leaks local paths, private R2
  object keys, or direct static file download links.

  Download security policy:
    - Direct static WAV/ZIP download links are ALWAYS rejected.
    - Downloads are ONLY authorized via server-signed, payment-verified
      `/api/download?token=<payload>.<sig>` links (which verify the paid order
      in Redis and redirect to a short-lived signed Cloudflare R2 URL).
    - Quarantined / `license_review_required` packs (such as Luna) are blocked
      at every layer: public previews, public downloads, and `/api/download`.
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

const SAFE_LOCAL_PATH = /^\/[A-Za-z0-9._~%\-/]+$/;
const SAFE_SIGNED_DOWNLOAD_ROUTE = /^\/api\/download\?token=[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}$/;

function cleanText(value, max = 240) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function safeLocalAssetPath(value) {
  const raw = cleanText(value, 320);
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return null;
  if (raw.includes('..') || raw.includes('?') || raw.includes('#') || !SAFE_LOCAL_PATH.test(raw)) {
    return null;
  }
  return raw;
}

/**
 * Validate a public audio preview URL (never used for paid full downloads).
 * Accepts safe same-origin paths (`/...`) or clean `https://` preview URLs
 * without embedded credentials, query tokens, or path traversal.
 */
function safePreviewUrl(value) {
  const raw = cleanText(value, 512);
  if (!raw) return null;
  if (raw.startsWith('/')) {
    return safeLocalAssetPath(raw);
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    if (parsed.pathname.includes('..')) return null;
    // Never allow raw private Cloudflare R2 S3 API endpoints as public preview links
    if (/\.r2\.cloudflarestorage\.com$/i.test(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Strict signed download URL validator.
 * ONLY permits server-issued `/api/download?token=<payload>.<sig>` routes
 * verified against a paid Paymob order and backed by short-lived signed R2.
 * Rejects all direct file URLs (`/vault/*.wav`, `https://...`, `*.zip`, etc.).
 */
function safeSignedDownloadUrl(value) {
  const raw = cleanText(value, 1024);
  if (!raw || !SAFE_SIGNED_DOWNLOAD_ROUTE.test(raw)) return null;
  return raw;
}

/**
 * Determine whether a sample or pack is authorized for download.
 * Strictly blocks:
 *   - Packs under license review or without confirmed commercial rights
 *   - Preview-only, pending-sync, or missing packs/samples
 *   - Any direct file download URL (requires verified `/api/download?token=...`)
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
      reason: 'Preview playback only — purchase the licensed pack to unlock an expiring signed R2 download via /api/download.'
    };
  }
  if (pack.licenseStatus !== 'cleared_for_download' || pack.downloadAllowed !== true) {
    return {
      allowed: false,
      reason: 'Downloads unlock only after verified Paymob payment via expiring signed Cloudflare R2 links (/api/download).'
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
        reason: 'This individual sample is preview-only; full downloads require a verified paid pack order.'
      };
    }
    if (sample.assetStatus !== 'ready') {
      return {
        allowed: false,
        reason: 'Audio file is missing or not yet synced.'
      };
    }
    const signedUrl = safeSignedDownloadUrl(sample.downloadUrl);
    if (!signedUrl) {
      return {
        allowed: false,
        reason: 'Direct file downloads are disabled; downloads require a verified payment token via /api/download.'
      };
    }
    return { allowed: true, reason: 'Verified paid signed-R2 download', url: signedUrl };
  }

  const packSignedUrl = safeSignedDownloadUrl(pack.signedDownloadUrl);
  if (!packSignedUrl) {
    return {
      allowed: false,
      reason: 'Direct pack downloads are disabled; purchase through Paymob checkout to receive an expiring signed R2 link.'
    };
  }
  return { allowed: true, reason: 'Verified paid signed-R2 pack download', url: packSignedUrl };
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
  // Unauthenticated public vault responses never mark a pack for unverified direct download
  const downloadAllowed = false;
  const rawProductId = cleanText(raw.storeProductId, 80).toLowerCase();
  const storeProductId =
    commercialRightsConfirmed && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(rawProductId)
      ? rawProductId
      : null;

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
    downloadDelivery: commercialRightsConfirmed ? 'signed_r2_after_payment' : 'blocked_license_review',
    storeProductId,
    storeAvailable: false,
    storePriceMinor: null,
    storeCurrency: null,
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
  const previewUrl = pack.previewAllowed ? safePreviewUrl(raw.previewUrl) : null;

  // Public vault entries NEVER expose direct file download links.
  // Full WAV packs are delivered strictly via verified Paymob checkout + /api/download (signed R2).
  const downloadBlockReason =
    pack.licenseStatus === 'license_review_required'
      ? (pack.restrictionReason || 'Downloads blocked pending third-party license clearance.')
      : 'Purchase the licensed pack to unlock an expiring signed Cloudflare R2 download via /api/download.';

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
    canDownload: false,
    downloadUrl: null,
    downloadDelivery: pack.downloadDelivery,
    downloadBlockReason,
    licenseStatus: pack.licenseStatus
  };
}

/**
 * Enrich sanitized Vault packs with live Paymob store availability from
 * `lib/catalog.js` without ever exposing private R2 object keys.
 */
function attachStoreAvailability(vault, catalog) {
  if (!vault || !Array.isArray(vault.packs)) return vault;
  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  const byId = new Map(products.map(p => [String(p.id || '').toLowerCase(), p]));

  const packs = vault.packs.map(pack => {
    if (!pack.commercialRightsConfirmed || pack.licenseStatus === 'license_review_required' || !pack.storeProductId) {
      return {
        ...pack,
        storeAvailable: false,
        storePriceMinor: null,
        storeCurrency: null
      };
    }
    const product = byId.get(pack.storeProductId);
    if (!product) {
      return {
        ...pack,
        storeAvailable: false,
        storePriceMinor: null,
        storeCurrency: null
      };
    }
    return {
      ...pack,
      storeAvailable: true,
      storePriceMinor: Number(product.priceMinor) || null,
      storeCurrency: cleanText(product.currency, 8) || null
    };
  });

  return { ...vault, packs };
}

/**
 * Defense-in-depth quarantine check used by `api/download.js` before signing
 * any Cloudflare R2 URL. Returns true if the given product/pack ID belongs to
 * a quarantined or license-unconfirmed pack in the Sample Vault manifest.
 */
function isPackRestricted(productId, manifestInput = null) {
  const id = cleanText(productId, 80).toLowerCase();
  if (!id) return false;
  const vault = loadVault(manifestInput);
  return vault.packs.some(
    pack =>
      (pack.id === id || pack.storeProductId === id) &&
      (pack.licenseStatus === 'license_review_required' || pack.commercialRightsConfirmed !== true)
  );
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
      syncedFromStudioMac: Boolean(raw.syncStatus?.syncedFromStudioMac),
      lastSyncedAt: cleanText(raw.syncStatus?.lastSyncedAt, 40) || null,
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
  attachStoreAvailability,
  isPackRestricted,
  loadVault,
  filterVault,
  safeLocalAssetPath,
  safePreviewUrl,
  safeSignedDownloadUrl,
  normalizePeaks
};
