
const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

require('dotenv').config();

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const connectDB = require('./config/db');
const { corsOptions, apiLimiter } = require('./middleware/security');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const User = require('./models/User');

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

app.use(notFound);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 5000;

async function start() {
  try {
    console.log('Connecting to MongoDB...');

    await connectDB();

    console.log('MongoDB connected successfully.');

    await User.updateMany(
      { role: 'user' },
      { $set: { role: 'member' } }
    );

    const server = app.listen(PORT, '127.0.0.1', () => {
      console.log('----------------------------------');
      console.log('PulseWorks API is running!');
      console.log(`API: http://127.0.0.1:${PORT}`);
      console.log(`Health: http://127.0.0.1:${PORT}/api/health`);
      console.log('----------------------------------');
    });

    server.on('error', (error) => {
      console.error('HTTP server error:', error);
    });

    server.on('close', () => {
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
