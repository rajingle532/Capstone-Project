const express = require('express');
const fs = require('fs');
const { resolveSafeMediaPath } = require('../services/mediaStorage');

const router = express.Router();

/**
 * Serves persisted clinical upload photos and saliency overlays cleanly from disk.
 */
router.get('/:filename', async (req, res) => {
  try {
    const resolved = resolveSafeMediaPath(req.params.filename);
    if (!resolved) {
      return res.status(400).json({ message: 'Invalid media identifier.' });
    }

    try {
      await fs.promises.access(resolved.filePath, fs.constants.R_OK);
    } catch {
      return res.status(404).json({ message: 'Media file not found.' });
    }

    res.setHeader('Content-Type', resolved.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(resolved.filePath);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
