// Generates embeddings via OpenAI text-embedding-3-small (1536 dims)
// Never logs API keys; throws clear config error if OPENAI_API_KEY is missing

const EXPECTED_DIMS = 1536;
const MODEL = 'text-embedding-3-small';
const TIMEOUT_MS = 20000;

function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    const error = new Error('OPENAI_API_KEY is not configured. Set it in your .env file.');
    error.statusCode = 503;
    throw error;
  }
  const { OpenAI } = require('openai');
  return new OpenAI({ apiKey: apiKey.trim(), timeout: TIMEOUT_MS });
}

async function generateEmbedding(text) {
  if (!text || typeof text !== 'string' || !text.trim()) {
    throw Object.assign(new Error('Cannot embed empty text.'), { statusCode: 400 });
  }
  const client = getOpenAIClient();
  let response;
  try {
    response = await client.embeddings.create({ model: MODEL, input: text.trim() });
  } catch (err) {
    if (err.statusCode) throw err;
    const msg = err.message || 'Embedding request failed.';
    throw Object.assign(new Error(`Embedding provider error: ${msg}`), { statusCode: 502 });
  }
  const embedding = response?.data?.[0]?.embedding;
  if (!Array.isArray(embedding) || embedding.length !== EXPECTED_DIMS) {
    throw Object.assign(new Error(`Embedding dimensions invalid: expected ${EXPECTED_DIMS}, got ${embedding?.length ?? 0}.`), { statusCode: 502 });
  }
  return embedding;
}

async function generateBatchEmbeddings(texts) {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  return Promise.all(texts.map((t) => generateEmbedding(t)));
}

module.exports = { generateEmbedding, generateBatchEmbeddings, EXPECTED_DIMS, MODEL };
