
const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

require('dotenv').config();

const http = require('node:http');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { Server } = require('socket.io');

const connectDB = require('./config/db');
const { corsOptions, apiLimiter } = require('./middleware/security');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const User = require('./models/User');
const Task = require('./models/Task');
const Workspace = require('./models/Workspace');
const WorkspaceMembership = require('./models/WorkspaceMembership');
const { Activity, Notification, Message } = require('./models/workspaceModels');
const { ensurePersonalWorkspace } = require('./services/workspaces');
const { setupDevAccounts } = require('./services/devAccountsSetup');
const { createWorkspaceSocket } = require('./realtime/workspaceSocket');

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(cors(corsOptions));
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use('/api', apiLimiter);

app.get('/', (req, res) => {
  res.json({
    name: 'PulseWorks API',
    status: 'ok',
    version: '1.0.0'
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    database: 'connected',
    timestamp: new Date().toISOString()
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
    httpServer.listen(PORT, '127.0.0.1', () => {
      console.log('----------------------------------');
      console.log('PulseWorks API and Socket.IO are running!');
      console.log(`API: http://127.0.0.1:${PORT}`);
      console.log(`Health: http://127.0.0.1:${PORT}/api/health`);
      console.log('----------------------------------');
    });

    httpServer.on('error', (error) => {
      console.error('HTTP server error:', error);
    });

    httpServer.on('close', () => {
      console.log('HTTP server closed.');
    });

  } catch (error) {
    console.error('Server startup failed:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  start();
}

module.exports = app;
