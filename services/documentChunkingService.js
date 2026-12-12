// Splits extracted text into overlapping chunks with metadata
// Default chunk size: 1000 chars, overlap: 200 chars
// Returns array of chunk objects ready for embedding

const DEFAULT_CHUNK_SIZE = 1000;
const DEFAULT_OVERLAP = 200;

function normalizeWhitespace(text) {
  return text.replace(/[\t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function chunkText(text, { chunkSize = DEFAULT_CHUNK_SIZE, overlap = DEFAULT_OVERLAP } = {}) {
  if (!text || typeof text !== 'string') throw new Error('No text provided for chunking.');
  const normalized = normalizeWhitespace(text);
  if (!normalized) throw new Error('Document contains no usable text after normalization.');
  const chunks = [];
  let start = 0;
  while (start < normalized.length) {
    const end = Math.min(start + chunkSize, normalized.length);
    chunks.push(normalized.slice(start, end));
    if (end === normalized.length) break;
    start += chunkSize - overlap;
  }
  return chunks;
}

function buildChunkObjects({ userId, taskId, attachmentId, filename, text, pageCount, chunkSize, overlap }) {
  const rawChunks = chunkText(text, { chunkSize, overlap });
  return rawChunks.map((chunkText, index) => ({
    userId,
    taskId,
    attachmentId,
    filename: filename || 'unknown',
    chunkIndex: index,
    text: chunkText,
    pageNumber: pageCount != null ? Math.floor((index / rawChunks.length) * pageCount) + 1 : null,
    embedding: [],
    createdAt: new Date(),
  }));
}

module.exports = { chunkText, buildChunkObjects, DEFAULT_CHUNK_SIZE, DEFAULT_OVERLAP };
