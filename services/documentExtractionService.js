// Supported: PDF (pdf-parse), DOCX (mammoth), TXT (utf-8 string)
// Max 5 MB validated before this service is called
// Returns: { text: string, pageCount: number|null }
// Throws with .statusCode if unsupported, empty, corrupted, or encrypted PDF

const MAX_DOC_SIZE = 5 * 1024 * 1024;
const SUPPORTED_MIMES = new Set(['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain']);
const SUPPORTED_EXTS = new Set(['.pdf','.docx','.txt']);
const path = require('node:path');

async function extractText(buffer, mimetype, originalName) {
  if (!buffer || buffer.length === 0) throw Object.assign(new Error('File is empty.'), { statusCode: 400 });
  if (buffer.length > MAX_DOC_SIZE) throw Object.assign(new Error('File exceeds 5 MB limit.'), { statusCode: 413 });
  const ext = path.extname(originalName || '').toLowerCase();
  if (!SUPPORTED_MIMES.has(mimetype) || !SUPPORTED_EXTS.has(ext)) {
    throw Object.assign(new Error('Unsupported file type. Upload PDF, DOCX, or TXT.'), { statusCode: 415 });
  }
  if (mimetype === 'application/pdf') {
    return extractPdf(buffer);
  }
  if (mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return extractDocx(buffer);
  }
  return extractTxt(buffer);
}

async function extractPdf(buffer) {
  // Detect encrypted PDF: look for /Encrypt in first 8 KB
  const header = buffer.slice(0, 8192).toString('latin1');
  if (header.includes('/Encrypt')) throw Object.assign(new Error('Encrypted PDFs are not supported.'), { statusCode: 422 });
  let pdfParse;
  try { pdfParse = require('pdf-parse'); } catch { throw Object.assign(new Error('PDF parsing library not available.'), { statusCode: 500 }); }
  let result;
  try { result = await pdfParse(buffer); } catch (err) { throw Object.assign(new Error('PDF is corrupted or cannot be read.'), { statusCode: 422 }); }
  const text = (result.text || '').trim();
  if (!text) throw Object.assign(new Error('PDF contains no readable text.'), { statusCode: 422 });
  return { text, pageCount: result.numpages || null };
}

async function extractDocx(buffer) {
  let mammoth;
  try { mammoth = require('mammoth'); } catch { throw Object.assign(new Error('DOCX parsing library not available.'), { statusCode: 500 }); }
  let result;
  try { result = await mammoth.extractRawText({ buffer }); } catch (err) { throw Object.assign(new Error('DOCX is corrupted or cannot be read.'), { statusCode: 422 }); }
  const text = (result.value || '').trim();
  if (!text) throw Object.assign(new Error('DOCX contains no readable text.'), { statusCode: 422 });
  return { text, pageCount: null };
}

function extractTxt(buffer) {
  const text = buffer.toString('utf-8').trim();
  if (!text) throw Object.assign(new Error('TXT file contains no readable text.'), { statusCode: 422 });
  return { text, pageCount: null };
}

module.exports = { extractText, SUPPORTED_MIMES, SUPPORTED_EXTS, MAX_DOC_SIZE };
