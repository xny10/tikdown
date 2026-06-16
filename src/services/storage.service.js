import { mkdir, rm, access, readdir, stat } from 'fs/promises';
import path from 'path';
import { config } from '../config.js';

export function getJobDir(jobId) {
  return path.join(config.storageDir, 'jobs', jobId);
}

export function getItemPath(jobId, itemId) {
  return path.join(config.storageDir, 'jobs', jobId, `${itemId}.mp4`);
}

export async function ensureJobDir(jobId) {
  const dir = getJobDir(jobId);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function deleteJobFiles(jobId) {
  const dir = getJobDir(jobId);
  try {
    await rm(dir, { recursive: true, force: true });
    console.log(`🗑️  Deleted job files: ${jobId}`);
  } catch (error) {
    console.error(`❌ Failed to delete job files ${jobId}:`, error.message);
  }
}

export async function getCompleteFiles(jobId) {
  const dir = getJobDir(jobId);
  try {
    const files = await readdir(dir);
    const mp4Files = files
      .filter((f) => f.endsWith('.mp4'))
      .map((f) => ({
        name: f,
        path: path.join(dir, f),
        itemId: f.replace('.mp4', ''),
      }));
    return mp4Files;
  } catch {
    return [];
  }
}

export async function getFileSize(filePath) {
  try {
    const stats = await stat(filePath);
    return stats.size;
  } catch {
    return 0;
  }
}
