import type { FileRecord, StorageProvider } from '../domain/file.js';
import type { DirectUploadRepositoryPort } from './ports/direct-upload-repository.js';
import { DirectUploadService, type UploadInput } from './direct-upload-service.js';
import { FileError } from '../../../shared/application/file-error.js';
import { idPattern } from '../domain/file-policy.js';

/** New uploads use the selected profile; in-flight and saved files use their own profile. */
export class DirectUploadRouter {
  constructor(
    private readonly repository: Pick<DirectUploadRepositoryPort, 'get'>,
    private readonly active: DirectUploadService | undefined,
    private readonly services: ReadonlyMap<StorageProvider, DirectUploadService>,
  ) {}
  private unavailable(): never {
    throw new FileError('STORAGE_NOT_CONFIGURED', 'Прямые загрузки этого хранилища не настроены');
  }
  private forFile(file: FileRecord): DirectUploadService {
    return (file.provider && this.services.get(file.provider)) || this.unavailable();
  }
  private async forUpload(id: string): Promise<DirectUploadService> {
    if (!idPattern.test(id)) throw new FileError('FILE_NOT_FOUND', 'Загрузка не найдена');
    const file = await this.repository.get(id);
    if (!file) throw new FileError('FILE_NOT_FOUND', 'Загрузка не найдена');
    return this.forFile(file);
  }
  uploadOrigin() {
    return this.active?.uploadOrigin() ?? Promise.resolve(undefined);
  }
  init(ownerId: string, input: UploadInput) {
    return (this.active ?? this.unavailable()).init(ownerId, input);
  }
  async part(ownerId: string, id: string, number: number) {
    return (await this.forUpload(id)).part(ownerId, id, number);
  }
  async complete(ownerId: string, id: string, parts?: { partNumber: number; etag: string }[]) {
    return (await this.forUpload(id)).complete(ownerId, id, parts);
  }
  async cancel(ownerId: string, id: string) {
    return (await this.forUpload(id)).cancel(ownerId, id);
  }
  downloadUrl(file: FileRecord) {
    return this.forFile(file).downloadUrl(file);
  }
  content(file: FileRecord, range?: string) {
    return this.forFile(file).content(file, range);
  }
  thumbnail(file: FileRecord) {
    return this.forFile(file).thumbnail(file);
  }
}
