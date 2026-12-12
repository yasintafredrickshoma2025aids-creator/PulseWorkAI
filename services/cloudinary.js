const { v2: cloudinary } = require('cloudinary');

function getCloudinaryClient() {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    const error = new Error('Cloudinary is not configured on the server.');
    error.statusCode = 503;
    throw error;
  }

  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: true,
  });
  return cloudinary;
}

function safePublicId(originalName) {
  const name = originalName
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 60) || 'task-attachment';
  return `${Date.now()}-${name}`;
}

function uploadTaskImage(buffer, originalName = 'task-attachment') {
  const client = getCloudinaryClient();
  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream({
      folder: 'pulseworks-task-attachments',
      resource_type: 'image',
      public_id: safePublicId(originalName),
      use_filename: false,
      unique_filename: true,
    }, (error, result) => {
      if (error) {
        console.error('Cloudinary task attachment upload failed:', error.message);
        const uploadError = new Error('Image upload failed. Please try again.');
        uploadError.statusCode = 502;
        return reject(uploadError);
      }
      if (!result
        || typeof result.secure_url !== 'string'
        || !result.secure_url.startsWith('https://')
        || typeof result.public_id !== 'string'
        || !result.public_id) {
        const uploadError = new Error('Cloudinary did not return a valid HTTPS image URL.');
        uploadError.statusCode = 502;
        return reject(uploadError);
      }
      resolve({
        url: result.secure_url,
        publicId: result.public_id,
      });
    });

    stream.end(buffer);
  });
}

async function deleteTaskImage(publicId) {
  const client = getCloudinaryClient();
  const result = await client.uploader.destroy(publicId, { resource_type: 'image' });
  if (!result || !['ok', 'not found'].includes(result.result)) {
    throw new Error('Cloudinary did not confirm attachment cleanup.');
  }
}

function uploadTaskDocument(buffer, originalName = 'document') {
  const client = getCloudinaryClient();
  return new Promise((resolve, reject) => {
    const stream = client.uploader.upload_stream({
      folder: 'pulseworks-task-documents',
      resource_type: 'raw',
      public_id: safePublicId(originalName),
      use_filename: false,
      unique_filename: true,
    }, (error, result) => {
      if (error) {
        console.error('Cloudinary task document upload failed:', error.message);
        const uploadError = new Error('Document upload failed. Please try again.');
        uploadError.statusCode = 502;
        return reject(uploadError);
      }
      if (!result || typeof result.secure_url !== 'string' || !result.secure_url.startsWith('https://') || typeof result.public_id !== 'string' || !result.public_id) {
        const uploadError = new Error('Cloudinary did not return a valid HTTPS document URL.');
        uploadError.statusCode = 502;
        return reject(uploadError);
      }
      resolve({ url: result.secure_url, publicId: result.public_id });
    });
    stream.end(buffer);
  });
}

async function deleteTaskDocument(publicId) {
  const client = getCloudinaryClient();
  const result = await client.uploader.destroy(publicId, { resource_type: 'raw' });
  if (!result || !['ok', 'not found'].includes(result.result)) {
    throw new Error('Cloudinary did not confirm document cleanup.');
  }
}

module.exports = { uploadTaskImage, deleteTaskImage, uploadTaskDocument, deleteTaskDocument };
