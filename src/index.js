require('express-async-errors');
const express = require('express');
const path = require('path');
const config = require('./config');
const { logger } = require('./utils/logger');
const { getMasterConnection, closeAllConnections } = require('./services/tenantDbManager');
const { initializeRedis, closeRedis } = require('./services/cacheService');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');

// Import routes
const tenantRoutes = require('./routes/tenant');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const productRoutes = require('./routes/products');
const uploadRoutes = require('./routes/uploads');

const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded files (tenant-isolated by path)
app.use('/uploads', express.static(path.resolve(config.upload.basePath)));

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    const logData = {
      method: req.method,
      path: req.path,
      status: res.statusCode,
      duration: `${duration}ms`,
    };

    if (req.tenantId) {
      logData.tenantId = req.tenantId;
    }

    if (res.statusCode >= 400) {
      logger.warn('Request completed with error', logData);
    } else {
      logger.info('Request completed', logData);
    }
  });

  next();
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: config.env,
  });
});

// API Routes
app.use('/api/tenants', tenantRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/products', productRoutes);
app.use('/api/uploads', uploadRoutes);

// 404 handler
app.use(notFoundHandler);

// Global error handler
app.use(errorHandler);

// Graceful shutdown handler
async function gracefulShutdown(signal) {
  logger.info(`${signal} received, starting graceful shutdown...`);

  try {
    await closeAllConnections();
    await closeRedis();
    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    logger.error('Error during graceful shutdown:', { error: error.message });
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Start server
async function startServer() {
  try {
    // Connect to master database
    await getMasterConnection();
    logger.info('Connected to master database');

    // Initialize Redis (optional - server works without it)
    // try {
    //   // await initializeRedis();
    //   logger.info('Redis initialized');
    // } catch (redisError) {
    //   logger.warn('Redis not available, caching disabled:', { error: redisError.message });
    // }

    // Start Express server
    app.listen(config.port, () => {
      logger.info(`Server started on port ${config.port} in ${config.env} mode`);
      logger.info(`Health check available at: http://localhost:${config.port}/health`);
    });
  } catch (error) {
    logger.error('Failed to start server:', { error: error.message });
    process.exit(1);
  }
}

startServer();

module.exports = app;
