import { Queue, Worker } from 'bullmq';
import { getRedis } from './redis.js';
import { config } from './config.js';
import { processDownloadItem } from './workers/download.worker.js';

export const downloadQueue = new Queue('tiktok-download', {
  connection: getRedis(),
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: 100,
    removeOnFail: 50,
  },
});

export const downloadWorker = new Worker(
  'tiktok-download',
  async (job) => {
    console.log(`📥 Worker processing job ${job.id}: ${job.data.url}`);
    await processDownloadItem(job.data);
    console.log(`✅ Worker finished job ${job.id}`);
  },
  {
    connection: getRedis(),
    concurrency: config.maxConcurrency,
    limiter: {
      max: 1,
      duration: config.downloadDelayMs,
    },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 50 },
  }
);

downloadWorker.on('completed', (job) => {
  console.log(`✅ Job ${job.id} completed`);
});

downloadWorker.on('failed', (job, err) => {
  console.error(`❌ Job ${job?.id} failed:`, err.message);
});

downloadWorker.on('error', (err) => {
  console.error('❌ Worker error:', err.message);
});

export async function closeQueue() {
  await downloadWorker.close();
  await downloadQueue.close();
}
