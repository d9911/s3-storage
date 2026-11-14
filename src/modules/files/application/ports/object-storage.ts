import type { StorageProvider } from '../../domain/file.js';
export interface StoragePort {
  readonly provider?: StorageProvider;
  readonly bucket?: string;
  publicUrl?(id: string, objectKey?: string): string | undefined;
  ready(): Promise<void>;
  upload(id: string, bytes: Uint8Array, mimeType?: string): Promise<void>;
  download(id: string, objectKey?: string): Promise<AsyncIterable<Uint8Array>>;
  delete(id: string, objectKey?: string): Promise<void>;
}
