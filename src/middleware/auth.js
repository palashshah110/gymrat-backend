const jwt = require('jsonwebtoken');
const config = require('../config');
const { getTenantModel } = require('../models/tenant');
const { getTenantConnection } = require('../services/tenantDbManager');
const { createTenantLogger, logger } = require('../utils/logger');
const userSchema = require('../models/schemas/userSchema');

/**
 * Extract and verify JWT token from request
 */
function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.substring(7);
}

/**
 * Verify JWT and extract payload
 */
function verifyToken(token) {
  try {
    return jwt.verify(token, config.jwt.secret);
  } catch (error) {
    return null;
  }
}

/**
 * Main authentication middleware
 * Extracts tenant from JWT and loads the correct database connection
 */
async function authenticate(req, res, next) {
  try {
    const token = extractToken(req);

    if (!token) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'No token provided',
      });
    }

    const decoded = verifyToken(token);

    if (!decoded) {
      return res.status(401).json({
        error: 'Authentication failed',
        message: 'Invalid or expired token',
      });
    }

    const { tenantId, userId } = decoded;

    if (!tenantId) {
      return res.status(401).json({
        error: 'Authentication failed',
        message: 'Token missing tenant information',
      });
    }

    // Verify tenant exists and is active
    const Tenant = await getTenantModel();
    const tenant = await Tenant.findById(tenantId);

    if (!tenant) {
      return res.status(401).json({
        error: 'Authentication failed',
        message: 'Tenant not found',
      });
    }

    if (tenant.status !== 'active') {
      return res.status(403).json({
        error: 'Access denied',
        message: `Tenant account is ${tenant.status}`,
      });
    }

    // Get tenant database connection
    const tenantConnection = await getTenantConnection(tenantId);

    // Get User model for this tenant
    let User;
    if (!tenantConnection.models.User) {
      User = tenantConnection.model('User', userSchema);
    } else {
      User = tenantConnection.models.User;
    }

    // Verify user exists
    const user = await User.findById(userId);

    if (!user) {
      return res.status(401).json({
        error: 'Authentication failed',
        message: 'User not found',
      });
    }

    if (user.status !== 'active') {
      return res.status(403).json({
        error: 'Access denied',
        message: `User account is ${user.status}`,
      });
    }

    // Attach tenant context to request
    req.tenant = tenant;
    req.tenantId = tenantId;
    req.tenantDb = tenantConnection;
    req.user = user;
    req.userId = userId;

    // Create tenant-scoped logger
    req.logger = createTenantLogger(tenantId);

    req.logger.info(`Request authenticated for user: ${user.email}`);

    next();
  } catch (error) {
    logger.error('Authentication error:', { error: error.message });
    return res.status(500).json({
      error: 'Authentication error',
      message: 'An error occurred during authentication',
    });
  }
}

/**
 * Role-based authorization middleware
 */
function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'Please authenticate first',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      req.logger.warn(`Unauthorized access attempt by user: ${req.user.email}, role: ${req.user.role}`);
      return res.status(403).json({
        error: 'Access denied',
        message: 'Insufficient permissions',
      });
    }

    next();
  };
}

/**
 * Generate JWT token for a user
 */
function generateToken(tenantId, userId, additionalClaims = {}) {
  return jwt.sign(
    {
      tenantId,
      userId,
      ...additionalClaims,
    },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
}

module.exports = {
  authenticate,
  authorize,
  generateToken,
  extractToken,
  verifyToken,
};
