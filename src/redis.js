import Redis from 'ioredis';
import { config } from './config.js';

let redis;

export function getRedis() {
  if (!redis) {
    redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      retryStrategy(times) {
        if (times > 10) return null;
        return Math.min(times * 200, 2000);
      },
      reconnectOnError(err) {
        const targetErrors = ['READONLY', 'CONNECTION_BROKEN'];
        if (targetErrors.includes(err.message)) return true;
        return false;
      },
    });

    redis.on('connect', () => console.log('🔌 Redis connected'));
    redis.on('error', (err) => console.error('❌ Redis error:', err.message));
  }
  return redis;
}

export async function closeRedis() {
  if (redis) {
    await redis.quit();
    console.log('🔌 Redis disconnected');
  }
}
