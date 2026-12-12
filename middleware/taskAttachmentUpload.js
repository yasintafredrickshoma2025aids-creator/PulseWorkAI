const multer = require('multer');

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const imageMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!imageMimeTypes.has(file.mimetype)) {
      const error = new Error('Only JPG, PNG, WEBP, or GIF images are allowed.');
      error.statusCode = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

function hasValidImageSignature(file) {
  const { buffer, mimetype } = file;
  if (mimetype === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === 'image/png') {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mimetype === 'image/webp') {
    return buffer.length >= 12
      && buffer.toString('ascii', 0, 4) === 'RIFF'
      && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  if (mimetype === 'image/gif') {
    const signature = buffer.toString('ascii', 0, 6);
    return signature === 'GIF87a' || signature === 'GIF89a';
  }
  return false;
}

function createUploadError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function uploadTaskAttachment(req, res, next) {
  upload.single('attachment')(req, res, (error) => {
    if (error) {
      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
          return next(createUploadError('Image must be 5 MB or smaller.', 413));
        }
        if (error.code === 'LIMIT_UNEXPECTED_FILE') {
          return next(createUploadError('Upload one image using the "attachment" field.', 400));
        }
        return next(createUploadError('Invalid image upload request.', 400));
      }
      return next(error);
    }

    if (!req.file) {
      return next(createUploadError('Choose an image file using the "attachment" field.', 400));
    }
    if (!hasValidImageSignature(req.file)) {
      return next(createUploadError('The uploaded file content is not a supported image.', 400));
    }
    next();
  });
}

const path = require('node:path');

const MAX_DOC_SIZE = 5 * 1024 * 1024;
const documentMimeTypes = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
]);
const documentExtensions = new Set(['.pdf', '.docx', '.txt']);

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOC_SIZE, files: 1 },
  fileFilter: (_req, file, callback) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!documentMimeTypes.has(file.mimetype) || !documentExtensions.has(ext)) {
      const error = new Error('Only PDF, DOCX, or TXT documents are allowed.');
      error.statusCode = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

function uploadTaskDocument(req, res, next) {
  docUpload.single('attachment')(req, res, (error) => {
    if (error) {
      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') return next(createUploadError('Document must be 5 MB or smaller.', 413));
        if (error.code === 'LIMIT_UNEXPECTED_FILE') return next(createUploadError('Upload one document using the "attachment" field.', 400));
        return next(createUploadError('Invalid document upload request.', 400));
      }
      return next(error);
    }
    if (!req.file) return next(createUploadError('Choose a document file (PDF, DOCX, or TXT) using the "attachment" field.', 400));
    next();
  });
}

module.exports = { uploadTaskAttachment, MAX_IMAGE_SIZE, hasValidImageSignature, uploadTaskDocument, MAX_DOC_SIZE, documentMimeTypes, documentExtensions };
