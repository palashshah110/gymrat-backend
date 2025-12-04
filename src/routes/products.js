const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const { getCacheService } = require('../services/cacheService');
const productSchema = require('../models/schemas/productSchema');

// All routes require authentication
router.use(authenticate);

/**
 * GET /api/products
 * List all products with pagination and filtering
 */
router.get('/', async (req, res) => {
  try {
    const { page = 1, limit = 20, category, status, search } = req.query;
    const cache = getCacheService();

    // Try to get from cache
    const cacheKey = `products:list:${page}:${limit}:${category || ''}:${status || ''}:${search || ''}`;
    const cachedResult = await cache.get(req.tenantId, cacheKey);

    if (cachedResult) {
      req.logger.debug('Products list served from cache');
      return res.json(JSON.parse(cachedResult));
    }

    const Product = req.tenantDb.models.Product;
    const query = {};

    if (category) query.category = category;
    if (status) query.status = status;
    if (search) {
      query.$text = { $search: search };
    }

    const [products, total] = await Promise.all([
      Product.find(query)
        .sort({ createdAt: -1 })
        .skip((parseInt(page) - 1) * parseInt(limit))
        .limit(parseInt(limit))
        .populate('createdBy', 'firstName lastName email')
        .lean(),
      Product.countDocuments(query),
    ]);

    const result = {
      products,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit)),
      },
    };

    // Cache for 5 minutes
    await cache.set(req.tenantId, cacheKey, JSON.stringify(result), 300);

    req.logger.info(`Listed ${products.length} products`);
    res.json(result);
  } catch (error) {
    req.logger.error('Error listing products:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to list products',
    });
  }
});

/**
 * POST /api/products
 * Create a new product
 */
router.post('/', authorize('admin', 'manager'), async (req, res) => {
  try {
    const { name, description, sku, price, currency, category, quantity, status } = req.body;

    if (!name || !sku || price === undefined) {
      return res.status(400).json({
        error: 'Validation error',
        message: 'name, sku, and price are required',
      });
    }

    // Check product limit based on tenant plan
    const Product = req.tenantDb.models.Product;
    const currentProductCount = await Product.countDocuments();
    const maxProducts = req.tenant.settings.maxProducts;

    if (maxProducts !== -1 && currentProductCount >= maxProducts) {
      return res.status(403).json({
        error: 'Limit reached',
        message: `Maximum products (${maxProducts}) reached for your plan. Please upgrade.`,
      });
    }

    // Check if SKU already exists
    const existingSku = await Product.findOne({ sku: sku.toUpperCase() });
    if (existingSku) {
      return res.status(409).json({
        error: 'Conflict',
        message: 'Product with this SKU already exists',
      });
    }

    const product = new Product({
      name,
      description,
      sku: sku.toUpperCase(),
      price,
      currency: currency || 'USD',
      category,
      quantity: quantity || 0,
      status: status || 'active',
      createdBy: req.userId,
    });

    await product.save();

    // Invalidate product list cache
    const cache = getCacheService();
    await cache.deletePattern(req.tenantId, 'products:list:*');

    req.logger.info(`Created product: ${product.name} (${product.sku})`);

    res.status(201).json({
      message: 'Product created successfully',
      product,
    });
  } catch (error) {
    req.logger.error('Error creating product:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to create product',
    });
  }
});

/**
 * GET /api/products/:id
 * Get a specific product
 */
router.get('/:id', async (req, res) => {
  try {
    const cache = getCacheService();
    const cacheKey = `products:${req.params.id}`;

    // Try cache first
    const cachedProduct = await cache.get(req.tenantId, cacheKey);
    if (cachedProduct) {
      req.logger.debug(`Product ${req.params.id} served from cache`);
      return res.json({ product: JSON.parse(cachedProduct) });
    }

    const Product = req.tenantDb.models.Product;
    const product = await Product.findById(req.params.id)
      .populate('createdBy', 'firstName lastName email')
      .lean();

    if (!product) {
      return res.status(404).json({
        error: 'Not found',
        message: 'Product not found',
      });
    }

    // Cache for 10 minutes
    await cache.set(req.tenantId, cacheKey, JSON.stringify(product), 600);

    res.json({ product });
  } catch (error) {
    req.logger.error('Error getting product:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to get product',
    });
  }
});

/**
 * PUT /api/products/:id
 * Update a product
 */
router.put('/:id', authorize('admin', 'manager'), async (req, res) => {
  try {
    const { name, description, price, currency, category, quantity, status, images } = req.body;
    const Product = req.tenantDb.models.Product;

    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        error: 'Not found',
        message: 'Product not found',
      });
    }

    // Update fields
    if (name) product.name = name;
    if (description !== undefined) product.description = description;
    if (price !== undefined) product.price = price;
    if (currency) product.currency = currency;
    if (category !== undefined) product.category = category;
    if (quantity !== undefined) product.quantity = quantity;
    if (status) product.status = status;
    if (images) product.images = images;

    await product.save();

    // Invalidate cache
    const cache = getCacheService();
    await Promise.all([
      cache.delete(req.tenantId, `products:${req.params.id}`),
      cache.deletePattern(req.tenantId, 'products:list:*'),
    ]);

    req.logger.info(`Updated product: ${product.name} (${product.sku})`);

    res.json({
      message: 'Product updated successfully',
      product,
    });
  } catch (error) {
    req.logger.error('Error updating product:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to update product',
    });
  }
});

/**
 * DELETE /api/products/:id
 * Delete a product
 */
router.delete('/:id', authorize('admin'), async (req, res) => {
  try {
    const Product = req.tenantDb.models.Product;
    const product = await Product.findByIdAndDelete(req.params.id);

    if (!product) {
      return res.status(404).json({
        error: 'Not found',
        message: 'Product not found',
      });
    }

    // Invalidate cache
    const cache = getCacheService();
    await Promise.all([
      cache.delete(req.tenantId, `products:${req.params.id}`),
      cache.deletePattern(req.tenantId, 'products:list:*'),
    ]);

    req.logger.info(`Deleted product: ${product.name} (${product.sku})`);

    res.json({
      message: 'Product deleted successfully',
    });
  } catch (error) {
    req.logger.error('Error deleting product:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to delete product',
    });
  }
});

/**
 * GET /api/products/stats/summary
 * Get product statistics
 */
router.get('/stats/summary', authorize('admin', 'manager'), async (req, res) => {
  try {
    const cache = getCacheService();
    const cacheKey = 'products:stats:summary';

    const cachedStats = await cache.get(req.tenantId, cacheKey);
    if (cachedStats) {
      return res.json(JSON.parse(cachedStats));
    }

    const Product = req.tenantDb.models.Product;

    const [totalProducts, activeProducts, totalValue, categoryStats] = await Promise.all([
      Product.countDocuments(),
      Product.countDocuments({ status: 'active' }),
      Product.aggregate([
        { $match: { status: 'active' } },
        { $group: { _id: null, total: { $sum: { $multiply: ['$price', '$quantity'] } } } },
      ]),
      Product.aggregate([
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
    ]);

    const stats = {
      totalProducts,
      activeProducts,
      totalInventoryValue: totalValue[0]?.total || 0,
      productsByCategory: categoryStats,
      limits: {
        maxProducts: req.tenant.settings.maxProducts,
        used: totalProducts,
        remaining: req.tenant.settings.maxProducts === -1 ? 'unlimited' : req.tenant.settings.maxProducts - totalProducts,
      },
    };

    // Cache for 5 minutes
    await cache.set(req.tenantId, cacheKey, JSON.stringify(stats), 300);

    res.json(stats);
  } catch (error) {
    req.logger.error('Error getting product stats:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to get product statistics',
    });
  }
});

module.exports = router;
