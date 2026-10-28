import type { Environment } from '../shared/infrastructure/environment.js';
import type { StoragePort } from '../modules/files/application/ports/object-storage.js';
import type { StorageProvider } from '../modules/files/domain/file.js';
import { LocalStorage } from '../modules/files/infrastructure/storage/local-storage.js';
import { S3Storage, type S3Provider } from '../modules/files/infrastructure/storage/s3-storage.js';
import { YandexDiskStorage } from '../modules/files/infrastructure/storage/yandex-disk-storage.js';

export const storageProviders: readonly StorageProvider[] = [
  'yandex',
  'simulator',
  's3',
  'selectel',
  'aws',
  'yandex-object',
  'r2',
];
export const storageSettingNames = [
  'STORAGE_DIRECTORY',
  'YANDEX_DISK_OAUTH_TOKEN',
  'YANDEX_IAM_TOKEN',
  'S3_ENDPOINT',
  'S3_PUBLIC_ENDPOINT',
  'S3_REGION',
  'S3_PUBLIC_BASE_URL',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_SESSION_TOKEN',
  'S3_KEY_PREFIX',
  'S3_FORCE_PATH_STYLE',
  'S3_ALLOW_INSECURE_LOCAL',
  'S3_COMPATIBILITY',
] as const;

export function createStorage(environment: Environment, provider: StorageProvider): StoragePort {
  return provider === 'yandex'
    ? new YandexDiskStorage(environment.YANDEX_DISK_OAUTH_TOKEN)
    : provider === 'simulator'
      ? new LocalStorage(environment.STORAGE_DIRECTORY ?? '/data/objects')
      : new S3Storage(environment, provider as S3Provider);
}

/** Additional profiles retain the original endpoint, bucket and credentials.
 * Changing the active upload destination never reinterprets existing objects. */
export function retainedStorages(environment: Environment, active: StorageProvider): StoragePort[] {
  if (!environment.FILES_STORAGE_PROFILES) return [];
  let profiles: unknown;
  try {
    profiles = JSON.parse(environment.FILES_STORAGE_PROFILES);
  } catch {
    throw new Error('Неверный FILES_STORAGE_PROFILES JSON');
  }
  if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles))
    throw new Error('FILES_STORAGE_PROFILES должен содержать объект профилей');
  const result: StoragePort[] = [];
  for (const [provider, settings] of Object.entries(profiles)) {
    if (
      !storageProviders.includes(provider as StorageProvider) ||
      !settings ||
      typeof settings !== 'object' ||
      Array.isArray(settings)
    )
      throw new Error('Неверный профиль FILES_STORAGE_PROFILES');
    const isolated: Environment = {};
    for (const [name, value] of Object.entries(settings)) {
      if (!(storageSettingNames as readonly string[]).includes(name) || typeof value !== 'string')
        throw new Error('Неверная настройка FILES_STORAGE_PROFILES');
      isolated[name] = value;
    }
    if (provider !== active) result.push(createStorage(isolated, provider as StorageProvider));
  }
  return result;
}
