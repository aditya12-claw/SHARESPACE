import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDatabaseBackupKey,
  selectExpiredDatabaseBackupKeys,
  shouldUploadBackupAsset,
} from './backupRules';

test('buildDatabaseBackupKey creates a stable UTC object key', () => {
  assert.equal(
    buildDatabaseBackupKey(new Date('2026-12-02T10:00:00.000Z')),
    'backups/db/sharespace-2026-12-02T10-00-00-000Z.sqlite'
  );
});

test('selectExpiredDatabaseBackupKeys keeps the newest seven snapshots', () => {
  const keys = Array.from({ length: 9 }, (_, i) =>
    `backups/db/sharespace-2026-12-0${i + 1}T00-00-00-000Z.sqlite`
  );
  assert.deepEqual(selectExpiredDatabaseBackupKeys(keys, 7), keys.slice(0, 2));
});

test('selectExpiredDatabaseBackupKeys is non-mutating and handles short lists', () => {
  const keys = ['b', 'a'];
  assert.deepEqual(selectExpiredDatabaseBackupKeys(keys, 7), []);
  assert.deepEqual(keys, ['b', 'a']);
});

test('shouldUploadBackupAsset skips unchanged files and uploads changed/new files', () => {
  assert.equal(shouldUploadBackupAsset('same-hash', 'same-hash'), false);
  assert.equal(shouldUploadBackupAsset('new-hash', 'old-hash'), true);
  assert.equal(shouldUploadBackupAsset('new-hash'), true);
});
