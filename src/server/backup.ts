import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH, DATA_DIR } from './db';
import {
  buildDatabaseBackupKey,
  selectExpiredDatabaseBackupKeys,
  shouldUploadBackupAsset,
} from '../shared/backupRules';

interface BackupConfig {
  endpoint: URL;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  urlStyle: 'virtual-host' | 'path';
}

interface BackupManifest {
  [relativePath: string]: string;
}

type BackupStatus = 'never' | 'running' | 'success' | 'failed';

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const BACKUP_WORK_DIR = path.join(DATA_DIR, 'backup-tmp');
const MANIFEST_PATH = path.join(DATA_DIR, 'backup-upload-manifest.json');
const DB_BACKUP_RETENTION = 7;
const MAX_DATABASE_BACKUP_BYTES = 128 * 1024 * 1024;
const BACKUP_INITIAL_DELAY_MS = 2 * 60 * 1000;
const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

let schedulerStarted = false;
let backupInProgress = false;
let lastAttemptAt: string | null = null;
let lastSuccessfulAt: string | null = null;
let lastStatus: BackupStatus = 'never';

function getBackupConfig(): BackupConfig | null {
  const endpoint = String(process.env.BACKUP_S3_ENDPOINT || '').trim();
  const bucket = String(process.env.BACKUP_S3_BUCKET || '').trim();
  const region = String(process.env.BACKUP_S3_REGION || '').trim();
  const accessKeyId = String(process.env.BACKUP_S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.BACKUP_S3_SECRET_ACCESS_KEY || '').trim();
  const rawStyle = String(process.env.BACKUP_S3_URL_STYLE || 'virtual-host').trim();

  if (!endpoint || !bucket || !region || !accessKeyId || !secretAccessKey) return null;

  try {
    const parsedEndpoint = new URL(endpoint);
    if (parsedEndpoint.protocol !== 'https:' && parsedEndpoint.protocol !== 'http:') return null;
    return {
      endpoint: parsedEndpoint,
      bucket,
      region,
      accessKeyId,
      secretAccessKey,
      urlStyle: rawStyle === 'path' ? 'path' : 'virtual-host',
    };
  } catch {
    return null;
  }
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeObjectKey(key: string | undefined): string {
  if (!key) return '';
  return `/${key.split('/').map(awsEncode).join('/')}`;
}

function canonicalQueryString(query?: Record<string, string>): string {
  if (!query) return '';
  return Object.entries(query)
    .map(([key, value]) => [awsEncode(key), awsEncode(value)] as const)
    .sort(([aKey, aValue], [bKey, bValue]) =>
      aKey === bKey ? aValue.localeCompare(bValue) : aKey.localeCompare(bKey)
    )
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
}

function sha256(value: Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hmac(key: Buffer | string, value: string): Buffer {
  return crypto.createHmac('sha256', key).update(value, 'utf8').digest();
}

function getSigningKey(secret: string, date: string, region: string): Buffer {
  const dateKey = hmac(`AWS4${secret}`, date);
  const regionKey = hmac(dateKey, region);
  const serviceKey = hmac(regionKey, 's3');
  return hmac(serviceKey, 'aws4_request');
}

function buildObjectUrl(
  config: BackupConfig,
  key: string | undefined,
  query?: Record<string, string>
): { url: URL; host: string; canonicalUri: string; canonicalQuery: string } {
  const host =
    config.urlStyle === 'virtual-host'
      ? `${config.bucket}.${config.endpoint.host}`
      : config.endpoint.host;
  const bucketPrefix = config.urlStyle === 'path' ? `/${awsEncode(config.bucket)}` : '';
  const canonicalUri = `${bucketPrefix}${encodeObjectKey(key)}` || '/';
  const canonicalQuery = canonicalQueryString(query);
  const url = new URL(config.endpoint.origin);
  url.host = host;
  url.pathname = canonicalUri;
  url.search = canonicalQuery ? `?${canonicalQuery}` : '';
  return { url, host, canonicalUri, canonicalQuery };
}

async function s3Request(
  config: BackupConfig,
  method: 'GET' | 'PUT' | 'DELETE',
  key?: string,
  query?: Record<string, string>,
  body?: Buffer
): Promise<string> {
  const payloadHash = sha256(body || Buffer.alloc(0));
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const shortDate = amzDate.slice(0, 8);
  const scope = `${shortDate}/${config.region}/s3/aws4_request`;
  const { url, host, canonicalUri, canonicalQuery } = buildObjectUrl(config, key, query);
  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256(Buffer.from(canonicalRequest, 'utf8')),
  ].join('\n');
  const signature = crypto
    .createHmac('sha256', getSigningKey(config.secretAccessKey, shortDate, config.region))
    .update(stringToSign, 'utf8')
    .digest('hex');
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: authorization,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      ...(body ? { 'content-type': 'application/octet-stream' } : {}),
    },
    body: body ? (new Uint8Array(body) as unknown as BodyInit) : undefined,
  });

  if (!response.ok) {
    // Do not include provider response bodies: they can contain request metadata.
    throw new Error(`S3 backup request failed with HTTP ${response.status}.`);
  }
  return method === 'GET' ? response.text() : '';
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function listDatabaseBackupKeys(config: BackupConfig): Promise<string[]> {
  const xml = await s3Request(config, 'GET', undefined, {
    'list-type': '2',
    prefix: 'backups/db/',
  });
  return [...xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map((match) => decodeXml(match[1]));
}

async function deleteExpiredDatabaseBackups(config: BackupConfig): Promise<void> {
  const keys = await listDatabaseBackupKeys(config);
  const expiredKeys = selectExpiredDatabaseBackupKeys(keys, DB_BACKUP_RETENTION);
  for (const key of expiredKeys) {
    await s3Request(config, 'DELETE', key);
  }
}

function readManifest(): BackupManifest {
  try {
    const parsed = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as BackupManifest;
    }
  } catch {
    // An absent or corrupt local manifest simply causes safe re-upload of assets.
  }
  return {};
}

function writeManifest(manifest: BackupManifest): void {
  const tempPath = `${MANIFEST_PATH}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(manifest), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempPath, MANIFEST_PATH);
}

function listUploadFiles(directory: string, baseDirectory = directory): string[] {
  if (!fs.existsSync(directory)) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listUploadFiles(fullPath, baseDirectory));
    } else if (entry.isFile()) {
      files.push(path.relative(baseDirectory, fullPath).split(path.sep).join('/'));
    }
  }
  return files;
}

async function backupChangedUploads(config: BackupConfig): Promise<number> {
  const manifest = readManifest();
  let uploadedCount = 0;
  for (const relativePath of listUploadFiles(UPLOAD_DIR)) {
    const fullPath = path.resolve(UPLOAD_DIR, relativePath);
    if (!fullPath.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) continue;
    const bytes = fs.readFileSync(fullPath);
    const hash = sha256(bytes);
    if (!shouldUploadBackupAsset(hash, manifest[relativePath])) continue;

    await s3Request(config, 'PUT', `uploads/${relativePath}`, undefined, bytes);
    manifest[relativePath] = hash;
    writeManifest(manifest);
    uploadedCount += 1;
  }
  return uploadedCount;
}

async function performBackup(): Promise<void> {
  const config = getBackupConfig();
  if (!config || backupInProgress) return;

  backupInProgress = true;
  lastAttemptAt = new Date().toISOString();
  lastStatus = 'running';
  let snapshotPath: string | null = null;

  try {
    fs.mkdirSync(BACKUP_WORK_DIR, { recursive: true });
    db.exec('PRAGMA wal_checkpoint(FULL);');

    const snapshotName = `sharespace-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
    snapshotPath = path.join(BACKUP_WORK_DIR, snapshotName);
    const escapedSnapshotPath = snapshotPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedSnapshotPath}';`);

    const stats = fs.statSync(snapshotPath);
    if (stats.size > MAX_DATABASE_BACKUP_BYTES) {
      throw new Error('Database snapshot exceeds the configured safe upload size.');
    }
    const snapshotBytes = fs.readFileSync(snapshotPath);
    const databaseKey = buildDatabaseBackupKey(new Date());
    await s3Request(config, 'PUT', databaseKey, undefined, snapshotBytes);

    await backupChangedUploads(config);
    await deleteExpiredDatabaseBackups(config);

    lastSuccessfulAt = new Date().toISOString();
    lastStatus = 'success';
    console.info('[SHARESPACE backup] database and changed uploads backed up successfully.');
  } catch {
    lastStatus = 'failed';
    console.error('[SHARESPACE backup] scheduled backup failed; it will retry on the next interval.');
  } finally {
    if (snapshotPath && fs.existsSync(snapshotPath)) {
      try {
        fs.unlinkSync(snapshotPath);
      } catch {
        // Temporary snapshots are safe to clean up on the next run.
      }
    }
    backupInProgress = false;
  }
}

export function startBackupScheduler(): void {
  if (schedulerStarted || !getBackupConfig()) return;
  schedulerStarted = true;

  const initialTimer = setTimeout(() => {
    void performBackup();
  }, BACKUP_INITIAL_DELAY_MS);
  const dailyTimer = setInterval(() => {
    void performBackup();
  }, BACKUP_INTERVAL_MS);

  initialTimer.unref?.();
  dailyTimer.unref?.();
}

export function getBackupStatus(): {
  configured: boolean;
  schedulerRunning: boolean;
  lastAttemptAt: string | null;
  lastSuccessfulAt: string | null;
  lastStatus: BackupStatus;
} {
  const configured = Boolean(getBackupConfig());
  return {
    configured,
    schedulerRunning: schedulerStarted && configured,
    lastAttemptAt,
    lastSuccessfulAt,
    lastStatus,
  };
}
