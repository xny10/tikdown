import { getRedis } from '../redis.js';
import { deleteJobFiles } from './storage.service.js';
import { config } from '../config.js';

export async function runCleanup() {
  const redis = getRedis();
  console.log('🧹 Running cleanup check...');

  try {
    const now = Date.now();
    const expireMs = config.jobExpireMinutes * 60 * 1000;

    // Scan for all job keys
    let cursor = '0';
    let cleaned = 0;

    do {
      const result = await redis.scan(cursor, 'MATCH', 'job:*', 'COUNT', 100);
      cursor = result[0];
      const keys = result[1];

      for (const key of keys) {
        const jobId = key.replace('job:', '');
        const jobData = await redis.hgetall(key);

        if (!jobData || !jobData.createdAt) continue;

        const createdAt = parseInt(jobData.createdAt, 10);
        const expiresAt = createdAt + expireMs;

        if (now >= expiresAt) {
          console.log(`🗑️  Job expired: ${jobId}`);

          // Update status to expired
          await redis.hset(key, 'status', 'expired');

          // Update all items
          const itemKeys = await redis.keys(`item:${jobId}:*`);
          for (const itemKey of itemKeys) {
            const itemStatus = await redis.hget(itemKey, 'status');
            if (itemStatus !== 'expired') {
              await redis.hset(itemKey, 'status', 'expired');
            }
            // Set item keys to expire
            await redis.expire(itemKey, 3600);
          }

          // Delete files from storage
          await deleteJobFiles(jobId);

          // Set job key to expire in 1 hour
          await redis.expire(key, 3600);

          cleaned++;
        }
      }
    } while (cursor !== '0');

    if (cleaned > 0) {
      console.log(`🧹 Cleaned ${cleaned} expired jobs`);
    }
  } catch (error) {
    console.error('❌ Cleanup error:', error.message);
  }
}

export function startCleanupWorker() {
  // Run cleanup every 5 minutes
  const intervalMs = 5 * 60 * 1000;

  console.log(`🧹 Cleanup worker started (every ${intervalMs / 1000}s)`);

  // Run immediately on start, then on interval
  runCleanup();
  setInterval(runCleanup, intervalMs);
}
