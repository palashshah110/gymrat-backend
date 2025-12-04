const { v4: uuidv4 } = require('uuid');
const { getTenantModel } = require('../models/tenant');
const { initializeTenantDatabase, getTenantConnection } = require('./tenantDbManager');
const { logger } = require('../utils/logger');
const userSchema = require('../models/schemas/userSchema');

/**
 * Create a new tenant (onboarding)
 */
async function createTenant({ name, slug, contactEmail, plan = 'free', adminUser }) {
  const Tenant = await getTenantModel();

  // Check if slug already exists
  const existingTenant = await Tenant.findOne({ slug: slug.toLowerCase() });
  if (existingTenant) {
    throw new Error('Tenant with this slug already exists');
  }

  // Create tenant record in master database
  const tenant = new Tenant({
    name,
    slug: slug.toLowerCase(),
    contactEmail,
    plan,
    status: 'active',
    settings: getPlanSettings(plan),
  });

  await tenant.save();
  logger.info(`Created new tenant: ${tenant.name} (${tenant._id})`);

  // Initialize tenant database
  const tenantConnection = await initializeTenantDatabase(tenant._id.toString());

  // Create admin user in tenant database
  let User;
  if (!tenantConnection.models.User) {
    User = tenantConnection.model('User', userSchema);
  } else {
    User = tenantConnection.models.User;
  }

  const admin = new User({
    email: adminUser.email,
    password: adminUser.password,
    firstName: adminUser.firstName,
    lastName: adminUser.lastName,
    role: 'admin',
    status: 'active',
  });

  await admin.save();
  logger.info(`Created admin user for tenant ${tenant._id}: ${admin.email}`);

  return {
    tenant: {
      id: tenant._id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      plan: tenant.plan,
      settings: tenant.settings,
    },
    adminUser: {
      id: admin._id,
      email: admin.email,
      firstName: admin.firstName,
      lastName: admin.lastName,
      role: admin.role,
    },
  };
}

/**
 * Get tenant by ID
 */
async function getTenantById(tenantId) {
  const Tenant = await getTenantModel();
  return Tenant.findById(tenantId);
}

/**
 * Get tenant by slug
 */
async function getTenantBySlug(slug) {
  const Tenant = await getTenantModel();
  return Tenant.findOne({ slug: slug.toLowerCase() });
}

/**
 * Update tenant
 */
async function updateTenant(tenantId, updates) {
  const Tenant = await getTenantModel();

  // Don't allow updating certain fields
  const { _id, slug, createdAt, ...allowedUpdates } = updates;

  const tenant = await Tenant.findByIdAndUpdate(
    tenantId,
    { $set: allowedUpdates },
    { new: true, runValidators: true }
  );

  if (!tenant) {
    throw new Error('Tenant not found');
  }

  logger.info(`Updated tenant: ${tenant._id}`);
  return tenant;
}

/**
 * Deactivate tenant
 */
async function deactivateTenant(tenantId) {
  const Tenant = await getTenantModel();

  const tenant = await Tenant.findByIdAndUpdate(
    tenantId,
    { status: 'inactive' },
    { new: true }
  );

  if (!tenant) {
    throw new Error('Tenant not found');
  }

  logger.info(`Deactivated tenant: ${tenant._id}`);
  return tenant;
}

/**
 * List all tenants (admin function)
 */
async function listTenants({ page = 1, limit = 20, status } = {}) {
  const Tenant = await getTenantModel();

  const query = {};
  if (status) {
    query.status = status;
  }

  const [tenants, total] = await Promise.all([
    Tenant.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Tenant.countDocuments(query),
  ]);

  return {
    tenants,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

/**
 * Get settings based on plan
 */
function getPlanSettings(plan) {
  const planSettings = {
    free: { maxUsers: 5, maxProducts: 50, maxStorageMB: 50 },
    basic: { maxUsers: 25, maxProducts: 500, maxStorageMB: 500 },
    premium: { maxUsers: 100, maxProducts: 5000, maxStorageMB: 2000 },
    enterprise: { maxUsers: -1, maxProducts: -1, maxStorageMB: 10000 }, // -1 = unlimited
  };

  return planSettings[plan] || planSettings.free;
}

module.exports = {
  createTenant,
  getTenantById,
  getTenantBySlug,
  updateTenant,
  deactivateTenant,
  listTenants,
  getPlanSettings,
};
