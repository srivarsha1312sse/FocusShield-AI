const { BlockedWebsite, DistractionPreference } = require('../models/BlockedWebsite');
const logger = require('../utils/logger');

const DEFAULT_PRESET_SEEDS = [
  { domain: 'instagram.com', label: 'Instagram', isCustom: false },
  { domain: 'youtube.com', label: 'YouTube', isCustom: false },
  { domain: 'facebook.com', label: 'Facebook', isCustom: false }
];

const DOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

function normalizeDomain(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return null;

  let cleaned = rawInput.trim().toLowerCase();
  if (!cleaned) return null;

  // Strip protocol, credentials, www prefix, path, query, hash, and port
  cleaned = cleaned.replace(/^https?:\/\//i, '');
  if (cleaned.includes('@')) {
    cleaned = cleaned.split('@').pop();
  }
  cleaned = cleaned.split('#')[0].split('?')[0].split('/')[0].split(':')[0];
  cleaned = cleaned.replace(/^www\./i, '').replace(/\.+$/, '');

  if (!DOMAIN_REGEX.test(cleaned)) {
    return null;
  }

  return cleaned;
}

async function ensureUserDefaults(userId) {
  const existingPref = await DistractionPreference.findOne({ where: { userId } });
  if (existingPref) return;

  await DistractionPreference.create({ userId, initialized: true });
  for (const seed of DEFAULT_PRESET_SEEDS) {
    await BlockedWebsite.findOrCreate({
      where: { userId, domain: seed.domain },
      defaults: {
        userId,
        domain: seed.domain,
        label: seed.label,
        isCustom: seed.isCustom
      }
    });
  }
}

async function fetchUserBlocklist(userId) {
  const rows = await BlockedWebsite.findAll({
    where: { userId },
    order: [['createdAt', 'ASC'], ['id', 'ASC']]
  });
  return {
    blocklist: rows.map(r => ({
      id: r.id,
      domain: r.domain,
      label: r.label,
      isCustom: r.isCustom,
      createdAt: r.createdAt
    })),
    domains: rows.map(r => r.domain)
  };
}

function emitBlocklistSync(req, userId, payload) {
  if (req.io) {
    req.io.to(userId).emit('distractions_sync', {
      userId,
      ...payload
    });
  }
}

// GET /api/distractions
exports.getDistractions = async (req, res) => {
  try {
    const userId = req.user.id;
    await ensureUserDefaults(userId);
    const data = await fetchUserBlocklist(userId);

    res.status(200).json({
      success: true,
      ...data
    });
  } catch (error) {
    logger.error(`Get Distractions Error: ${error.message}`);
    res.status(500).json({
      success: false,
      error: 'Internal server error retrieving distractions'
    });
  }
};

// POST /api/distractions
exports.addDistraction = async (req, res) => {
  try {
    const userId = req.user.id;
    await ensureUserDefaults(userId);

    const domain = normalizeDomain(req.body.domain);
    if (!domain) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid website domain or URL (e.g., tiktok.com)'
      });
    }

    const label = req.body.label ? String(req.body.label).trim().slice(0, 60) : null;
    const isCustom = Boolean(req.body.isCustom);

    const [item, created] = await BlockedWebsite.findOrCreate({
      where: { userId, domain },
      defaults: { userId, domain, label, isCustom }
    });

    if (!created && label && item.label !== label) {
      item.label = label;
      item.isCustom = isCustom;
      await item.save();
    }

    const data = await fetchUserBlocklist(userId);
    emitBlocklistSync(req, userId, data);

    logger.info(`Distraction added for user ${userId}: ${domain} (created=${created})`);
    res.status(created ? 201 : 200).json({
      success: true,
      alreadyExists: !created,
      item: {
        id: item.id,
        domain: item.domain,
        label: item.label,
        isCustom: item.isCustom
      },
      ...data
    });
  } catch (error) {
    logger.error(`Add Distraction Error: ${error.message}`);
    res.status(500).json({
      success: false,
      error: 'Internal server error adding distraction'
    });
  }
};

// DELETE /api/distractions/:domain
exports.removeDistraction = async (req, res) => {
  try {
    const userId = req.user.id;
    await ensureUserDefaults(userId);

    const domain = normalizeDomain(decodeURIComponent(req.params.domain || ''));
    if (!domain) {
      return res.status(400).json({
        success: false,
        error: 'Invalid domain parameter'
      });
    }

    const deletedCount = await BlockedWebsite.destroy({
      where: { userId, domain }
    });

    const data = await fetchUserBlocklist(userId);
    emitBlocklistSync(req, userId, data);

    logger.info(`Distraction removed for user ${userId}: ${domain} (deleted=${deletedCount})`);
    res.status(200).json({
      success: true,
      removed: deletedCount > 0,
      ...data
    });
  } catch (error) {
    logger.error(`Remove Distraction Error: ${error.message}`);
    res.status(500).json({
      success: false,
      error: 'Internal server error removing distraction'
    });
  }
};

// PUT /api/distractions
exports.syncDistractions = async (req, res) => {
  try {
    const userId = req.user.id;
    await ensureUserDefaults(userId);

    const rawItems = Array.isArray(req.body.items)
      ? req.body.items
      : (Array.isArray(req.body.domains)
        ? req.body.domains.map(d => ({ domain: d, isCustom: true }))
        : null);

    if (!rawItems) {
      return res.status(400).json({
        success: false,
        error: 'Invalid distractions sync payload'
      });
    }

    const dedupedMap = new Map();
    for (const raw of rawItems) {
      const domain = normalizeDomain(typeof raw === 'string' ? raw : raw?.domain);
      if (!domain) continue;
      if (!dedupedMap.has(domain)) {
        dedupedMap.set(domain, {
          userId,
          domain,
          label: raw?.label ? String(raw.label).trim().slice(0, 60) : null,
          isCustom: Boolean(raw?.isCustom)
        });
      }
    }

    await BlockedWebsite.destroy({ where: { userId } });
    if (dedupedMap.size > 0) {
      await BlockedWebsite.bulkCreate([...dedupedMap.values()]);
    }

    const data = await fetchUserBlocklist(userId);
    emitBlocklistSync(req, userId, data);

    res.status(200).json({
      success: true,
      ...data
    });
  } catch (error) {
    logger.error(`Sync Distractions Error: ${error.message}`);
    res.status(500).json({
      success: false,
      error: 'Internal server error syncing distractions'
    });
  }
};
