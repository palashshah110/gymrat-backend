# Multi-Tenant Node.js Backend

A production-ready database-per-tenant multi-tenant architecture with automatic tenant detection from JWT tokens.

## Features

- **Database-per-tenant isolation**: Each tenant gets their own MongoDB database
- **Automatic tenant detection**: Tenant context extracted from JWT tokens
- **Tenant-aware caching**: Redis with key namespacing per tenant
- **Tenant-aware file uploads**: Isolated file storage per tenant
- **Tenant-scoped logging**: All logs include tenantId
- **Role-based access control**: Admin, Manager, User roles
- **Plan-based limits**: User, product, and storage limits per plan

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                       API Request                           │
│                    (with JWT token)                         │
└─────────────────────────┬───────────────────────────────────┘
                          │
                          ▼
┌─────────────────────────────────────────────────────────────┐
│                  Auth Middleware                            │
│  1. Extract JWT from Authorization header                   │
│  2. Verify token & extract tenantId                         │
│  3. Load tenant DB connection                               │
│  4. Attach tenant context to request                        │
└─────────────────────────┬───────────────────────────────────┘
                          │
          ┌───────────────┼───────────────┐
          │               │               │
          ▼               ▼               ▼
    ┌──────────┐   ┌──────────┐   ┌──────────┐
    │ Master   │   │ Tenant A │   │ Tenant B │
    │ Database │   │ Database │   │ Database │
    │(registry)│   │          │   │          │
    └──────────┘   └──────────┘   └──────────┘
```

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env with your configuration
```

### 3. Start MongoDB and Redis

```bash
# Using Docker
docker run -d -p 27017:27017 mongo
docker run -d -p 6379:6379 redis
```

### 4. Start the server

```bash
# Development
npm run dev

# Production
npm start
```

## API Documentation

### Tenant Onboarding

#### Create New Tenant
```http
POST /api/tenants/onboard
Content-Type: application/json

{
  "name": "Acme Corp",
  "slug": "acme-corp",
  "contactEmail": "admin@acme.com",
  "plan": "basic",
  "adminUser": {
    "email": "admin@acme.com",
    "password": "securepassword123",
    "firstName": "John",
    "lastName": "Doe"
  }
}
```

Response:
```json
{
  "message": "Tenant created successfully",
  "tenant": {
    "id": "...",
    "name": "Acme Corp",
    "slug": "acme-corp",
    "status": "active",
    "plan": "basic",
    "settings": { "maxUsers": 25, "maxProducts": 500, "maxStorageMB": 500 }
  },
  "adminUser": {
    "id": "...",
    "email": "admin@acme.com",
    "firstName": "John",
    "lastName": "Doe",
    "role": "admin"
  },
  "token": "eyJhbGc..."
}
```

#### Check Slug Availability
```http
GET /api/tenants/:slug/exists
```

### Authentication

#### Login
```http
POST /api/auth/login
Content-Type: application/json

{
  "tenantSlug": "acme-corp",
  "email": "admin@acme.com",
  "password": "securepassword123"
}
```

Alternative: Pass tenant slug via header:
```http
POST /api/auth/login
Content-Type: application/json
X-Tenant-Slug: acme-corp

{
  "email": "admin@acme.com",
  "password": "securepassword123"
}
```

#### Get Current User
```http
GET /api/auth/me
Authorization: Bearer <token>
```

#### Change Password
```http
POST /api/auth/change-password
Authorization: Bearer <token>
Content-Type: application/json

{
  "currentPassword": "oldpassword",
  "newPassword": "newpassword123"
}
```

### Users (Tenant-scoped)

All user endpoints require authentication.

#### List Users (Admin/Manager only)
```http
GET /api/users?page=1&limit=20&status=active&role=user
Authorization: Bearer <token>
```

#### Create User (Admin only)
```http
POST /api/users
Authorization: Bearer <token>
Content-Type: application/json

{
  "email": "user@acme.com",
  "password": "password123",
  "firstName": "Jane",
  "lastName": "Smith",
  "role": "user"
}
```

#### Get/Update/Delete User
```http
GET /api/users/:id
PUT /api/users/:id
DELETE /api/users/:id
Authorization: Bearer <token>
```

### Products (CRUD Example)

All product endpoints require authentication.

#### List Products
```http
GET /api/products?page=1&limit=20&category=Electronics&status=active&search=laptop
Authorization: Bearer <token>
```

#### Create Product (Admin/Manager only)
```http
POST /api/products
Authorization: Bearer <token>
Content-Type: application/json

{
  "name": "Laptop Pro",
  "description": "High-performance laptop",
  "sku": "LAPTOP-001",
  "price": 1299.99,
  "currency": "USD",
  "category": "Electronics",
  "quantity": 50
}
```

#### Get/Update/Delete Product
```http
GET /api/products/:id
PUT /api/products/:id
DELETE /api/products/:id
Authorization: Bearer <token>
```

#### Get Product Statistics
```http
GET /api/products/stats/summary
Authorization: Bearer <token>
```

### File Uploads (Tenant-isolated)

#### Upload Images
```http
POST /api/uploads/images
Authorization: Bearer <token>
Content-Type: multipart/form-data

images: [file1, file2, ...]
```

#### Upload Documents (Admin/Manager only)
```http
POST /api/uploads/documents
Authorization: Bearer <token>
Content-Type: multipart/form-data

documents: [file1, file2, ...]
```

#### Upload Single File
```http
POST /api/uploads/files
Authorization: Bearer <token>
Content-Type: multipart/form-data

file: <file>
```

#### List Files
```http
GET /api/uploads/list/:folder  # folder: images, documents, files
Authorization: Bearer <token>
```

#### Delete File
```http
DELETE /api/uploads/:folder/:filename
Authorization: Bearer <token>
```

#### Get Storage Usage
```http
GET /api/uploads/storage
Authorization: Bearer <token>
```

## Tenant Isolation

### Database Isolation
Each tenant gets a separate MongoDB database named `tenant_{tenantId}`. The connection pool manages connections efficiently.

### Cache Isolation
Redis keys are namespaced: `tenant:{tenantId}:{key}`

### File Isolation
Files are stored in: `uploads/tenant_{tenantId}/{folder}/{filename}`

### Log Isolation
All log entries include `tenantId` for filtering and analysis.

## Plans and Limits

| Plan       | Max Users | Max Products | Max Storage |
|------------|-----------|--------------|-------------|
| Free       | 5         | 50           | 50 MB       |
| Basic      | 25        | 500          | 500 MB      |
| Premium    | 100       | 5,000        | 2 GB        |
| Enterprise | Unlimited | Unlimited    | 10 GB       |

## Environment Variables

| Variable         | Description                      | Default                           |
|------------------|----------------------------------|-----------------------------------|
| NODE_ENV         | Environment (development/production) | development                    |
| PORT             | Server port                      | 3000                              |
| MASTER_DB_URI    | Master database connection       | mongodb://localhost:27017/master_db |
| MONGO_BASE_URI   | Base URI for tenant databases    | mongodb://localhost:27017         |
| JWT_SECRET       | Secret for JWT signing           | (required in production)          |
| JWT_EXPIRES_IN   | Token expiration                 | 24h                               |
| REDIS_HOST       | Redis host                       | localhost                         |
| REDIS_PORT       | Redis port                       | 6379                              |
| REDIS_PASSWORD   | Redis password (optional)        | -                                 |
| UPLOAD_BASE_PATH | Base path for uploads            | ./uploads                         |
| MAX_FILE_SIZE    | Max upload size in bytes         | 5242880 (5MB)                     |
| LOG_LEVEL        | Logging level                    | info                              |

## Project Structure

```
src/
├── config/
│   └── index.js           # Environment configuration
├── middleware/
│   ├── auth.js            # JWT auth & tenant detection
│   └── errorHandler.js    # Global error handling
├── models/
│   ├── schemas/
│   │   ├── tenantSchema.js
│   │   ├── userSchema.js
│   │   └── productSchema.js
│   └── tenant.js          # Tenant model factory
├── routes/
│   ├── tenant.js          # Tenant onboarding
│   ├── auth.js            # Authentication
│   ├── users.js           # User management
│   ├── products.js        # Products CRUD
│   └── uploads.js         # File uploads
├── services/
│   ├── tenantDbManager.js # Database connection pool
│   ├── tenantService.js   # Tenant operations
│   ├── cacheService.js    # Redis caching
│   └── uploadService.js   # File upload handling
├── utils/
│   └── logger.js          # Tenant-aware logging
└── index.js               # Application entry point
```
