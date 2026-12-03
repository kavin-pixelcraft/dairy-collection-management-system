import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';

describe('Express API foundation, health check, Swagger docs, and error envelope', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp({ clientOrigin: 'http://localhost:5173' });

  before(async () => {
    mongoServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    });
    await connectDatabase(mongoServer.getUri());
  });

  after(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('returns 200 and connected database status on GET /api/v1/health', async () => {
    const res = await request(app).get('/api/v1/health');

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.status, 'ok');
    assert.equal(res.body.data.database, 'connected');
  });

  it('serves OpenAPI specification JSON on GET /api/v1/docs.json in non-production', async () => {
    const res = await request(app).get('/api/v1/docs.json');

    assert.equal(res.status, 200);
    assert.equal(res.body.openapi, '3.0.3');
    assert.equal(res.body.info.title, 'Dairy Collection Management System API');
  });

  it('disables Swagger UI and OpenAPI JSON when NODE_ENV is production', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodApp = createApp({ clientOrigin: 'https://dairy.example.com' });

      const jsonRes = await request(prodApp).get('/api/v1/docs.json');
      assert.equal(jsonRes.status, 404);
      assert.equal(jsonRes.body.success, false);
      assert.equal(jsonRes.body.code, 'ROUTE_NOT_FOUND');

      const uiRes = await request(prodApp).get('/api/v1/docs');
      assert.equal(uiRes.status, 404);
      assert.equal(uiRes.body.success, false);
      assert.equal(uiRes.body.code, 'ROUTE_NOT_FOUND');

      const healthRes = await request(prodApp).get('/api/v1/health');
      assert.equal(healthRes.status, 200);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });

  it('returns consistent 404 envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');

    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
    assert.equal(res.body.code, 'ROUTE_NOT_FOUND');
  });
});
