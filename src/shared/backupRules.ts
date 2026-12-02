/**
 * Pure helpers used by the server-side backup scheduler.
 */

export function buildDatabaseBackupKey(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    throw new Error('A valid backup timestamp is required.');
  }
  const timestamp = date.toISOString().replace(/[:.]/g, '-');
  return `backups/db/sharespace-${timestamp}.sqlite`;
}

export function selectExpiredDatabaseBackupKeys(keys: string[], keepCount = 7): string[] {
  if (!Number.isInteger(keepCount) || keepCount < 0) {
    throw new Error('keepCount must be a non-negative integer.');
  }
  const ordered = [...new Set(keys)].sort();
  return ordered.slice(0, Math.max(0, ordered.length - keepCount));
}

export function shouldUploadBackupAsset(currentSha256: string, previousSha256?: string): boolean {
  return currentSha256 !== previousSha256;
}
