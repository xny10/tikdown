import { Router } from 'express';
import { nanoid } from 'nanoid';
import { getRedis } from '../redis.js';
import { downloadQueue } from '../queue.js';
import { config } from '../config.js';
import { streamJobZip } from '../services/zip.service.js';

const router = Router();

// TIKTOK URL PATTERNS
const TIKTOK_REGEX = /^https?:\/\/(www\.)?(tiktok\.com\/@[\w.-]+\/video\/\d+|vt\.tiktok\.com\/[\w]+\/?|m\.tiktok\.com\/v\/\d+)/i;

function extractUrls(text) {
  const lines = text.split(/[\n,]/);
  const urls = [];

  for (const line of lines) {
    const match = line.match(/(https?:\/\/[^\s]+)/);
    if (match) {
      const url = match[1].trim();
      if (TIKTOK_REGEX.test(url)) {
        urls.push(url);
      }
    }
  }

  return [...new Set(urls)]; // dedupe
}

// Health check
router.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: config.appName,
    uptime: process.uptime(),
  });
});

// Create a new job
router.post('/jobs', async (req, res) => {
  try {
    const redis = getRedis();
    const { urls: rawUrls } = req.body;

    if (!rawUrls || typeof rawUrls !== 'string') {
      return res.status(400).json({ error: 'urls field is required (string, one URL per line)' });
    }

    // Extract and validate TikTok URLs
    const urls = extractUrls(rawUrls);

    if (urls.length === 0) {
      return res.status(400).json({ error: 'No valid TikTok URLs found' });
    }

    // Rate limit: max URLs per job
    if (urls.length > config.maxUrlsPerJob) {
      return res.status(400).json({
        error: `Maximum ${config.maxUrlsPerJob} URLs per job`,
        max: config.maxUrlsPerJob,
      });
    }

    // Rate limit: check IP
    const clientIp = req.ip || req.connection.remoteAddress || 'unknown';

    // Check active job for this IP
    const activeJobId = await redis.get(`rate:ip:${clientIp}:active_job`);
    if (activeJobId) {
      const activeJobExists = await redis.exists(`job:${activeJobId}`);
      if (activeJobExists) {
        return res.status(429).json({
          error: 'You already have an active job. Please wait for it to complete.',
          activeJobId,
        });
      }
    }

    // Check daily URL limit
    const dailyKey = `rate:ip:${clientIp}:daily`;
    const dailyCount = parseInt(await redis.get(dailyKey) || '0', 10);
    if (dailyCount + urls.length > 100) {
      return res.status(429).json({
        error: 'Daily download limit reached (max 100 URLs per day)',
        dailyCount,
        remaining: Math.max(0, 100 - dailyCount),
      });
    }

    // Increment daily count
    await redis.incrby(dailyKey, urls.length);
    await redis.expire(dailyKey, 24 * 60 * 60);

    // Create job
    const jobId = `job_${nanoid(12)}`;
    const now = Date.now();

    // Store in Redis
    await redis.hset(`job:${jobId}`, {
      jobId,
      status: 'queued',
      total: String(urls.length),
      waiting: String(urls.length),
      downloading: '0',
      complete: '0',
      failed: '0',
      createdAt: String(now),
      expiresAt: String(now + config.jobExpireMinutes * 60 * 1000),
      ip: clientIp,
    });

    // Set active job for IP
    await redis.set(`rate:ip:${clientIp}:active_job`, jobId, 'EX', config.jobExpireMinutes * 60);

    // Create items and add to queue
    const items = [];
    for (let i = 0; i < urls.length; i++) {
      const itemId = `item_${String(i + 1).padStart(2, '0')}`;
      const itemKey = `item:${jobId}:${itemId}`;

      await redis.hset(itemKey, {
        itemId,
        jobId,
        url: urls[i],
        status: 'waiting',
        createdAt: String(now),
        title: '',
        resolution: '',
        format: '',
        filePath: '',
        error: '',
        attempts: '0',
      });

      // Add to BullMQ queue
      await downloadQueue.add('download-item', {
        jobId,
        itemId,
        url: urls[i],
        attempt: 0,
      }, {
        jobId: `${jobId}:${itemId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      });

      items.push({ itemId, url: urls[i], status: 'waiting' });
    }

    res.status(201).json({
      jobId,
      total: urls.length,
      status: 'queued',
      items,
    });
  } catch (error) {
    console.error('❌ Create job error:', error);
    res.status(500).json({ error: 'Failed to create job' });
  }
});

// Get job status
router.get('/jobs/:jobId', async (req, res) => {
  try {
    const redis = getRedis();
    const { jobId } = req.params;

    const jobKey = `job:${jobId}`;
    const jobExists = await redis.exists(jobKey);
    if (!jobExists) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const jobData = await redis.hgetall(jobKey);

    // Get all items
    const itemKeys = await redis.keys(`item:${jobId}:item_*`);
    const sortedKeys = itemKeys.sort();

    const items = [];
    for (const key of sortedKeys) {
      const item = await redis.hgetall(key);
      if (item && item.itemId) {
        items.push({
          itemId: item.itemId,
          url: item.url || '',
          status: item.status || 'unknown',
          title: item.title || '',
          resolution: item.resolution || '',
          width: item.width || '',
          height: item.height || '',
          format: item.format || '',
          quality: item.quality || '',
          duration: item.duration || '',
          error: item.error || '',
          downloadUrl: item.status === 'complete'
            ? `/api/files/${jobId}/${item.itemId}`
            : null,
          createdAt: item.createdAt || '',
          completedAt: item.completedAt || '',
        });
      }
    }

    res.json({
      jobId: jobData.jobId,
      status: jobData.status,
      total: parseInt(jobData.total || '0', 10),
      waiting: parseInt(jobData.waiting || '0', 10),
      downloading: parseInt(jobData.downloading || '0', 10),
      complete: parseInt(jobData.complete || '0', 10),
      failed: parseInt(jobData.failed || '0', 10),
      createdAt: jobData.createdAt,
      expiresAt: jobData.expiresAt,
      items,
    });
  } catch (error) {
    console.error('❌ Get job error:', error);
    res.status(500).json({ error: 'Failed to get job' });
  }
});

// Download ZIP of all completed items
router.get('/jobs/:jobId/zip', async (req, res) => {
  try {
    const { jobId } = req.params;

    await streamJobZip(jobId, res);
  } catch (error) {
    console.error('❌ ZIP error:', error.message);
    if (!res.headersSent) {
      const status = error.message === 'Job not found' ? 404 : 400;
      res.status(status).json({ error: error.message });
    }
  }
});

// Retry failed items
router.post('/jobs/:jobId/retry-failed', async (req, res) => {
  try {
    const redis = getRedis();
    const { jobId } = req.params;

    const jobKey = `job:${jobId}`;
    const jobExists = await redis.exists(jobKey);
    if (!jobExists) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const itemKeys = await redis.keys(`item:${jobId}:item_*`);
    let retried = 0;

    for (const key of itemKeys) {
      const status = await redis.hget(key, 'status');
      if (status === 'failed') {
        const item = await redis.hgetall(key);
        await redis.hset(key, {
          status: 'waiting',
          error: '',
          attempts: '0',
        });

        await downloadQueue.add('download-item-retry', {
          jobId,
          itemId: item.itemId,
          url: item.url,
          attempt: 0,
        }, {
          jobId: `${jobId}:${item.itemId}:retry`,
          attempts: 2,
          backoff: { type: 'exponential', delay: 5000 },
        });

        retried++;
      }
    }

    res.json({ jobId, retried });
  } catch (error) {
    console.error('❌ Retry error:', error);
    res.status(500).json({ error: 'Failed to retry' });
  }
});

export default router;
