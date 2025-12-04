const mongoose = require('mongoose');
const config = require('../config');
const { logger } = require('../utils/logger');

// Connection pool for tenant databases
const tenantConnections = new Map();

// Master database connection
let masterConnection = null;

/**
 * Get or create the master database connection
 * Master DB stores tenant registry and admin users
 */
async function getMasterConnection() {
  if (masterConnection && masterConnection.readyState === 1) {
    return masterConnection;
  }

  masterConnection = await mongoose.createConnection(config.masterDbUri, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
  });

  logger.info('Connected to master database');
  return masterConnection;
}

/**
 * Get the database URI for a specific tenant
 */
function getTenantDbUri(tenantId) {
  return `${config.mongoBaseUri}/tenant_${tenantId}`;
}

/**
 * Get or create a database connection for a specific tenant
 */
async function getTenantConnection(tenantId) {
  if (!tenantId) {
    throw new Error('Tenant ID is required');
  }

  // Check if connection already exists and is healthy
  if (tenantConnections.has(tenantId)) {
    const existingConnection = tenantConnections.get(tenantId);
    if (existingConnection.readyState === 1) {
      return existingConnection;
    }
    // Connection is stale, remove it
    tenantConnections.delete(tenantId);
  }

  // Create new connection for tenant
  const dbUri = getTenantDbUri(tenantId);
  const connection = await mongoose.createConnection(dbUri, {
    maxPoolSize: 5, // Lower pool size per tenant to manage resources
    serverSelectionTimeoutMS: 5000,
  });

  // Handle connection events
  connection.on('error', (err) => {
    logger.error(`Tenant ${tenantId} DB connection error:`, { error: err.message });
  });

  connection.on('disconnected', () => {
    logger.warn(`Tenant ${tenantId} DB disconnected`);
    tenantConnections.delete(tenantId);
  });

  tenantConnections.set(tenantId, connection);
  logger.info(`Created database connection for tenant: ${tenantId}`);

  return connection;
}

/**
 * Initialize a new tenant database with required collections/indexes
 */
async function initializeTenantDatabase(tenantId) {
  const connection = await getTenantConnection(tenantId);

  // Import models and register them on this connection
  const UserSchema = require('../models/schemas/userSchema');
  const ProductSchema = require('../models/schemas/productSchema');

  // Register models on tenant connection
  if (!connection.models.User) {
    connection.model('User', UserSchema);
  }
  if (!connection.models.Product) {
    connection.model('Product', ProductSchema);
  }

  logger.info(`Initialized database for tenant: ${tenantId}`);
  return connection;
}

/**
 * Close a specific tenant connection
 */
async function closeTenantConnection(tenantId) {
  if (tenantConnections.has(tenantId)) {
    const connection = tenantConnections.get(tenantId);
    await connection.close();
    tenantConnections.delete(tenantId);
    logger.info(`Closed connection for tenant: ${tenantId}`);
  }
}

/**
 * Close all connections (for graceful shutdown)
 */
async function closeAllConnections() {
  const closePromises = [];

  for (const [tenantId, connection] of tenantConnections) {
    closePromises.push(
      connection.close().then(() => {
        logger.info(`Closed connection for tenant: ${tenantId}`);
      })
    );
  }

  if (masterConnection) {
    closePromises.push(
      masterConnection.close().then(() => {
        logger.info('Closed master database connection');
      })
    );
  }

  await Promise.all(closePromises);
  tenantConnections.clear();
  masterConnection = null;
}

/**
 * Get connection stats (for monitoring)
 */
function getConnectionStats() {
  const stats = {
    totalTenantConnections: tenantConnections.size,
    tenants: [],
  };

  for (const [tenantId, connection] of tenantConnections) {
    stats.tenants.push({
      tenantId,
      readyState: connection.readyState,
      host: connection.host,
    });
  }

  return stats;
}

module.exports = {
  getMasterConnection,
  getTenantConnection,
  initializeTenantDatabase,
  closeTenantConnection,
  closeAllConnections,
  getConnectionStats,
  getTenantDbUri,
};
