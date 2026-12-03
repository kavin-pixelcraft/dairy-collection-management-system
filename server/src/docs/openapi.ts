export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Dairy Collection Management System API',
    version: '1.0.0',
    description:
      'RESTful API for managing dairy farmers, daily milk collections, Fat/SNF integer-paise pricing, ' +
      'ledger payments & reversals, and operational analytics.',
  },
  servers: [
    {
      url: '/api/v1',
      description: 'API v1 Base Path',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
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
          message: { type: 'string' },
          code: { type: 'string' },
          errors: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                field: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
        },
      },
      SanitizedUser: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          dairyId: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          role: { type: 'string', enum: ['admin', 'operator'] },
          isActive: { type: 'boolean' },
          lastLoginAt: { type: 'string', format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      HealthResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string', example: 'Service is healthy' },
          data: {
            type: 'object',
            properties: {
              status: { type: 'string', example: 'ok' },
              database: { type: 'string', example: 'connected' },
              uptimeSeconds: { type: 'number', example: 12.34 },
              timestamp: { type: 'string', format: 'date-time' },
            },
          },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'API & MongoDB health check',
        responses: {
          '200': {
            description: 'Healthy service response',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/HealthResponse' },
              },
            },
          },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'Authenticate user and issue access JWT + httpOnly refresh cookie',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Logged in successfully' },
          '401': { description: 'Invalid credentials' },
          '403': { description: 'Account deactivated' },
          '429': { description: 'Too many login attempts' },
        },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Authentication'],
        summary: 'Rotate refresh cookie and issue new access token',
        responses: {
          '200': { description: 'Session refreshed' },
          '401': { description: 'Missing, expired, or reused refresh token' },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Authentication'],
        summary: 'Revoke current session immediately and clear refresh cookie',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Logged out successfully' },
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Authentication'],
        summary: 'Get authenticated user profile',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Current user profile' },
          '401': { description: 'Unauthorized or session revoked' },
        },
      },
    },
    '/auth/change-password': {
      patch: {
        tags: ['Authentication'],
        summary: 'Change current user password and revoke all active sessions',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['currentPassword', 'newPassword'],
                properties: {
                  currentPassword: { type: 'string' },
                  newPassword: { type: 'string', minLength: 12 },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Password updated and sessions revoked' },
          '401': { description: 'Incorrect current password' },
        },
      },
    },
    '/auth/profile': {
      patch: {
        tags: ['Authentication'],
        summary: 'Update signed-in Admin name or email without invalidating active sessions (Admin only)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', minLength: 2, maxLength: 100 },
                  email: { type: 'string', format: 'email' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Admin profile updated' },
          '400': { description: 'Validation error' },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Admin role required' },
          '409': { description: 'Email already in use within dairy' },
        },
      },
    },
    '/auth/users': {
      get: {
        tags: ['User Management (Admin)'],
        summary: 'List all users in the dairy business',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'List of users' },
          '403': { description: 'Admin role required' },
        },
      },
      post: {
        tags: ['User Management (Admin)'],
        summary: 'Create a new operator or admin account',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', minLength: 12 },
                  role: { type: 'string', enum: ['admin', 'operator'], default: 'operator' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'User created' },
          '403': { description: 'Admin role required' },
          '409': { description: 'Email already exists' },
        },
      },
    },
    '/auth/users/{id}/status': {
      patch: {
        tags: ['User Management (Admin)'],
        summary: 'Activate or deactivate a user account',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['isActive'],
                properties: {
                  isActive: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'User status updated' },
          '403': { description: 'Admin role required' },
          '422': { description: 'Cannot deactivate own account' },
        },
      },
    },
    '/dashboard/summary': {
      get: {
        tags: ['Dashboard'],
        summary: 'Get real database-aggregated KPIs, trends, and recent collections',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Dashboard summary retrieved' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/farmers': {
      get: {
        tags: ['Farmers'],
        summary: 'List farmers with pagination, search, status, and milkType filters',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Paginated list of farmers' },
          '401': { description: 'Unauthorized' },
        },
      },
      post: {
        tags: ['Farmers'],
        summary: 'Register a new farmer (auto-generates FRM-XXXX if farmerCode omitted)',
        security: [{ bearerAuth: [] }],
        responses: {
          '201': { description: 'Farmer registered' },
          '403': { description: 'Operator cannot submit bankDetails' },
          '409': { description: 'Duplicate farmerCode' },
        },
      },
    },
    '/farmers/{id}': {
      get: {
        tags: ['Farmers'],
        summary: 'Get farmer profile, ledger summary, and recent collections/payments',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Farmer details retrieved' },
          '404': { description: 'Farmer not found' },
        },
      },
      patch: {
        tags: ['Farmers'],
        summary: 'Update farmer profile details',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Farmer updated' },
          '403': { description: 'Operator cannot edit bankDetails' },
          '404': { description: 'Farmer not found' },
        },
      },
    },
    '/farmers/{id}/status': {
      patch: {
        tags: ['Farmers'],
        summary: 'Safely activate or deactivate a farmer (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Farmer status updated' },
          '403': { description: 'Admin role required' },
          '404': { description: 'Farmer not found' },
        },
      },
    },
    '/collections': {
      get: {
        tags: ['Milk Collections'],
        summary: 'List milk collections with filters, pagination, and aggregated totals',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Collections retrieved' } },
      },
      post: {
        tags: ['Milk Collections'],
        summary: 'Record a milk collection with automatic rate calculation and duplicate check',
        security: [{ bearerAuth: [] }],
        responses: {
          '201': { description: 'Collection recorded' },
          '409': { description: 'Duplicate collection for same farmer/date/session/milkType' },
          '422': { description: 'Inactive farmer, missing rate rule, or out-of-bounds quality' },
        },
      },
    },
    '/collections/quote': {
      get: {
        tags: ['Milk Collections'],
        summary: 'Preview integer-paise milk rate and total amount before saving',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Quote computed' } },
      },
    },
    '/collections/{id}': {
      get: {
        tags: ['Milk Collections'],
        summary: 'Get a single milk collection record',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Collection retrieved' } },
      },
      patch: {
        tags: ['Milk Collections'],
        summary: 'Update an active collection entry (Operator: own same-day only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Collection updated' }, '403': { description: 'Edit restricted' } },
      },
    },
    '/collections/{id}/void': {
      patch: {
        tags: ['Milk Collections'],
        summary: 'Void an active collection with reason (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Collection voided' }, '403': { description: 'Admin required' } },
      },
    },
    '/rates': {
      get: {
        tags: ['Milk Pricing Engine'],
        summary: 'List active Cow & Buffalo rate rules and versioned rate history',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Rate rules retrieved' } },
      },
      post: {
        tags: ['Milk Pricing Engine'],
        summary: 'Publish a new configurable Fat/SNF pricing policy (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: {
          '201': { description: 'Rate policy published' },
          '403': { description: 'Admin role required' },
        },
      },
    },
    '/rates/matrix': {
      get: {
        tags: ['Milk Pricing Engine'],
        summary: 'Generate Fat x SNF integer-paise rate chart matrix',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Rate matrix generated' } },
      },
    },
    '/payments': {
      get: {
        tags: ['Payments'],
        summary: 'List paginated farmer payments with summary totals (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Payments retrieved' },
          '403': { description: 'Admin role required' },
        },
      },
      post: {
        tags: ['Payments'],
        summary: 'Record an integer-paise farmer payout with idempotencyKey and overpayment check (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: {
          '201': { description: 'Payment recorded' },
          '200': { description: 'Idempotent replay returned' },
          '409': { description: 'Idempotency key conflict' },
          '422': { description: 'Overpayment rejected or validation error' },
        },
      },
    },
    '/payments/ledger': {
      get: {
        tags: ['Payments'],
        summary: 'Retrieve integer-paise farmer running ledger balances (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Farmer ledger retrieved' } },
      },
    },
    '/payments/farmers/{farmerId}/statement': {
      get: {
        tags: ['Payments'],
        summary: 'Get monthly settlement statement for a farmer in integer paise and centilitres (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'farmerId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Monthly statement retrieved' } },
      },
    },
    '/payments/{id}': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment receipt details and auditLog (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Payment details retrieved' } },
      },
    },
    '/payments/{id}/reverse': {
      post: {
        tags: ['Payments'],
        summary: 'Atomically reverse a completed payment and restore pending balance (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Payment reversed atomically' },
          '409': { description: 'Payment already reversed' },
        },
      },
    },
    '/reports/daily-collections': {
      get: {
        tags: ['Reports'],
        summary: 'Daily Collection Report grouped by UTC date in integer centilitres and paise (Admin & Operator)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'dateFrom', in: 'query', schema: { type: 'string', example: '2026-11-01' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string', example: '2026-11-30' } },
          { name: 'milkType', in: 'query', schema: { type: 'string', enum: ['all', 'cow', 'buffalo'], default: 'all' } },
        ],
        responses: {
          '200': { description: 'Standard success envelope containing { filters, summary, rows }' },
          '400': { description: 'Invalid query parameters or inverted date range' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/reports/monthly-collections': {
      get: {
        tags: ['Reports'],
        summary: 'Monthly Collection Report grouped by YYYY-MM in integer centilitres and paise (Admin & Operator)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'dateFrom', in: 'query', schema: { type: 'string', example: '2026-01-01' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string', example: '2026-12-31' } },
          { name: 'milkType', in: 'query', schema: { type: 'string', enum: ['all', 'cow', 'buffalo'], default: 'all' } },
        ],
        responses: {
          '200': { description: 'Standard success envelope containing { filters, summary, rows }' },
          '400': { description: 'Invalid query parameters or inverted date range' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/reports/farmer-wise-collections': {
      get: {
        tags: ['Reports'],
        summary: 'Farmer-wise Collection Report with weighted Fat/SNF tenths and integer totals (Admin & Operator)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'dateFrom', in: 'query', schema: { type: 'string', example: '2026-11-01' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string', example: '2026-11-30' } },
          { name: 'milkType', in: 'query', schema: { type: 'string', enum: ['all', 'cow', 'buffalo'], default: 'all' } },
          { name: 'farmerId', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Standard success envelope containing { filters, summary, rows }' },
          '400': { description: 'Invalid query parameters, ObjectId, or inverted date range' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/reports/cow-vs-buffalo': {
      get: {
        tags: ['Reports'],
        summary: 'Cow vs. Buffalo Comparison report with basis-point shares and monthly breakdown (Admin & Operator)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'dateFrom', in: 'query', schema: { type: 'string', example: '2026-11-01' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string', example: '2026-11-30' } },
        ],
        responses: {
          '200': { description: 'Standard success envelope containing { filters, summary, comparison, monthlyBreakdown }' },
          '400': { description: 'Invalid date range' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/reports/milk-quality': {
      get: {
        tags: ['Reports'],
        summary: 'Milk Quality Report (weighted Fat/SNF averages and min/max bounds in tenths) (Admin & Operator)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'dateFrom', in: 'query', schema: { type: 'string', example: '2026-11-01' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string', example: '2026-11-30' } },
          { name: 'milkType', in: 'query', schema: { type: 'string', enum: ['all', 'cow', 'buffalo'], default: 'all' } },
        ],
        responses: {
          '200': { description: 'Standard success envelope containing { filters, overall, byMilkType, dailyTrend }' },
          '400': { description: 'Invalid query parameters or inverted date range' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/reports/payments': {
      get: {
        tags: ['Reports'],
        summary: 'Payment Report filtered by date range, method, status, and farmer (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'dateFrom', in: 'query', schema: { type: 'string', example: '2026-11-01' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string', example: '2026-11-30' } },
          { name: 'method', in: 'query', schema: { type: 'string', enum: ['all', 'cash', 'bank_transfer'], default: 'all' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'completed', 'reversed'], default: 'all' } },
          { name: 'farmerId', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Standard success envelope containing { filters, summary, byMethod, dailyTrend, rows }' },
          '400': { description: 'Invalid query parameters or inverted date range' },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Forbidden — Admin role required' },
        },
      },
    },
    '/reports/pending-payments': {
      get: {
        tags: ['Reports'],
        summary: 'Pending Payment Report aggregated strictly in integer paise (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'farmerStatus', in: 'query', schema: { type: 'string', enum: ['all', 'active', 'inactive'], default: 'all' } },
          { name: 'onlyPending', in: 'query', schema: { type: 'boolean', default: true } },
        ],
        responses: {
          '200': { description: 'Standard success envelope containing { filters, summary, rows }' },
          '400': { description: 'Invalid query parameters' },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Forbidden — Admin role required' },
        },
      },
    },
    '/reports/{reportType}/export': {
      get: {
        tags: ['Reports'],
        summary: 'Export any authorized report as RFC 4180 formula-safe CSV (Admin: all 7; Operator: Reports 1-5 only)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'reportType',
            in: 'path',
            required: true,
            schema: {
              type: 'string',
              enum: [
                'daily-collections',
                'monthly-collections',
                'farmer-wise-collections',
                'cow-vs-buffalo',
                'milk-quality',
                'payments',
                'pending-payments',
              ],
            },
          },
          { name: 'dateFrom', in: 'query', schema: { type: 'string' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string' } },
          { name: 'milkType', in: 'query', schema: { type: 'string', enum: ['all', 'cow', 'buffalo'] } },
          { name: 'farmerId', in: 'query', schema: { type: 'string' } },
          { name: 'method', in: 'query', schema: { type: 'string', enum: ['all', 'cash', 'bank_transfer'] } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'completed', 'reversed'] } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'farmerStatus', in: 'query', schema: { type: 'string', enum: ['all', 'active', 'inactive'] } },
          { name: 'onlyPending', in: 'query', schema: { type: 'boolean' } },
        ],
        responses: {
          '200': {
            description: 'CSV file attachment with formula-injection neutralization',
            content: {
              'text/csv': {
                schema: { type: 'string' },
              },
            },
          },
          '400': { description: 'Unknown reportType or invalid query parameters' },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Forbidden — Operators cannot export payments or pending-payments CSV' },
        },
      },
    },
    '/settings': {
      get: {
        tags: ['Settings & Configuration'],
        summary: 'Retrieve dairy profile and morning/evening session cutoff settings (Admin only)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Dairy settings retrieved' },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Admin role required' },
        },
      },
      patch: {
        tags: ['Settings & Configuration'],
        summary: 'Update dairy profile and session cutoffs (Admin only; ignores protected fields)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  dairyName: { type: 'string', minLength: 2, maxLength: 120 },
                  registrationNumber: { type: 'string', maxLength: 60 },
                  phone: { type: 'string', maxLength: 25 },
                  email: { type: 'string', format: 'email' },
                  address: { type: 'string', maxLength: 300 },
                  timezone: { type: 'string', example: 'Asia/Kolkata' },
                  morningSessionLabel: { type: 'string', minLength: 2, maxLength: 40 },
                  morningCutoffTime: { type: 'string', example: '11:00' },
                  eveningSessionLabel: { type: 'string', minLength: 2, maxLength: 40 },
                  eveningCutoffTime: { type: 'string', example: '20:00' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Dairy settings updated' },
          '400': { description: 'Validation error or morningCutoffTime >= eveningCutoffTime' },
          '401': { description: 'Unauthorized' },
          '403': { description: 'Admin role required' },
        },
      },
    },
  },
} as const;
