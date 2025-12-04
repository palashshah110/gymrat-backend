const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const {
  createUploadMiddleware,
  getFileInfo,
  deleteFile,
  listTenantFiles,
  getTenantStorageUsage,
} = require('../services/uploadService');

// All routes require authentication
router.use(authenticate);

// Create upload middlewares for different file types
const imageUpload = createUploadMiddleware({
  subFolder: 'images',
  allowedTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
  maxFiles: 10,
});

const documentUpload = createUploadMiddleware({
  subFolder: 'documents',
  allowedTypes: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  maxFiles: 5,
});

const generalUpload = createUploadMiddleware({
  subFolder: 'files',
  allowedTypes: ['image/jpeg', 'image/png', 'image/gif', 'application/pdf', 'text/csv'],
  maxFiles: 5,
});

/**
 * POST /api/uploads/images
 * Upload images (for products, etc.)
 */
router.post('/images', imageUpload.array('images', 10), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        error: 'No files uploaded',
        message: 'Please select files to upload',
      });
    }

    // Check storage limit
    const usage = getTenantStorageUsage(req.tenantId);
    const maxStorageMB = req.tenant.settings.maxStorageMB;

    if (maxStorageMB !== -1 && usage.mb >= maxStorageMB) {
      return res.status(403).json({
        error: 'Storage limit reached',
        message: `Maximum storage (${maxStorageMB}MB) reached for your plan. Please upgrade.`,
      });
    }

    const files = req.files.map((file) => getFileInfo(file, req.tenantId));

    req.logger.info(`Uploaded ${files.length} images`);

    res.status(201).json({
      message: 'Images uploaded successfully',
      files,
    });
  } catch (error) {
    req.logger.error('Error uploading images:', { error: error.message });
    res.status(500).json({
      error: 'Upload failed',
      message: error.message,
    });
  }
});

/**
 * POST /api/uploads/documents
 * Upload documents
 */
router.post('/documents', authorize('admin', 'manager'), documentUpload.array('documents', 5), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        error: 'No files uploaded',
        message: 'Please select files to upload',
      });
    }

    const files = req.files.map((file) => getFileInfo(file, req.tenantId));

    req.logger.info(`Uploaded ${files.length} documents`);

    res.status(201).json({
      message: 'Documents uploaded successfully',
      files,
    });
  } catch (error) {
    req.logger.error('Error uploading documents:', { error: error.message });
    res.status(500).json({
      error: 'Upload failed',
      message: error.message,
    });
  }
});

/**
 * POST /api/uploads/files
 * Upload general files
 */
router.post('/files', generalUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: 'No file uploaded',
        message: 'Please select a file to upload',
      });
    }

    const fileInfo = getFileInfo(req.file, req.tenantId);

    req.logger.info(`Uploaded file: ${fileInfo.filename}`);

    res.status(201).json({
      message: 'File uploaded successfully',
      file: fileInfo,
    });
  } catch (error) {
    req.logger.error('Error uploading file:', { error: error.message });
    res.status(500).json({
      error: 'Upload failed',
      message: error.message,
    });
  }
});

/**
 * GET /api/uploads/list/:folder
 * List files in a folder
 */
router.get('/list/:folder', async (req, res) => {
  try {
    const { folder } = req.params;
    const allowedFolders = ['images', 'documents', 'files'];

    if (!allowedFolders.includes(folder)) {
      return res.status(400).json({
        error: 'Invalid folder',
        message: `Allowed folders: ${allowedFolders.join(', ')}`,
      });
    }

    const files = listTenantFiles(req.tenantId, folder);

    res.json({
      folder,
      files,
      count: files.length,
    });
  } catch (error) {
    req.logger.error('Error listing files:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to list files',
    });
  }
});

/**
 * DELETE /api/uploads/:folder/:filename
 * Delete a file
 */
router.delete('/:folder/:filename', authorize('admin', 'manager'), async (req, res) => {
  try {
    const { folder, filename } = req.params;
    const allowedFolders = ['images', 'documents', 'files'];

    if (!allowedFolders.includes(folder)) {
      return res.status(400).json({
        error: 'Invalid folder',
        message: `Allowed folders: ${allowedFolders.join(', ')}`,
      });
    }

    const filePath = `${folder}/${filename}`;
    const deleted = await deleteFile(req.tenantId, filePath);

    if (!deleted) {
      return res.status(404).json({
        error: 'Not found',
        message: 'File not found',
      });
    }

    req.logger.info(`Deleted file: ${filename}`);

    res.json({
      message: 'File deleted successfully',
    });
  } catch (error) {
    req.logger.error('Error deleting file:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to delete file',
    });
  }
});

/**
 * GET /api/uploads/storage
 * Get storage usage for tenant
 */
router.get('/storage', async (req, res) => {
  try {
    const usage = getTenantStorageUsage(req.tenantId);
    const maxStorageMB = req.tenant.settings.maxStorageMB;

    res.json({
      usage: {
        bytes: usage.bytes,
        mb: usage.mb,
      },
      limit: {
        mb: maxStorageMB === -1 ? 'unlimited' : maxStorageMB,
      },
      remaining: {
        mb: maxStorageMB === -1 ? 'unlimited' : Math.max(0, maxStorageMB - usage.mb),
      },
      percentUsed: maxStorageMB === -1 ? 0 : Math.round((usage.mb / maxStorageMB) * 100),
    });
  } catch (error) {
    req.logger.error('Error getting storage usage:', { error: error.message });
    res.status(500).json({
      error: 'Server error',
      message: 'Failed to get storage usage',
    });
  }
});

// Error handling middleware for multer errors
router.use((error, req, res, next) => {
  if (error.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({
      error: 'File too large',
      message: `Maximum file size is ${Math.round(error.limit / (1024 * 1024))}MB`,
    });
  }

  if (error.code === 'LIMIT_FILE_COUNT') {
    return res.status(400).json({
      error: 'Too many files',
      message: 'Maximum number of files exceeded',
    });
  }

  if (error.message && error.message.includes('File type not allowed')) {
    return res.status(400).json({
      error: 'Invalid file type',
      message: error.message,
    });
  }

  next(error);
});

module.exports = router;
