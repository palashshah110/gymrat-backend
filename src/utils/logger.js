const winston = require('winston');
const config = require('../config');

// Custom format that includes tenantId
const tenantFormat = winston.format((info) => {
  // tenantId will be injected by the tenant-aware logger
  if (info.tenantId) {
    info.message = `[Tenant: ${info.tenantId}] ${info.message}`;
  }
  return info;
});

const logger = winston.createLogger({
  level: config.logging.level,
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    tenantFormat(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'multi-tenant-api' },
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(({ timestamp, level, message, tenantId, ...meta }) => {
          const tenantPrefix = tenantId ? `[Tenant: ${tenantId}] ` : '';
          const metaStr = Object.keys(meta).length > 1 ? JSON.stringify(meta) : '';
          return `${timestamp} ${level}: ${tenantPrefix}${message} ${metaStr}`;
        })
      ),
    }),
  ],
});

// Add file transport in production
if (config.env === 'production') {
  logger.add(
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error',
    })
  );
  logger.add(
    new winston.transports.File({
      filename: 'logs/combined.log',
    })
  );
}

// Factory function to create tenant-scoped logger
function createTenantLogger(tenantId) {
  return {
    info: (message, meta = {}) => logger.info(message, { ...meta, tenantId }),
    warn: (message, meta = {}) => logger.warn(message, { ...meta, tenantId }),
    error: (message, meta = {}) => logger.error(message, { ...meta, tenantId }),
    debug: (message, meta = {}) => logger.debug(message, { ...meta, tenantId }),
  };
}

module.exports = { logger, createTenantLogger };
