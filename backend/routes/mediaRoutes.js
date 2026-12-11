const express = require('express');
const fs = require('fs');
const { resolveSafeMediaPath } = require('../services/mediaStorage');
const MediaAsset = require('../models/MediaAsset');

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

    res.setHeader('Content-Type', resolved.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    try {
      await fs.promises.access(resolved.filePath, fs.constants.R_OK);
      return res.sendFile(resolved.filePath);
    } catch {
      const dbAsset = await MediaAsset.findOne({ filename: req.params.filename }).select('contentType data').lean();
      if (!dbAsset?.data) {
        return res.status(404).json({ message: 'Media file not found.' });
      }
      res.setHeader('Content-Type', dbAsset.contentType || resolved.contentType);
      const buf = Buffer.isBuffer(dbAsset.data) ? dbAsset.data : Buffer.from(dbAsset.data.buffer || dbAsset.data);
      return res.send(buf);
    }
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
