'use strict';

const { json, fail, methodNotAllowed, setCommonHeaders } = require('../lib/http');
const { loadCatalog } = require('../lib/catalog');
const { loadVault, attachStoreAvailability, filterVault } = require('../lib/vault');

/*
  GET /api/vault
  Public Sample Vault catalogue and preview index.
  Supports optional query filters: ?category=Drum+Loops&q=122&pack=<pack-id>.
  Cross-references live paid Paymob store availability from `lib/catalog.js`
  so cleared packs route exclusively through Paymob checkout -> `/api/download`
  (short-lived signed Cloudflare R2). Never exposes local Mac paths, private
  R2 object keys, or direct file download URLs.
*/
module.exports = async function handler(req, res) {
  setCommonHeaders(res);
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);

  try {
    let query = req.query || {};
    if (!query || Object.keys(query).length === 0) {
      try {
        const parsed = new URL(req.url || '/api/vault', `https://${req.headers?.host || 'localhost'}`);
        query = Object.fromEntries(parsed.searchParams.entries());
      } catch {
        query = {};
      }
    }

    const catalog = loadCatalog();
    const vault = attachStoreAvailability(loadVault(), catalog);
    const filtered = filterVault(vault, {
      category: query.category || 'All',
      query: query.q || '',
      packId: query.pack || ''
    });

    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    return json(res, 200, filtered);
  } catch (error) {
    return fail(res, 500, 'The sample vault could not be loaded right now.', error);
  }
};
