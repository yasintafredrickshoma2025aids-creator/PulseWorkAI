# PulseWorks AI — Task Attachment Uploads (5 MB)

This is an integration starter for the task attachment activity. It is designed for the existing PulseWorks Express + Mongoose backend.

## Included
- Multer memory-storage middleware with a 5 MB per-file limit and image-only MIME filter
- Cloudinary upload helper that returns HTTPS secure URLs
- Example controller and route
- Task schema field snippet
- Environment and installation notes

## Important integration note
Your backend already has a Task model, task controller, routes, authentication, and MongoDB connection. **Do not replace those files with this starter.** Merge the snippets into your existing files, preserving your current authentication and task ownership/authorization checks.

The example route uses `Task.findByIdAndUpdate` and is intentionally generic. Before using it, add your project's existing authentication middleware and verify that the signed-in user is allowed to edit the selected task.

## 1. Install dependencies
From the backend folder:
```powershell
npm install cloudinary multer
```

## 2. Environment variables
Add these to your existing `.env` (keep it private):
```env
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
```
Use your actual Cloudinary credentials. Do not commit `.env`.

## 3. Task schema
Merge the field from `task-schema-snippet.js` into your existing Task schema. Keep any existing fields and validations.

## 4. Add files
Copy the `middleware` and `services` folders into your backend. If your project uses different folder capitalization, follow its existing convention and update imports.

## 5. Route integration
Use `routes/task-attachment-route.example.js` as a reference. Merge the route into your existing task routes and attach your auth middleware before `upload.single('attachment')`.

## 6. Request in Postman
- Method: `POST`
- URL: `http://localhost:5000/api/tasks/<TASK_ID>/attachments`
- Body → form-data
- Key: `attachment`
- Change key type from Text to **File**
- Select an image no larger than 5 MB

The example response includes the HTTPS Cloudinary URL saved in MongoDB.

## 7. Test cases
1. Upload a JPG/PNG/WebP smaller than 5 MB → success.
2. Upload a file larger than 5 MB → Multer rejects it.
3. Upload a PDF or other non-image → rejected.
4. Confirm the task document has `attachments: [{ url: "https://..." }]`.
5. Confirm the image URL opens over HTTPS.

## Notes
- 5 MB is enforced as 5 × 1024 × 1024 bytes.
- The middleware uses an image MIME type filter; for production, consider validating file signatures as well.
- This starter does not delete Cloudinary files when a task is deleted.
