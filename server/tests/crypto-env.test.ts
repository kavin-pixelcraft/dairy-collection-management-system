import crypto from 'crypto';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseEnv } from '../src/config/env';
import {
  decryptField,
  encryptField,
  extractAccountLast4,
  maskAccountNumber,
  sha256Hex,
} from '../src/utils/crypto';

describe('AES-256-GCM encryption and Zod environment validation', () => {
  const validHexKey = crypto.randomBytes(32).toString('hex');

  it('encrypts and decrypts sensitive bank account numbers with unique IVs', () => {
    const accountNumber = '987654321098';
    const cipher1 = encryptField(accountNumber, validHexKey);
    const cipher2 = encryptField(accountNumber, validHexKey);

    assert.notEqual(cipher1, accountNumber);
    assert.notEqual(cipher1, cipher2);
    assert.equal(cipher1.startsWith('v1:'), true);
    assert.equal(decryptField(cipher1, validHexKey), accountNumber);
    assert.equal(decryptField(cipher2, validHexKey), accountNumber);
  });

  it('rejects tampered ciphertexts and wrong encryption keys', () => {
    const cipher = encryptField('123456789012', validHexKey);
    const parts = cipher.split(':');
    const lastPart = parts[3] ?? '';
    const flipped = `${lastPart.slice(0, -1)}${lastPart.endsWith('a') ? 'b' : 'a'}`;
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${flipped}`;

    assert.throws(() => decryptField(tampered, validHexKey));

    const wrongKey = crypto.randomBytes(32).toString('hex');
    assert.throws(() => decryptField(cipher, wrongKey));
  });

  it('masks account numbers and hashes tokens deterministically', () => {
    assert.equal(extractAccountLast4('1234 5678 9012'), '9012');
    assert.equal(maskAccountNumber('9012'), 'XXXXXX9012');
    assert.equal(sha256Hex('sample-token').length, 64);
  });

  it('validates environment variables strictly with Zod', () => {
    const valid = parseEnv({
      NODE_ENV: 'test',
      PORT: '5000',
      CLIENT_ORIGIN: 'http://localhost:5173',
      MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/dairy_collection_db',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
      FIELD_ENCRYPTION_KEY: validHexKey,
    });

    assert.equal(valid.PORT, 5000);
    assert.equal(valid.JWT_ACCESS_EXPIRES_IN, '15m');

    assert.throws(
      () =>
        parseEnv({
          NODE_ENV: 'production',
          MONGODB_URI: 'invalid-uri',
          JWT_ACCESS_SECRET: 'short',
          JWT_REFRESH_SECRET: 'b'.repeat(32),
          FIELD_ENCRYPTION_KEY: 'not-hex',
        }),
      /Invalid environment configuration/
    );
  });
});
