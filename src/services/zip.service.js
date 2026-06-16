import archiver from 'archiver';
import { getCompleteFiles } from './storage.service.js';
import { getRedis } from '../redis.js';
import path from 'path';

export async function streamJobZip(jobId, res) {
  const redis = getRedis();

  // Verify job exists
  const jobKey = `job:${jobId}`;
  const jobExists = await redis.exists(jobKey);
  if (!jobExists) {
    throw new Error('Job not found');
  }

  const jobTitle = (await redis.hget(jobKey, 'title')) || jobId;
  const safeName = jobTitle.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);

  // Get all complete files
  const files = await getCompleteFiles(jobId);

  if (files.length === 0) {
    throw new Error('No complete files to zip');
  }

  // Get titles from Redis for better filenames
  const enrichedFiles = await Promise.all(
    files.map(async (f) => {
      const itemKey = `item:${jobId}:${f.itemId}`;
      const title = (await redis.hget(itemKey, 'title')) || f.itemId;
      const safeTitle = title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
      return { ...f, displayName: `${safeTitle}.mp4` };
    })
  );

  // Set response headers
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="tiktok_bulk_${safeName}.zip"`);

  const archive = archiver('zip', { zlib: { level: 5 } });

  archive.on('error', (err) => {
    console.error('❌ ZIP error:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to create ZIP' });
    }
  });

  archive.pipe(res);

  // Add each file to the archive
  for (const file of enrichedFiles) {
    archive.file(file.path, { name: file.displayName });
  }

  await archive.finalize();
}
