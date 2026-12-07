import { S3Client } from "bun";

export type StorageConfig = {
  S3_ENDPOINT: string;
  S3_PUBLIC_ENDPOINT: string;
  S3_REGION: string;
  S3_BUCKET: string;
  S3_ACCESS_KEY: string;
  S3_SECRET_KEY: string;
};

/**
 * Object storage (RustFS, S3-compatible, path-style). Server-side operations use the internal
 * endpoint; presigned URLs are signed for the public origin, which forwards `/<bucket>/*` to RustFS
 * with the Host header untouched, so the signature still matches.
 */
export type Storage = {
  /** URL the browser PUTs the file body to, with `Content-Type: contentType`. */
  presignPut(key: string, contentType: string, expiresInSeconds?: number): string;
  /** Short-lived URL to read an object (admin file viewer, public logo). */
  presignGet(key: string, expiresInSeconds?: number): string;
  /** Size in bytes, or null when the object does not exist (upload never finished). */
  size(key: string): Promise<number | null>;
  delete(key: string): Promise<void>;
  write(key: string, body: Blob | ArrayBuffer | Uint8Array, contentType: string): Promise<void>;
};

export function createStorage(config: StorageConfig): Storage {
  const credentials = {
    accessKeyId: config.S3_ACCESS_KEY,
    secretAccessKey: config.S3_SECRET_KEY,
    region: config.S3_REGION,
    bucket: config.S3_BUCKET,
  };
  const internal = new S3Client({ ...credentials, endpoint: config.S3_ENDPOINT });
  const external = new S3Client({ ...credentials, endpoint: config.S3_PUBLIC_ENDPOINT });

  return {
    presignPut: (key, contentType, expiresIn = 600) =>
      external.presign(key, { method: "PUT", expiresIn, type: contentType }),
    presignGet: (key, expiresIn = 600) => external.presign(key, { method: "GET", expiresIn }),
    async size(key) {
      try {
        return (await internal.stat(key)).size;
      } catch {
        return null;
      }
    },
    async delete(key) {
      await internal.delete(key);
    },
    async write(key, body, contentType) {
      await internal.write(key, body, { type: contentType });
    },
  };
}
