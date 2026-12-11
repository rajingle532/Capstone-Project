const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const MediaAsset = require('../models/MediaAsset');

const ALLOWED_MIME_TYPES = {
  'image/jpeg': { ext: '.jpg', contentType: 'image/jpeg' },
  'image/jpg': { ext: '.jpg', contentType: 'image/jpeg' },
  'image/png': { ext: '.png', contentType: 'image/png' },
  'image/webp': { ext: '.webp', contentType: 'image/webp' },
  'image/gif': { ext: '.gif', contentType: 'image/gif' },
};

const EXT_CONTENT_TYPE = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const SAFE_FILENAME_RE = /^[a-f0-9-]{8,64}\.(jpg|png|webp|gif)$/i;
const DATA_URI_RE = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function getUploadDir() {
  return path.resolve(process.env.MEDIA_UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
}

/**
 * Saves an uploaded Base64 image data URI to disk and returns a compact `/api/media/<id>.<ext>` URL.
 * Existing HTTP/HTTPS or `/api/media/...` URLs pass through unchanged.
 */
async function persistMediaUrl(input, uploadDir = getUploadDir()) {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed) return '';

  if (!trimmed.startsWith('data:')) {
    return trimmed;
  }

  const match = trimmed.match(DATA_URI_RE);
  if (!match) {
    return trimmed;
  }

  const mime = match[1].toLowerCase();
  const spec = ALLOWED_MIME_TYPES[mime];
  if (!spec) {
    throw new Error(`Unsupported image MIME type: ${mime}`);
  }

  const rawBase64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(rawBase64, 'base64');
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Uploaded image exceeds maximum allowed 10MB decoded size or is empty.');
  }

  await fsp.mkdir(uploadDir, { recursive: true });
  const filename = `${crypto.randomUUID()}${spec.ext}`;
  await fsp.writeFile(path.join(uploadDir, filename), buffer);

  // Mirror uploaded images in MongoDB when connected so stateless free-tier deploys never lose media across restarts
  if (mongoose.connection.readyState === 1) {
    await MediaAsset.create({
      filename,
      contentType: spec.contentType,
      data: buffer,
    }).catch(() => {});
  }

  return `/api/media/${filename}`;
}

/**
 * Resolves a validated uploaded filename inside the upload directory, blocking path traversal.
 */
function resolveSafeMediaPath(filename, uploadDir = getUploadDir()) {
  if (typeof filename !== 'string' || !SAFE_FILENAME_RE.test(filename)) {
    return null;
  }
  const baseDir = path.resolve(uploadDir);
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
    return null;
  }
  const ext = path.extname(filename).toLowerCase();
  return {
    filePath: resolved,
    contentType: EXT_CONTENT_TYPE[ext] || 'application/octet-stream',
  };
}

module.exports = {
  getUploadDir,
  persistMediaUrl,
  resolveSafeMediaPath,
};
