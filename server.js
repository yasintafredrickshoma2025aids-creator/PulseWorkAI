const dns = require('node:dns');
if (process.platform === 'win32') {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
}

require('dotenv').config();

const http = require('node:http');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { Server } = require('socket.io');

const connectDB = require('./config/db');
const {
  corsOptions,
  apiLimiter,
  enforceHttps,
  getAllowedOrigins,
} = require('./middleware/security');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { getSessionCookieOptions } = require('./utils/sessionCookie');
const User = require('./models/User');
const Task = require('./models/Task');
const Workspace = require('./models/Workspace');
const WorkspaceMembership = require('./models/WorkspaceMembership');
const { Activity, Notification, Message } = require('./models/workspaceModels');
const { ensurePersonalWorkspace } = require('./services/workspaces');
const { setupDevAccounts } = require('./services/devAccountsSetup');
const { createWorkspaceSocket } = require('./realtime/workspaceSocket');

function validateRuntimeConfig(env = process.env) {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters.');
  }

  const hasDbUri = Boolean(
    env.MONGODB_URI || env.MONGO_URI || (env.NODE_ENV === 'test' && env.MONGODB_TEST_URI)
  );
  if (!hasDbUri) {
    throw new Error('MONGODB_URI (or MONGO_URI) must be configured.');
  }

  getSessionCookieOptions();

  if (env.NODE_ENV === 'production') {
    const origins = getAllowedOrigins(env);
    if (origins.length === 0) {
      throw new Error('Production deployment requires FRONTEND_URL or CLIENT_ORIGINS to be set.');
    }
    for (const origin of origins) {
      if (!origin.startsWith('https://')) {
        throw new Error(`Production allowed origin must use HTTPS: ${origin}`);
      }
    }
    const sameSite = (env.COOKIE_SAME_SITE || 'lax').toLowerCase();
    if (sameSite !== 'none') {
      console.warn(
        '[security] COOKIE_SAME_SITE is not set to "none". Cross-site cookies between Vercel and Render require COOKIE_SAME_SITE=none over HTTPS.'
      );
    }
  }
}

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet());
app.use(enforceHttps);
app.use(cors(corsOptions));
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use('/api', apiLimiter);

app.get('/', (req, res) => {
  res.json({
    name: 'PulseWorks API',
    status: 'ok',
    version: '1.0.0',
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    database: 'connected',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/users', require('./routes/userRoutes'));
app.use('/api/tasks', require('./routes/taskRoutes'));
app.use('/api/ai', require('./routes/aiRoutes'));
app.use('/api/workspaces', require('./routes/workspaceRoutes'));

app.use(notFound);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 5000;
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: corsOptions,
  allowRequest(request, callback) {
    const origin = request.headers.origin;
    if (!origin) return callback(null, true);
    return corsOptions.origin(origin, (error, allowed) => callback(error, Boolean(allowed)));
  },
});
createWorkspaceSocket(io);
app.set('io', io);

async function start() {
  try {
    validateRuntimeConfig();

    console.log('Connecting to MongoDB...');
    await connectDB();
    console.log('MongoDB connected successfully.');

    await Promise.all([
      User.init(),
      Workspace.init(),
      WorkspaceMembership.init(),
      Activity.init(),
      Notification.init(),
      Message.init(),
    ]);

    if (
      process.env.NODE_ENV === 'development' &&
      String(process.env.AUTO_SEED_DEV_ACCOUNTS || '').trim().toLowerCase() === 'true'
    ) {
      const devSummary = await setupDevAccounts();
      for (const account of devSummary.accounts) {
        console.info('[dev-accounts]', { name: account.name, email: account.email, status: account.status });
      }
      for (const membership of devSummary.memberships) {
        console.info('[dev-accounts]', { member: membership.name, workspaceStatus: membership.status });
      }
    }

    await User.updateMany(
      { role: 'user' },
      { $set: { role: 'member' } }
    );

    const users = await User.find().select('name workspaceId');
    for (const user of users) {
      const workspace = await ensurePersonalWorkspace(user);
      await Task.updateMany(
        { createdBy: user._id, workspaceId: null },
        { $set: { workspaceId: workspace._id } }
      );
    }

    httpServer.listen(PORT, HOST, () => {
      console.log('----------------------------------');
      console.log('PulseWorks API and Socket.IO are running!');
      console.log(`Listening on ${HOST}:${PORT}`);
      console.log('----------------------------------');
    });

    httpServer.on('error', (error) => {
      console.error('HTTP server error:', error);
    });

    httpServer.on('close', () => {
      console.log('HTTP server closed.');
    });
  } catch (error) {
    console.error('Server startup failed:', error.message || error);
    process.exit(1);
  }
}

if (require.main === module) {
  start();
}

app.validateRuntimeConfig = validateRuntimeConfig;

module.exports = app;
