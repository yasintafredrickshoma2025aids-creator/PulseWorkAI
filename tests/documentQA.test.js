'use strict';

/**
 * Tests for the RAG document Q&A feature.
 *
 * Key design decisions:
 *
 * 1. jest.mock('openai') is hoisted to the top of the file. This registers the
 *    mock in the module registry for the lifetime of this test file.
 *    After jest.resetAllMocks() (called in beforeEach), mock implementations are
 *    cleared but the mock registration itself survives.
 *
 * 2. Tests 1, 2, 6, 7 use jest.isolateModules() scoped within the test so that
 *    jest.resetModules() / jest.mock() calls within them do NOT pollute the
 *    shared module registry used by all other tests. This prevents the OpenAI
 *    mock from being lost and prevents DocumentChunk from becoming a stale
 *    instance in later tests.
 *
 * 3. Tests 11 & 12 (vector search) use jest.isolateModules() to load a fresh
 *    vectorSearchService whose DocumentChunk reference is the same instance
 *    we spy on inside the isolated scope.
 *
 * 4. setupQAContext() uses Task.findByIdAndUpdate with $push to add the fake
 *    attachment. This avoids the Mongoose v9 "Cannot validate subdocument that
 *    does not have a parent" error that occurs when pushing a plain object onto
 *    an in-memory document and then calling task.save().
 *
 * 5. Test 22 uses jest.spyOn on the cloudinaryService module object. This works
 *    because taskController.js was changed to call cloudinaryService.uploadTaskImage()
 *    through the module object rather than a destructured local binding.
 */

// ─── Mock openai at the top level (hoisted by Jest) ──────────────────────────
jest.mock('openai');

const mongoose = require('mongoose');
const { OpenAI } = require('openai');

const {
  app,
  request,
  TEST_ORIGIN,
  initTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
  registerTestUser,
} = require('./helpers/testSetup');

const Task = require('../models/Task');
const DocumentChunk = require('../models/DocumentChunk');

// Import services that do NOT use jest.resetModules (embedding, chunking, TXT extraction)
const { extractText } = require('../services/documentExtractionService');
const { chunkText } = require('../services/documentChunkingService');
const { generateEmbedding } = require('../services/embeddingService');

// Import cloudinary service so we can spy on it via the module object (test 22)
const cloudinaryService = require('../services/cloudinary');

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeBuffer(size) { return Buffer.alloc(size); }

function fakeEmbedding(dims = 1536) {
  return Array.from({ length: dims }, (_, i) => i / dims);
}

async function createTask(cookies) {
  const res = await request(app)
    .post('/api/tasks')
    .set('Origin', TEST_ORIGIN)
    .set('Cookie', cookies)
    .send({ title: 'RAG test task', priority: 'medium' });
  expect(res.status).toBe(201);
  return res.body.task._id;
}

// ─── Shared setup ────────────────────────────────────────────────────────────

describe('RAG Document Q&A Feature', () => {
  beforeAll(async () => {
    await initTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    jest.resetAllMocks();
    if (!process.env.OPENAI_API_KEY) {
      process.env.OPENAI_API_KEY = 'sk-test-openai-key';
    }
  });

  afterAll(async () => {
    await closeTestDatabase();
  });

  // ══════════════════════════════════════════════════════════════════════════
  // A.  DOCUMENT EXTRACTION
  // Tests 1, 2, 6, 7 must mock pdf-parse / mammoth and therefore call
  // jest.resetModules() to get a fresh copy of documentExtractionService.
  // We use jest.isolateModules() so the reset is LOCAL to each test and does
  // not corrupt the shared module registry for the rest of the suite.
  // ══════════════════════════════════════════════════════════════════════════

  describe('A. Document extraction service', () => {
    it('1. PDF extraction — returns {text, pageCount} from pdf-parse', async () => {
      await jest.isolateModules(async () => {
        jest.mock('pdf-parse', () =>
          jest.fn().mockResolvedValue({ text: 'Hello PDF world', numpages: 3 })
        );
        const buf = Buffer.from('%PDF-1.4 some pdf content here');
        const { extractText: fresh } = require('../services/documentExtractionService');
        const result = await fresh(buf, 'application/pdf', 'test.pdf');
        expect(result.text).toBe('Hello PDF world');
        expect(result.pageCount).toBe(3);
      });
    });

    it('2. DOCX extraction — returns {text, pageCount: null} from mammoth', async () => {
      await jest.isolateModules(async () => {
        jest.mock('mammoth', () => ({
          extractRawText: jest.fn().mockResolvedValue({ value: 'Hello DOCX world' }),
        }));
        const buf = Buffer.from('PK\x03\x04fake docx content');
        const { extractText: fresh } = require('../services/documentExtractionService');
        const result = await fresh(
          buf,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'test.docx'
        );
        expect(result.text).toBe('Hello DOCX world');
        expect(result.pageCount).toBeNull();
      });
    });

    it('3. TXT extraction — returns correct text from a Buffer', async () => {
      const content = 'Plain text document content.';
      const buf = Buffer.from(content, 'utf-8');
      const result = await extractText(buf, 'text/plain', 'test.txt');
      expect(result.text).toBe(content);
      expect(result.pageCount).toBeNull();
    });

    it('4. Unsupported file type rejection — expect error with statusCode 415', async () => {
      const buf = Buffer.from('\xff\xd8\xff fake jpeg bytes');
      await expect(
        extractText(buf, 'image/jpeg', 'photo.jpg')
      ).rejects.toMatchObject({ statusCode: 415 });
    });

    it('5. File size > 5 MB rejection — expect error with statusCode 413', async () => {
      const big = makeBuffer(6 * 1024 * 1024);
      await expect(
        extractText(big, 'text/plain', 'big.txt')
      ).rejects.toMatchObject({ statusCode: 413 });
    });

    it('6. Empty document rejection — mock pdf-parse returns empty text, expect 422', async () => {
      await jest.isolateModules(async () => {
        jest.mock('pdf-parse', () =>
          jest.fn().mockResolvedValue({ text: '', numpages: 1 })
        );
        const buf = Buffer.from('%PDF-1.4 empty pdf');
        const { extractText: fresh } = require('../services/documentExtractionService');
        await expect(
          fresh(buf, 'application/pdf', 'empty.pdf')
        ).rejects.toMatchObject({ statusCode: 422 });
      });
    });

    it('7. Corrupted document rejection — mock pdf-parse throws, expect 422', async () => {
      await jest.isolateModules(async () => {
        jest.mock('pdf-parse', () =>
          jest.fn().mockRejectedValue(new Error('Unexpected end of file'))
        );
        const buf = Buffer.from('%PDF-1.4 corrupted');
        const { extractText: fresh } = require('../services/documentExtractionService');
        await expect(
          fresh(buf, 'application/pdf', 'corrupted.pdf')
        ).rejects.toMatchObject({ statusCode: 422 });
      });
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // B.  TEXT CHUNKING
  // ══════════════════════════════════════════════════════════════════════════

  describe('B. Text chunking service', () => {
    it('8. Chunking with correct overlap — verifies chunk count and that adjacent chunks share text', () => {
      const text = 'a'.repeat(2000);
      const chunkSize = 1000;
      const overlap = 200;
      const chunks = chunkText(text, { chunkSize, overlap });

      // start=0 -> [0,1000), start=800 -> [800,1800), start=1600 -> [1600,2000)
      expect(chunks.length).toBe(3);
      expect(chunks[0].length).toBe(1000);
      expect(chunks[1].length).toBe(1000);
      const tailOf0 = chunks[0].slice(chunkSize - overlap);
      const headOf1 = chunks[1].slice(0, overlap);
      expect(tailOf0).toBe(headOf1);
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // C.  EMBEDDING SERVICE
  // OpenAI is mocked at file level. resetAllMocks() clears implementations but
  // NOT the mock registration, so OpenAI.mockImplementation() works fine here
  // as long as we call it after resetAllMocks() — which we do (inside the test,
  // after beforeEach has already run).
  // ══════════════════════════════════════════════════════════════════════════

  describe('C. Embedding service', () => {
    it('9. Embedding generation — mock returns 1536-dim array, verify generateEmbedding returns it', async () => {
      const fakeVec = fakeEmbedding(1536);
      const mockCreate = jest.fn().mockResolvedValue({
        data: [{ embedding: fakeVec }],
      });
      OpenAI.mockImplementation(() => ({
        embeddings: { create: mockCreate },
      }));

      const result = await generateEmbedding('some meaningful query text');
      expect(result).toEqual(fakeVec);
      expect(result.length).toBe(1536);
    });

    it('10. Embedding dimension validation — mock returns 512-dim array, expect error with statusCode 502', async () => {
      const shortVec = fakeEmbedding(512);
      OpenAI.mockImplementation(() => ({
        embeddings: {
          create: jest.fn().mockResolvedValue({ data: [{ embedding: shortVec }] }),
        },
      }));
      await expect(generateEmbedding('some text')).rejects.toMatchObject({ statusCode: 502 });
    });

    it('16. Missing OPENAI_API_KEY — verify 503 statusCode error', async () => {
      const saved = process.env.OPENAI_API_KEY;
      delete process.env.OPENAI_API_KEY;
      try {
        await expect(generateEmbedding('text')).rejects.toMatchObject({ statusCode: 503 });
      } finally {
        process.env.OPENAI_API_KEY = saved;
      }
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // D.  VECTOR SEARCH SERVICE
  // We use jest.isolateModules() so that the vectorSearchService and
  // DocumentChunk loaded inside the isolated scope are the same objects —
  // ensuring the spy on DocumentChunk.aggregate intercepts the service call.
  // ══════════════════════════════════════════════════════════════════════════

  describe('D. Vector search service', () => {
    it('11. MongoDB vector search — mock aggregate returns 2 chunks, verify vectorSearch returns them', async () => {
      const fakeChunks = [
        { filename: 'doc.pdf', chunkIndex: 0, text: 'chunk one', pageNumber: 1, score: 0.9 },
        { filename: 'doc.pdf', chunkIndex: 1, text: 'chunk two', pageNumber: 1, score: 0.8 },
      ];

      await jest.isolateModules(async () => {
        // Load fresh instances of the model and service within this isolated scope
        const FreshDocumentChunk = require('../models/DocumentChunk');
        const { vectorSearch } = require('../services/vectorSearchService');

        const aggregateSpy = jest
          .spyOn(FreshDocumentChunk, 'aggregate')
          .mockResolvedValue(fakeChunks);

        const userId = new mongoose.Types.ObjectId();
        const taskId = new mongoose.Types.ObjectId();
        const attachmentId = new mongoose.Types.ObjectId().toString();
        const queryEmbedding = fakeEmbedding(1536);

        const results = await vectorSearch({ queryEmbedding, userId, taskId, attachmentId });
        expect(aggregateSpy).toHaveBeenCalledTimes(1);
        expect(results).toHaveLength(2);
        expect(results[0].text).toBe('chunk one');
        expect(results[1].text).toBe('chunk two');
      });
    });

    it('12. Missing vector index error handling — mock aggregate throws "index not found", verify message', async () => {
      await jest.isolateModules(async () => {
        const FreshDocumentChunk = require('../models/DocumentChunk');
        const { vectorSearch } = require('../services/vectorSearchService');

        jest
          .spyOn(FreshDocumentChunk, 'aggregate')
          .mockRejectedValue(new Error('index not found: document_chunks_vector_index'));

        const userId = new mongoose.Types.ObjectId();
        const taskId = new mongoose.Types.ObjectId();
        const attachmentId = new mongoose.Types.ObjectId().toString();
        const queryEmbedding = fakeEmbedding(1536);

        await expect(
          vectorSearch({ queryEmbedding, userId, taskId, attachmentId })
        ).rejects.toMatchObject({ message: expect.stringMatching(/index/i) });
      });
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // E.  API ENDPOINTS — QUESTIONS ROUTE
  // ══════════════════════════════════════════════════════════════════════════

  describe('E. API — questions endpoint', () => {
    /**
     * Register a user, create a task via the API, then add a fake attachment
     * using Task.findByIdAndUpdate with $push (instead of in-memory push + save).
     *
     * Pushing a plain object onto task.attachments and then calling task.save()
     * triggers "Cannot validate subdocument that does not have a parent" in
     * Mongoose v9. Using $push via updateOne bypasses in-memory subdocument
     * construction entirely and lets Mongoose create the subdocument internally.
     *
     * We read back the saved task to get the auto-assigned subdocument _id.
     */
    async function setupQAContext() {
      const userRes = await registerTestUser({
        name: 'QA User',
        email: `qauser.${Date.now()}@example.test`,
        password: 'QAUserStrong!2026',
      });
      const taskId = await createTask(userRes.cookies);

      // Add a fake attachment using $push to avoid the subdocument-parent bug
      await Task.findByIdAndUpdate(taskId, {
        $push: {
          attachments: {
            url: 'https://res.cloudinary.com/fake/raw/upload/fake.pdf',
            publicId: 'fake-public-id',
            originalName: 'doc.pdf',
            mimeType: 'application/pdf',
            size: 1024,
          },
        },
      });

      // Read back to get the auto-generated subdocument _id
      const savedTask = await Task.findById(taskId);
      const attachment = savedTask.attachments[savedTask.attachments.length - 1];
      const attachmentId = String(attachment._id);

      // Plant a completed DocumentChunk so countDocuments > 0 in askQuestion
      await DocumentChunk.create({
        userId: userRes.user._id,
        taskId,
        attachmentId,
        filename: 'doc.pdf',
        chunkIndex: 0,
        text: 'The sky is blue.',
        processingStatus: 'completed',
        embedding: fakeEmbedding(1536),
      });

      return { userRes, taskId, attachmentId };
    }

    it('13. Successful Q&A end-to-end — verify response shape {success, question, answer, sources}', async () => {
      const { userRes, taskId, attachmentId } = await setupQAContext();

      OpenAI.mockImplementation(() => ({
        embeddings: {
          create: jest.fn().mockResolvedValue({ data: [{ embedding: fakeEmbedding(1536) }] }),
        },
      }));

      jest.spyOn(DocumentChunk, 'aggregate').mockResolvedValue([
        { filename: 'doc.pdf', chunkIndex: 0, text: 'The sky is blue.', pageNumber: 1, score: 0.95 },
      ]);

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'The sky is blue.' } }],
        }),
      });

      const res = await request(app)
        .post(`/api/tasks/${taskId}/attachments/${attachmentId}/questions`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userRes.cookies)
        .send({ question: 'What color is the sky?' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.question).toBe('string');
      expect(typeof res.body.answer).toBe('string');
      expect(Array.isArray(res.body.sources)).toBe(true);
    });

    it('14. No relevant chunks found — answer is the "no information" message', async () => {
      const { userRes, taskId, attachmentId } = await setupQAContext();

      OpenAI.mockImplementation(() => ({
        embeddings: {
          create: jest.fn().mockResolvedValue({ data: [{ embedding: fakeEmbedding(1536) }] }),
        },
      }));

      jest.spyOn(DocumentChunk, 'aggregate').mockResolvedValue([]);

      const res = await request(app)
        .post(`/api/tasks/${taskId}/attachments/${attachmentId}/questions`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userRes.cookies)
        .send({ question: 'What is the capital of Mars?' });

      expect(res.status).toBe(200);
      expect(res.body.answer).toBe(
        'The document does not contain information to answer this question.'
      );
    });

    it('15. AI provider error — mock OpenRouter fetch returns 500, verify 502 response', async () => {
      const { userRes, taskId, attachmentId } = await setupQAContext();

      OpenAI.mockImplementation(() => ({
        embeddings: {
          create: jest.fn().mockResolvedValue({ data: [{ embedding: fakeEmbedding(1536) }] }),
        },
      }));

      jest.spyOn(DocumentChunk, 'aggregate').mockResolvedValue([
        { filename: 'doc.pdf', chunkIndex: 0, text: 'Some text.', pageNumber: 1, score: 0.9 },
      ]);

      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Internal server error' }),
      });

      const res = await request(app)
        .post(`/api/tasks/${taskId}/attachments/${attachmentId}/questions`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userRes.cookies)
        .send({ question: 'What is in the document?' });

      expect(res.status).toBe(502);
    });

    it('17. Unauthenticated request — expect 401', async () => {
      const fakeTaskId = new mongoose.Types.ObjectId().toString();
      const fakeAttachmentId = new mongoose.Types.ObjectId().toString();

      const res = await request(app)
        .post(`/api/tasks/${fakeTaskId}/attachments/${fakeAttachmentId}/questions`)
        .set('Origin', TEST_ORIGIN)
        .send({ question: 'Hello?' });

      expect(res.status).toBe(401);
    });

    it('18. Task ownership check — user B cannot ask on user A task, expect 403', async () => {
      const { taskId, attachmentId } = await setupQAContext();
      const userB = await registerTestUser({
        name: 'Other User',
        email: `otherusr.${Date.now()}@example.test`,
        password: 'OtherStrong!2026',
      });

      OpenAI.mockImplementation(() => ({
        embeddings: {
          create: jest.fn().mockResolvedValue({ data: [{ embedding: fakeEmbedding(1536) }] }),
        },
      }));

      const res = await request(app)
        .post(`/api/tasks/${taskId}/attachments/${attachmentId}/questions`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userB.cookies)
        .send({ question: 'What is in this document?' });

      expect(res.status).toBe(403);
    });

    it('19. Attachment ownership check — attachmentId does not belong to task, expect 404', async () => {
      const { userRes, taskId } = await setupQAContext();
      const wrongAttachmentId = new mongoose.Types.ObjectId().toString();

      OpenAI.mockImplementation(() => ({
        embeddings: {
          create: jest.fn().mockResolvedValue({ data: [{ embedding: fakeEmbedding(1536) }] }),
        },
      }));

      const res = await request(app)
        .post(`/api/tasks/${taskId}/attachments/${wrongAttachmentId}/questions`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userRes.cookies)
        .send({ question: 'What is in this document?' });

      expect(res.status).toBe(404);
    });

    it('20. Cross-user data isolation — DocumentChunk.aggregate called with userId from JWT', async () => {
      const { userRes, taskId, attachmentId } = await setupQAContext();
      const authenticatedUserId = userRes.user._id;

      OpenAI.mockImplementation(() => ({
        embeddings: {
          create: jest.fn().mockResolvedValue({ data: [{ embedding: fakeEmbedding(1536) }] }),
        },
      }));

      let capturedPipeline = null;
      jest.spyOn(DocumentChunk, 'aggregate').mockImplementation((pipeline) => {
        capturedPipeline = pipeline;
        return Promise.resolve([]);
      });

      await request(app)
        .post(`/api/tasks/${taskId}/attachments/${attachmentId}/questions`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userRes.cookies)
        .send({ question: 'Tell me about the document.' });

      expect(capturedPipeline).not.toBeNull();
      const vectorSearchStage = capturedPipeline[0]?.$vectorSearch;
      expect(vectorSearchStage).toBeDefined();
      expect(String(vectorSearchStage.filter.userId)).toBe(String(authenticatedUserId));
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // F.  RATE LIMITING
  // ══════════════════════════════════════════════════════════════════════════

  describe('F. Rate limiting', () => {
    it('21. Questions route uses aiRateLimit — route file imports aiRateLimit and applies it', () => {
      const fs = require('fs');
      const path = require('path');
      const routeSource = fs.readFileSync(
        path.resolve(__dirname, '../routes/taskRoutes.js'),
        'utf-8'
      );
      expect(routeSource).toMatch(/aiRateLimit/);
      expect(routeSource).toMatch(/questions/);
      const importLine = routeSource.includes("require('../middleware/aiRateLimit')");
      const usedOnQuestions =
        /aiRateLimit[^;]*questions|questions[^;]*aiRateLimit/.test(routeSource);
      expect(importLine).toBe(true);
      expect(usedOnQuestions).toBe(true);
    });
  });

  // ══════════════════════════════════════════════════════════════════════════
  // G.  REGRESSION — EXISTING FUNCTIONALITY
  // ══════════════════════════════════════════════════════════════════════════

  describe('G. Regression — existing functionality', () => {
    it('22. Image attachment upload still works — POST /api/tasks/:id/attachments returns 201', async () => {
      const userRes = await registerTestUser({
        name: 'Image User',
        email: `imguser.${Date.now()}@example.test`,
        password: 'ImageStrong!2026',
      });
      const taskId = await createTask(userRes.cookies);

      // taskController.js now calls cloudinaryService.uploadTaskImage() through the
      // module object, so jest.spyOn intercepts it correctly.
      jest.spyOn(cloudinaryService, 'uploadTaskImage').mockResolvedValue({
        url: 'https://res.cloudinary.com/fake/image/upload/test.jpg',
        publicId: 'pulseworks-task-attachments/test',
      });

      // Minimal valid JPEG buffer (SOI + EOI markers)
      const jpegBuffer = Buffer.from([
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
        0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
      ]);

      const res = await request(app)
        .post(`/api/tasks/${taskId}/attachments`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userRes.cookies)
        .attach('attachment', jpegBuffer, {
          filename: 'photo.jpg',
          contentType: 'image/jpeg',
        });

      expect(res.status).toBe(201);
      expect(res.body.message).toMatch(/uploaded successfully/i);
    });

    it('23. Existing auth endpoints still work — GET /api/auth/me without cookie returns 401', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });
  });
});
