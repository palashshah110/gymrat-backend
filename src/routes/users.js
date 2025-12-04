const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const userSchema = require('../models/schemas/userSchema');

// All routes require authentication
router.use(authenticate);

/**
 * GET /api/users
 * List all users in the tenant
 */
router.get('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const { page = 1, limit = 20, status, role } = req.query;
    const User = req.tenantDb.models.User;

    const query = {};
    if (status) query.status = status;
    if (role) query.role = role;

    const [users, total] = await Promise.all([
      User.find(query)
        .sort({ createdAt: -1 })
        .skip((parseInt(page) - 1) * parseInt(limit))
        .limit(parseInt(limit))
        .lean(),
      User.countDocuments(query),
    ]);

    req.logger.info(`Listed ${users.length} users`);

    res.json({
      users,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    req.logger.error('Error listing users:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to list users',
    });
  }
});

/**
 * POST /api/users
 * Create a new user in the tenant
 */
router.post('/', authorize('admin'), async (req, res) => {
  try {
    const { email, password, firstName, lastName, role = 'user' } = req.body;

    if (!email || !password || !firstName || !lastName) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'email, password, firstName, and lastName are required',
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'Password must be at least 8 characters',
      });
    }

    // Check user limit based on tenant plan
    const User = req.tenantDb.models.User;
    const currentUserCount = await User.countDocuments();
    const maxUsers = req.tenant.settings.maxUsers;

    if (maxUsers !== -1 && currentUserCount >= maxUsers) {
      return res.status(403).json({
        error: 'Limit reached',
        message: `Maximum users (${maxUsers}) reached for your plan. Please upgrade.`,
      });
    }

    // Check if email already exists
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(409).json({
        error: 'Conflict',
        message: 'User with this email already exists',
      });
    }

    const user = new User({
      email: email.toLowerCase(),
      password,
      firstName,
      lastName,
      role,
      status: 'active',
    });

    await user.save();

    req.logger.info(`Created new user: ${user.email}`);

    res.status(201).json({
      message: 'User created successfully',
      user: {
        id: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    req.logger.error('Error creating user:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to create user',
    });
  }
});

/**
 * GET /api/users/:id
 * Get a specific user
 */
router.get('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const User = req.tenantDb.models.User;
    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({
        error: 'Not found',
        message: 'User not found',
      });
    }

    res.json({ user });
  } catch (error) {
    req.logger.error('Error getting user:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to get user',
    });
  }
});

/**
 * PUT /api/users/:id
 * Update a user
 */
router.put('/:id', authorize('admin'), async (req, res) => {
  try {
    const { firstName, lastName, role, status } = req.body;
    const User = req.tenantDb.models.User;

    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({
        error: 'Not found',
        message: 'User not found',
      });
    }

    // Update allowed fields
    if (firstName) user.firstName = firstName;
    if (lastName) user.lastName = lastName;
    if (role) user.role = role;
    if (status) user.status = status;

    await user.save();

    req.logger.info(`Updated user: ${user.email}`);

    res.json({
      message: 'User updated successfully',
      user: {
        id: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    req.logger.error('Error updating user:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to update user',
    });
  }
});

/**
 * DELETE /api/users/:id
 * Delete a user
 */
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const User = req.tenantDb.models.User;

    // Prevent deleting yourself
    if (req.params.id === req.userId) {
      return res.status(400).json({
        error: 'Bad request',
        message: 'Cannot delete your own account',
      });
    }

    const user = await User.findByIdAndDelete(req.params.id);

    if (!user) {
      return res.status(404).json({
        error: 'Not found',
        message: 'User not found',
      });
    }

    req.logger.info(`Deleted user: ${user.email}`);

    res.json({
      message: 'User deleted successfully',
    });
  } catch (error) {
    req.logger.error('Error deleting user:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to delete user',
    });
  }
});

module.exports = router;
