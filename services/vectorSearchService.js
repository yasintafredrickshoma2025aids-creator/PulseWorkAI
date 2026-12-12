// Runs MongoDB Atlas $vectorSearch with strict userId+taskId+attachmentId filters
// Returns top 5 chunks by cosine similarity

const mongoose = require('mongoose');
const DocumentChunk = require('../models/DocumentChunk');
const { EXPECTED_DIMS } = require('./embeddingService');

const INDEX_NAME = 'document_chunks_vector_index';
const TOP_K = 5;

async function vectorSearch({ queryEmbedding, userId, taskId, attachmentId }) {
  if (!Array.isArray(queryEmbedding) || queryEmbedding.length !== EXPECTED_DIMS) {
    throw Object.assign(new Error(`Query vector must have ${EXPECTED_DIMS} dimensions.`), { statusCode: 400 });
  }
  const pipeline = [
    {
      $vectorSearch: {
        index: INDEX_NAME,
        path: 'embedding',
        queryVector: queryEmbedding,
        numCandidates: TOP_K * 10,
        limit: TOP_K,
        filter: {
          userId: new mongoose.Types.ObjectId(userId),
          taskId: new mongoose.Types.ObjectId(taskId),
          attachmentId: String(attachmentId),
        },
      },
    },
    {
      $project: {
        _id: 0,
        filename: 1,
        chunkIndex: 1,
        text: 1,
        pageNumber: 1,
        score: { $meta: 'vectorSearchScore' },
      },
    },
  ];
  try {
    return await DocumentChunk.aggregate(pipeline);
  } catch (err) {
    const msg = err.message || '';
    if (msg.includes('index not found') || msg.includes('AtlasSearchIndexNotFound') || msg.includes('$vectorSearch')) {
      throw Object.assign(
        new Error('Vector search index not found. Create the Atlas index named "document_chunks_vector_index" first.'),
        { statusCode: 503 }
      );
    }
    throw err;
  }
}

module.exports = { vectorSearch, INDEX_NAME, TOP_K };
