import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.string().default('production'),
  PORT: z.string().default('3000'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  STORAGE_DIR: z.string().default('/app/storage'),
  MAX_URLS_PER_JOB: z.string().default('20'),
  MAX_CONCURRENCY: z.string().default('1'),
  DOWNLOAD_DELAY_MS: z.string().default('3000'),
  JOB_EXPIRE_MINUTES: z.string().default('60'),
  VIDEO_FORMAT: z.string().default('bv*+ba/b'),
  MERGE_FORMAT: z.string().default('mp4'),
  APP_NAME: z.string().default('TikSave Queue'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:', parsed.error.format());
  process.exit(1);
}

export const config = {
  nodeEnv: parsed.data.NODE_ENV,
  port: parseInt(parsed.data.PORT, 10),
  redisUrl: parsed.data.REDIS_URL,
  storageDir: parsed.data.STORAGE_DIR,
  maxUrlsPerJob: parseInt(parsed.data.MAX_URLS_PER_JOB, 10),
  maxConcurrency: parseInt(parsed.data.MAX_CONCURRENCY, 10),
  downloadDelayMs: parseInt(parsed.data.DOWNLOAD_DELAY_MS, 10),
  jobExpireMinutes: parseInt(parsed.data.JOB_EXPIRE_MINUTES, 10),
  videoFormat: parsed.data.VIDEO_FORMAT,
  mergeFormat: parsed.data.MERGE_FORMAT,
  appName: parsed.data.APP_NAME,
};
