const express = require('express');
const router = express.Router();
const tenantService = require('../services/tenantService');
const { generateToken } = require('../middleware/auth');
const { logger } = require('../utils/logger');

/**
 * POST /api/tenants/onboard
 * Create a new tenant (onboarding)
 * This is a public endpoint for new tenant registration
 */
router.post('/onboard', async (req, res) => {
  try {
    const { name, slug, contactEmail, plan, adminUser } = req.body;

    // Validation
    if (!name || !slug || !contactEmail || !adminUser) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'name, slug, contactEmail, and adminUser are required',
      });
    }

    if (!adminUser.email || !adminUser.password || !adminUser.firstName || !adminUser.lastName) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'adminUser must include email, password, firstName, and lastName',
      });
    }

    // Validate slug format
    if (!/^[a-z0-9-]+$/.test(slug)) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'Slug must contain only lowercase letters, numbers, and hyphens',
      });
    }

    // Validate password length
    if (adminUser.password.length < 8) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'Password must be at least 8 characters',
      });
    }

    const result = await tenantService.createTenant({
      name,
      slug,
      contactEmail,
      plan,
      adminUser,
    });

    // Generate token for immediate login
    const token = generateToken(result.tenant.id.toString(), result.adminUser.id.toString(), {
      role: result.adminUser.role,
    });

    logger.info(`New tenant onboarded: ${result.tenant.name} (${result.tenant.id})`);

    res.status(201).json({
      message: 'Tenant created successfully',
      tenant: result.tenant,
      adminUser: result.adminUser,
      token,
    });
  } catch (error) {
    logger.error('Tenant onboarding error:', { error: error.message });

    if (error.message.includes('already exists')) {
      return res.status(409).json({
        error: 'Conflict',
        message: error.message,
      });
    }

    res.status(500).json({
      error: 'Server error',
      message: 'Failed to create tenant',
    });
  }
});

/**
 * GET /api/tenants/:slug/exists
 * Check if a tenant slug is available
 */
router.get('/:slug/exists', async (req, res) => {
  try {
    const { slug } = req.params;
    const tenant = await tenantService.getTenantBySlug(slug);

    res.json({
      exists: !!tenant,
      slug,
    });
  } catch (error) {
    logger.error('Error checking tenant slug:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to check tenant slug',
    });
  }
});

module.exports = router;
