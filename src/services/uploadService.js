const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const config = require('../config');
const { logger } = require('../utils/logger');

/**
 * Ensure directory exists
 */
function ensureDirectoryExists(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * Get tenant-specific upload directory
 */
function getTenantUploadPath(tenantId, subFolder = '') {
  const basePath = path.resolve(config.upload.basePath);
  const tenantPath = path.join(basePath, `tenant_${tenantId}`, subFolder);
  ensureDirectoryExists(tenantPath);
  return tenantPath;
}

/**
 * Create multer storage for tenant-aware uploads
 */
function createTenantStorage(subFolder = 'files') {
  return multer.diskStorage({
    destination: (req, file, cb) => {
      if (!req.tenantId) {
        return cb(new Error('Tenant ID not found in request'), null);
      }

      const uploadPath = getTenantUploadPath(req.tenantId, subFolder);
      cb(null, uploadPath);
    },
    filename: (req, file, cb) => {
      const uniqueId = uuidv4();
      const ext = path.extname(file.originalname);
      const sanitizedName = file.originalname
        .replace(ext, '')
        .replace(/[^a-zA-Z0-9-_]/g, '_')
        .substring(0, 50);
      const filename = `${Date.now()}-${uniqueId}-${sanitizedName}${ext}`;
      cb(null, filename);
    },
  });
}

/**
 * File filter for allowed types
 */
function createFileFilter(allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf']) {
  return (req, file, cb) => {
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`File type not allowed. Allowed types: ${allowedTypes.join(', ')}`), false);
    }
  };
}

/**
 * Create configured multer upload middleware
 */
function createUploadMiddleware(options = {}) {
  const {
    subFolder = 'files',
    maxSize = config.upload.maxFileSize,
    allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf'],
    maxFiles = 5,
  } = options;

  return multer({
    storage: createTenantStorage(subFolder),
    limits: {
      fileSize: maxSize,
      files: maxFiles,
    },
    fileFilter: createFileFilter(allowedTypes),
  });
}

/**
 * Get file info with tenant-relative path
 */
function getFileInfo(file, tenantId) {
  const relativePath = `/uploads/tenant_${tenantId}/${path.basename(path.dirname(file.path))}/${file.filename}`;

  return {
    filename: file.filename,
    originalName: file.originalname,
    mimetype: file.mimetype,
    size: file.size,
    path: relativePath,
    url: relativePath, // In production, this would be a full URL
  };
}

/**
 * Delete a file
 */
async function deleteFile(tenantId, filePath) {
  try {
    const basePath = path.resolve(config.upload.basePath);
    const fullPath = path.join(basePath, `tenant_${tenantId}`, filePath);

    // Security check: ensure path is within tenant directory
    const tenantBasePath = path.join(basePath, `tenant_${tenantId}`);
    const resolvedPath = path.resolve(fullPath);

    if (!resolvedPath.startsWith(tenantBasePath)) {
      throw new Error('Invalid file path');
    }

    if (fs.existsSync(resolvedPath)) {
      fs.unlinkSync(resolvedPath);
      logger.info(`Deleted file: ${resolvedPath}`, { tenantId });
      return true;
    }

    return false;
  } catch (error) {
    logger.error('Error deleting file:', { error: error.message, tenantId, filePath });
    throw error;
  }
}

/**
 * List files in a tenant directory
 */
function listTenantFiles(tenantId, subFolder = 'files') {
  try {
    const dirPath = getTenantUploadPath(tenantId, subFolder);

    if (!fs.existsSync(dirPath)) {
      return [];
    }

    const files = fs.readdirSync(dirPath);

    return files.map((filename) => {
      const filePath = path.join(dirPath, filename);
      const stats = fs.statSync(filePath);

      return {
        filename,
        size: stats.size,
        createdAt: stats.birthtime,
        modifiedAt: stats.mtime,
        path: `/uploads/tenant_${tenantId}/${subFolder}/${filename}`,
      };
    });
  } catch (error) {
    logger.error('Error listing files:', { error: error.message, tenantId, subFolder });
    return [];
  }
}

/**
 * Get storage usage for a tenant
 */
function getTenantStorageUsage(tenantId) {
  try {
    const basePath = path.resolve(config.upload.basePath);
    const tenantPath = path.join(basePath, `tenant_${tenantId}`);

    if (!fs.existsSync(tenantPath)) {
      return { bytes: 0, mb: 0 };
    }

    let totalSize = 0;

    function calculateDirSize(dirPath) {
      const files = fs.readdirSync(dirPath);

      for (const file of files) {
        const filePath = path.join(dirPath, file);
        const stats = fs.statSync(filePath);

        if (stats.isDirectory()) {
          calculateDirSize(filePath);
        } else {
          totalSize += stats.size;
        }
      }
    }

    calculateDirSize(tenantPath);

    return {
      bytes: totalSize,
      mb: Math.round((totalSize / (1024 * 1024)) * 100) / 100,
    };
  } catch (error) {
    logger.error('Error calculating storage usage:', { error: error.message, tenantId });
    return { bytes: 0, mb: 0 };
  }
}

module.exports = {
  createUploadMiddleware,
  getFileInfo,
  deleteFile,
  listTenantFiles,
  getTenantStorageUsage,
  getTenantUploadPath,
  ensureDirectoryExists,
};
