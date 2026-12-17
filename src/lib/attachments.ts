export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface FileLike {
  name: string;
  size: number;
  type: string;
}

/** Returns a clear error message, or null when the file is allowed. */
export function validateAttachmentFile(file: FileLike): string | null {
  if (file.size > MAX_FILE_BYTES) {
    return `“${file.name}” is ${formatSize(file.size)}. Files must be 10 MB or smaller.`;
  }
  if (file.size === 0) {
    return `“${file.name}” is empty. Choose a file with content.`;
  }
  return null;
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageMime(mime: string): boolean {
  return /^image\//i.test(mime);
}

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read this file.'));
    };
    reader.onerror = () => reject(new Error('Could not read this file.'));
    reader.readAsDataURL(file);
  });
}
