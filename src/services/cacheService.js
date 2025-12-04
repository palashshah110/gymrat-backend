const { createClient } = require('redis');
const config = require('../config');
const { logger } = require('../utils/logger');

let redisClient = null;
let isConnected = false;

/**
 * Initialize Redis connection
 */
async function initializeRedis() {
  if (redisClient && isConnected) {
    return redisClient;
  }

  try {
    const redisConfig = {
      socket: {
        host: config.redis.host,
        port: config.redis.port,
      },
    };

    if (config.redis.password) {
      redisConfig.password = config.redis.password;
    }

    redisClient = createClient(redisConfig);

    redisClient.on('error', (err) => {
      logger.error('Redis connection error:', { error: err.message });
      isConnected = false;
    });

    redisClient.on('connect', () => {
      logger.info('Redis connected');
      isConnected = true;
    });

    redisClient.on('disconnect', () => {
      logger.warn('Redis disconnected');
      isConnected = false;
    });

    await redisClient.connect();
    isConnected = true;

    return redisClient;
  } catch (error) {
    logger.error('Failed to connect to Redis:', { error: error.message });
    isConnected = false;
    return null;
  }
}

/**
 * Tenant-aware cache service
 * All keys are namespaced with tenant ID for isolation
 */
class TenantCacheService {
  /**
   * Generate namespaced key for tenant
   */
  getKey(tenantId, key) {
    return `tenant:${tenantId}:${key}`;
  }

  /**
   * Set a value in cache with optional TTL
   */
  async set(tenantId, key, value, ttlSeconds = 3600) {
    if (!isConnected || !redisClient) {
      logger.debug('Redis not connected, skipping cache set');
      return false;
    }

    try {
      const namespacedKey = this.getKey(tenantId, key);
      await redisClient.set(namespacedKey, value, { EX: ttlSeconds });
      return true;
    } catch (error) {
      logger.error('Cache set error:', { error: error.message, tenantId, key });
      return false;
    }
  }

  /**
   * Get a value from cache
   */
  async get(tenantId, key) {
    if (!isConnected || !redisClient) {
      return null;
    }

    try {
      const namespacedKey = this.getKey(tenantId, key);
      return await redisClient.get(namespacedKey);
    } catch (error) {
      logger.error('Cache get error:', { error: error.message, tenantId, key });
      return null;
    }
  }

  /**
   * Delete a specific key
   */
  async delete(tenantId, key) {
    if (!isConnected || !redisClient) {
      return false;
    }

    try {
      const namespacedKey = this.getKey(tenantId, key);
      await redisClient.del(namespacedKey);
      return true;
    } catch (error) {
      logger.error('Cache delete error:', { error: error.message, tenantId, key });
      return false;
    }
  }

  /**
   * Delete keys matching a pattern (tenant-scoped)
   */
  async deletePattern(tenantId, pattern) {
    if (!isConnected || !redisClient) {
      return false;
    }

    try {
      const namespacedPattern = this.getKey(tenantId, pattern);
      const keys = await redisClient.keys(namespacedPattern);

      if (keys.length > 0) {
        await redisClient.del(keys);
        logger.debug(`Deleted ${keys.length} cache keys matching pattern: ${namespacedPattern}`);
      }

      return true;
    } catch (error) {
      logger.error('Cache deletePattern error:', { error: error.message, tenantId, pattern });
      return false;
    }
  }

  /**
   * Clear all cache for a tenant
   */
  async clearTenantCache(tenantId) {
    return this.deletePattern(tenantId, '*');
  }

  /**
   * Set hash value
   */
  async hset(tenantId, key, field, value) {
    if (!isConnected || !redisClient) {
      return false;
    }

    try {
      const namespacedKey = this.getKey(tenantId, key);
      await redisClient.hSet(namespacedKey, field, value);
      return true;
    } catch (error) {
      logger.error('Cache hset error:', { error: error.message, tenantId, key });
      return false;
    }
  }

  /**
   * Get hash value
   */
  async hget(tenantId, key, field) {
    if (!isConnected || !redisClient) {
      return null;
    }

    try {
      const namespacedKey = this.getKey(tenantId, key);
      return await redisClient.hGet(namespacedKey, field);
    } catch (error) {
      logger.error('Cache hget error:', { error: error.message, tenantId, key });
      return null;
    }
  }

  /**
   * Get all hash values
   */
  async hgetall(tenantId, key) {
    if (!isConnected || !redisClient) {
      return null;
    }

    try {
      const namespacedKey = this.getKey(tenantId, key);
      return await redisClient.hGetAll(namespacedKey);
    } catch (error) {
      logger.error('Cache hgetall error:', { error: error.message, tenantId, key });
      return null;
    }
  }

  /**
   * Increment a counter
   */
  async incr(tenantId, key) {
    if (!isConnected || !redisClient) {
      return null;
    }

    try {
      const namespacedKey = this.getKey(tenantId, key);
      return await redisClient.incr(namespacedKey);
    } catch (error) {
      logger.error('Cache incr error:', { error: error.message, tenantId, key });
      return null;
    }
  }

  /**
   * Set expiry on a key
   */
  async expire(tenantId, key, ttlSeconds) {
    if (!isConnected || !redisClient) {
      return false;
    }

    try {
      const namespacedKey = this.getKey(tenantId, key);
      await redisClient.expire(namespacedKey, ttlSeconds);
      return true;
    } catch (error) {
      logger.error('Cache expire error:', { error: error.message, tenantId, key });
      return false;
    }
  }

  /**
   * Check if Redis is connected
   */
  isAvailable() {
    return isConnected && redisClient !== null;
  }
}

// Singleton instance
const cacheService = new TenantCacheService();

/**
 * Get cache service instance
 */
function getCacheService() {
  return cacheService;
}

/**
 * Close Redis connection
 */
async function closeRedis() {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
    isConnected = false;
    logger.info('Redis connection closed');
  }
}

module.exports = {
  initializeRedis,
  getCacheService,
  closeRedis,
};
