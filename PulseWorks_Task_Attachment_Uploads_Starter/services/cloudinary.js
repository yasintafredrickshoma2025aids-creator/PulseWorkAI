const { v2: cloudinary } = require('cloudinary');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

function uploadTaskImage(buffer, originalName = 'task-attachment') {
  return new Promise((resolve, reject) => {
    const safeName = originalName
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 60) || 'task-attachment';

    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'pulseworks-task-attachments',
        resource_type: 'image',
        public_id: `${Date.now()}-${safeName}`,
        use_filename: false,
        unique_filename: true,
      },
      (error, result) => {
        if (error) return reject(error);
        if (!result || !result.secure_url || !result.secure_url.startsWith('https://')) {
          return reject(new Error('Cloudinary did not return a valid HTTPS URL.'));
        }
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          format: result.format,
          bytes: result.bytes,
        });
      }
    );

    stream.end(buffer);
  });
}

module.exports = { uploadTaskImage };
