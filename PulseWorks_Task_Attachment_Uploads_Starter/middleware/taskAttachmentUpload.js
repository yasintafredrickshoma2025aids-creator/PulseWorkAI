const multer = require('multer');

const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5 MiB

const imageMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const uploadTaskAttachment = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE,
    files: 1,
  },
  fileFilter: (req, file, callback) => {
    if (!imageMimeTypes.has(file.mimetype)) {
      return callback(new Error('Only JPG, PNG, WEBP, or GIF images are allowed.'));
    }
    callback(null, true);
  },
});

module.exports = {
  uploadTaskAttachment,
  MAX_IMAGE_SIZE,
};
