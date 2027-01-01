export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'Restora Platform API',
    version: '0.1.0',
    description:
      'Multi-tenant, multi-branch restaurant management platform REST API with strict backend tenant/branch isolation and single-branch financial privacy.',
  },
  servers: [{ url: '/api/v1', description: 'API v1' }],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ApiError: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'FORBIDDEN' },
              message: { type: 'string' },
              details: { type: 'object' },
              requestId: { type: 'string' },
            },
          },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        summary: 'API & Database readiness probe',
        tags: ['System'],
        responses: { '200': { description: 'Healthy' } },
      },
    },
    '/auth/login': {
      post: {
        summary: 'Authenticate staff, owner, or Super Admin',
        tags: ['Auth'],
        responses: {
          '200': { description: 'Authenticated with access token & capabilities' },
          '401': { description: 'Invalid credentials' },
          '423': { description: 'Account temporarily locked' },
        },
      },
    },
    '/auth/refresh': {
      post: {
        summary: 'Rotate refresh token (detects reuse attacks)',
        tags: ['Auth'],
        responses: {
          '200': { description: 'Token rotated' },
          '401': { description: 'Invalid/revoked session' },
        },
      },
    },
    '/auth/logout': {
      post: {
        summary: 'Revoke active session or all devices',
        tags: ['Auth'],
        responses: { '200': { description: 'Logged out' } },
      },
    },
    '/auth/password-reset/request': {
      post: {
        summary: 'Create expiring single-use SHA-256 password reset token',
        tags: ['Auth'],
        responses: { '202': { description: 'Generic accepted acknowledgement' } },
      },
    },
    '/auth/password-reset/confirm': {
      post: {
        summary: 'Reset password with token and revoke active sessions',
        tags: ['Auth'],
        responses: { '200': { description: 'Password updated' } },
      },
    },
    '/auth/me': {
      get: {
        summary: 'Get user profile, assignments, grants, and permission manifest',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Capability manifest' } },
      },
    },
    '/auth/profile': {
      patch: {
        summary: 'Update authenticated user profile',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Profile updated' } },
      },
    },
    '/auth/change-password': {
      post: {
        summary: 'Change current password and revoke other active sessions',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Password changed' } },
      },
    },
    '/auth/sessions': {
      get: {
        summary: 'List active login sessions for current user',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Session list' } },
      },
    },
    '/rbac/roles': {
      get: {
        summary: 'List system roles and permissions matrix',
        tags: ['RBAC'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Roles with mapped permissions' } },
      },
    },
    '/notifications': {
      get: {
        summary: 'List user notifications',
        tags: ['Notifications'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Paginated notifications' } },
      },
    },
    '/notifications/devices': {
      put: {
        summary: "Register this phone's Firebase token for push notifications",
        tags: ['Notifications'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Device registered' } },
      },
    },
    '/platform/dashboard': {
      get: {
        summary: 'Super Admin operational dashboard metrics (non-financial)',
        tags: ['Platform'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Operational dashboard summary' } },
      },
    },
    '/platform/owners': {
      get: {
        summary: 'List branch owners across restaurants (Super Admin)',
        tags: ['Platform'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Owner account list' } },
      },
    },
    '/platform/restaurants': {
      get: {
        summary: 'List restaurants (Super Admin, non-financial)',
        tags: ['Platform'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Restaurant list' } },
      },
      post: {
        summary: 'Create a restaurant (Super Admin)',
        tags: ['Platform'],
        security: [{ BearerAuth: [] }],
        responses: { '201': { description: 'Restaurant created' } },
      },
    },
    '/platform/backups': {
      get: {
        summary: 'List platform backup jobs (Super Admin)',
        tags: ['Platform'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Backup job list' } },
      },
      post: {
        summary: 'Queue a platform backup job (Super Admin)',
        tags: ['Platform'],
        security: [{ BearerAuth: [] }],
        responses: { '201': { description: 'Backup job queued' } },
      },
    },
    '/restaurants/{restaurantId}/branches': {
      get: {
        summary: 'List authorized branches inside restaurant',
        tags: ['Branches'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Authorized branches' } },
      },
      post: {
        summary: 'Dynamically create a new branch',
        tags: ['Branches'],
        security: [{ BearerAuth: [] }],
        responses: { '201': { description: 'Branch created' } },
      },
    },
    '/restaurants/{restaurantId}/financials/consolidated': {
      get: {
        summary: 'Explicitly prohibited consolidated financial endpoint (returns 403)',
        tags: ['Financials'],
        security: [{ BearerAuth: [] }],
        responses: { '403': { description: 'CONSOLIDATED_FINANCIALS_PROHIBITED' } },
      },
    },
    '/restaurants/{restaurantId}/branches/{branchId}/cross-branch-grants': {
      post: {
        summary: 'Issue view-only non-financial cross-branch grant',
        tags: ['Grants'],
        security: [{ BearerAuth: [] }],
        responses: { '201': { description: 'Grant created' } },
      },
    },
    '/restaurants/{restaurantId}/branches/{branchId}/customers': {
      get: {
        summary: 'List customers of a single branch (search by name or phone)',
        tags: ['Customers'],
        security: [{ BearerAuth: [] }],
        responses: {
          '200': { description: 'Paginated branch customers' },
          '403': { description: 'No customer access for this branch' },
        },
      },
    },
    '/restaurants/{restaurantId}/branches/{branchId}/menu': {
      get: {
        summary: 'Menu of a single branch (shared items and its own)',
        tags: ['Menu'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Branch menu items' } },
      },
      post: {
        summary: 'Add an item sold only by this branch',
        tags: ['Menu'],
        security: [{ BearerAuth: [] }],
        responses: {
          '201': { description: 'Item added' },
          '409': { description: 'Name already on this branch menu' },
        },
      },
    },
    '/restaurants/{restaurantId}/branches/{branchId}/menu/{menuItemId}': {
      patch: {
        summary: 'Edit, reprice, hide or show an item for this branch only',
        tags: ['Menu'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Item saved' } },
      },
      delete: {
        summary: 'Remove an item from this branch menu only',
        tags: ['Menu'],
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Item removed' } },
      },
    },
    '/restaurants/{restaurantId}/branches/{branchId}/sales-target': {
      put: {
        summary: 'Set the monthly revenue target of a single branch',
        tags: ['Financials'],
        security: [{ BearerAuth: [] }],
        responses: {
          '200': { description: 'Target saved for the month' },
          '403': { description: 'No financial access for this branch' },
        },
      },
    },
    '/restaurants/{restaurantId}/branches/{branchId}/financial-grants': {
      post: {
        summary: 'Branch owner issues explicit branch financial grant',
        tags: ['Grants'],
        security: [{ BearerAuth: [] }],
        responses: { '201': { description: 'Financial grant created' } },
      },
    },
    '/restaurants/{restaurantId}/branches/{branchId}/daily-sales-closes': {
      get: {
        summary: 'Read single-branch daily sales closes (financial permission enforced)',
        tags: ['Financials'],
        security: [{ BearerAuth: [] }],
        responses: {
          '200': { description: 'Daily sales close entries' },
          '403': { description: 'Financial privacy denied' },
        },
      },
      post: {
        summary: 'Close daily sales for single branch',
        tags: ['Financials'],
        security: [{ BearerAuth: [] }],
        responses: { '201': { description: 'Daily sales closed' } },
      },
    },
  },
} as const;
