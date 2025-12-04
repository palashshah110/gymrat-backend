const express = require('express');
const router = express.Router();
const { getTenantConnection } = require('../services/tenantDbManager');
const { getTenantBySlug } = require('../services/tenantService');
const { generateToken, authenticate } = require('../middleware/auth');
const { createTenantLogger, logger } = require('../utils/logger');
const userSchema = require('../models/schemas/userSchema');

/**
 * POST /api/auth/login
 * Login to a specific tenant
 * Requires tenant slug in body or header
 */
router.post('/login', async (req, res) => {
  try {
    const { email, password, tenantSlug } = req.body;
    const headerTenantSlug = req.headers['x-tenant-slug'];

    const slug = tenantSlug || headerTenantSlug;

    if (!slug) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'Tenant slug is required (in body as tenantSlug or header as x-tenant-slug)',
      });
    }

    if (!email || !password) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'Email and password are required',
      });
    }

    // Find tenant by slug
    const tenant = await getTenantBySlug(slug);

    if (!tenant) {
      return res.status(404).json({
        error: 'Not found',
        message: 'Tenant not found',
      });
    }

    if (tenant.status !== 'active') {
      return res.status(403).json({
        error: 'Access denied',
        message: `Tenant account is ${tenant.status}`,
      });
    }

    const tenantId = tenant._id.toString();
    const tenantLogger = createTenantLogger(tenantId);

    // Get tenant database connection
    const tenantConnection = await getTenantConnection(tenantId);

    // Get User model for this tenant
    let User;
    if (!tenantConnection.models.User) {
      User = tenantConnection.model('User', userSchema);
    } else {
      User = tenantConnection.models.User;
    }

    // Find user by email (include password for comparison)
    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');

    if (!user) {
      tenantLogger.warn(`Failed login attempt for unknown user: ${email}`);
      return res.status(401).json({
        error: 'Authentication failed',
        message: 'Invalid email or password',
      });
    }

    if (user.status !== 'active') {
      tenantLogger.warn(`Login attempt for inactive user: ${email}`);
      return res.status(403).json({
        error: 'Access denied',
        message: `User account is ${user.status}`,
      });
    }

    // Verify password
    const isPasswordValid = await user.comparePassword(password);

    if (!isPasswordValid) {
      tenantLogger.warn(`Failed login attempt for user: ${email}`);
      return res.status(401).json({
        error: 'Authentication failed',
        message: 'Invalid email or password',
      });
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    // Generate token
    const token = generateToken(tenantId, user._id.toString(), {
      role: user.role,
    });

    tenantLogger.info(`User logged in: ${user.email}`);

    res.json({
      message: 'Login successful',
      user: {
        id: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
      tenant: {
        id: tenant._id,
        name: tenant.name,
        slug: tenant.slug,
      },
      token,
    });
  } catch (error) {
    logger.error('Login error:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'An error occurred during login',
    });
  }
});

/**
 * GET /api/auth/me
 * Get current user info (requires authentication)
 */
router.get('/me', authenticate, async (req, res) => {
  res.json({
    user: {
      id: req.user._id,
      email: req.user.email,
      firstName: req.user.firstName,
      lastName: req.user.lastName,
      role: req.user.role,
      status: req.user.status,
      lastLogin: req.user.lastLogin,
    },
    tenant: {
      id: req.tenant._id,
      name: req.tenant.name,
      slug: req.tenant.slug,
      plan: req.tenant.plan,
    },
  });
});

/**
 * POST /api/auth/change-password
 * Change password (requires authentication)
 */
router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'Current password and new password are required',
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'New password must be at least 8 characters',
      });
    }

    // Get User model with password field
    const User = req.tenantDb.models.User;
    const user = await User.findById(req.userId).select('+password');

    // Verify current password
    const isPasswordValid = await user.comparePassword(currentPassword);

    if (!isPasswordValid) {
      req.logger.warn(`Failed password change attempt for user: ${req.user.email}`);
      return res.status(401).json({
        error: 'Authentication failed',
        message: 'Current password is incorrect',
      });
    }

    // Update password
    user.password = newPassword;
    await user.save();

    req.logger.info(`Password changed for user: ${req.user.email}`);

    res.json({
      message: 'Password changed successfully',
    });
  } catch (error) {
    req.logger.error('Password change error:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'An error occurred while changing password',
    });
  }
});

module.exports = router;
