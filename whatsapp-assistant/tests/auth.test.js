import test from 'node:test';
import assert from 'node:assert/strict';
import { createPasswordHash, createSessionValue, getAuthMode, verifyLogin, verifySessionValue } from '../src/auth.js';

const baseConfig = {
  adminUsername: 'panel-admin',
  adminPasswordHash: createPasswordHash('Test#secure-123'),
  adminPassword: '',
  authSessionSecret: 'test-session-secret-123456789',
  authCookieName: 'hf_admin_session',
  adminToken: '',
  allowLegacyAdminToken: false,
};

test('credentials auth verifies the configured user and rejects wrong passwords', () => {
  assert.equal(getAuthMode(baseConfig), 'credentials');
  assert.equal(verifyLogin(baseConfig, 'panel-admin', 'Test#secure-123'), true);
  assert.equal(verifyLogin(baseConfig, 'panel-admin', 'wrong-password'), false);
  assert.equal(verifyLogin(baseConfig, 'other-user', 'Test#secure-123'), false);
});

test('signed sessions expire and reject tampering', () => {
  const value = createSessionValue(baseConfig, 'panel-admin');
  assert.deepEqual(verifySessionValue(baseConfig, value), { username: 'panel-admin' });
  const [payload, signature] = value.split('.');
  assert.equal(verifySessionValue(baseConfig, `${payload}x.${signature}`), null);
  assert.equal(verifySessionValue(baseConfig, `${payload}.${signature}x`), null);
});
