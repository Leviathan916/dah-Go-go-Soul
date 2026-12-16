import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';

export async function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export async function verifyFile(file: string, expectedSha256: string, expectedSize?: number): Promise<{ ok: boolean; sha256?: string; size?: number; error?: string }> {
  try {
    const stat = await fs.stat(file);
    if (expectedSize !== undefined && stat.size !== expectedSize) {
      return { ok: false, size: stat.size, error: `文件大小不匹配：期望 ${expectedSize}，实际 ${stat.size}` };
    }
    const sha = await sha256File(file);
    if (sha.toLowerCase() !== expectedSha256.toLowerCase()) {
      return { ok: false, sha256: sha, size: stat.size, error: `SHA-256 不匹配：期望 ${expectedSha256}，实际 ${sha}` };
    }
    return { ok: true, sha256: sha, size: stat.size };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
