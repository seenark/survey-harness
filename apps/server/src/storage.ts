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
  /**
   * Short-lived URL to read an object. With `download`, the response is forced to
   * `Content-Disposition: attachment` and `application/octet-stream` whatever type the object was
   * stored with, so a browser never renders a respondent's file in our origin.
   */
  presignGet(key: string, expiresInSeconds?: number, download?: { filename: string }): string;
  /** Size and stored Content-Type, or null when the object does not exist (upload never finished). */
  stat(key: string): Promise<{ size: number; type: string } | null>;
  /** Size in bytes, or null when the object does not exist (upload never finished). */
  size(key: string): Promise<number | null>;
  /** The object's bytes and stored Content-Type, or null when it does not exist. */
  read(key: string): Promise<{ bytes: Uint8Array; type: string } | null>;
  /** Every object under `prefix` with its last-modified time. */
  list(prefix: string): Promise<{ key: string; lastModified: Date }[]>;
  delete(key: string): Promise<void>;
  write(key: string, body: Blob | ArrayBuffer | Uint8Array, contentType: string): Promise<void>;
};

/** `attachment` with an ASCII fallback name and the RFC 5987 UTF-8 name. */
function attachmentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\;]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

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
    presignGet: (key, expiresIn = 600, download) =>
      external.presign(
        key,
        download
          ? {
              method: "GET",
              expiresIn,
              type: "application/octet-stream",
              contentDisposition: attachmentDisposition(download.filename),
            }
          : { method: "GET", expiresIn },
      ),
    async stat(key) {
      try {
        const { size, type } = await internal.stat(key);
        return { size, type };
      } catch {
        return null;
      }
    },
    async size(key) {
      return (await this.stat(key))?.size ?? null;
    },
    async read(key) {
      const stat = await this.stat(key);
      if (!stat) return null;
      return { bytes: await internal.file(key).bytes(), type: stat.type };
    },
    async list(prefix) {
      const found: { key: string; lastModified: Date }[] = [];
      let continuationToken: string | undefined;
      do {
        const page = await internal.list({ prefix, continuationToken });
        for (const o of page.contents ?? []) {
          found.push({ key: o.key, lastModified: new Date(o.lastModified ?? 0) });
        }
        continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
      } while (continuationToken);
      return found;
    },
    async delete(key) {
      await internal.delete(key);
    },
    async write(key, body, contentType) {
      await internal.write(key, body, { type: contentType });
    },
  };
}
