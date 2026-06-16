import { getRedis } from '../redis.js';
import { detectMetadata, downloadVideo } from '../services/downloader.service.js';
import { getItemPath, ensureJobDir, fileExists } from '../services/storage.service.js';
import { config } from '../config.js';

export async function processDownloadItem(data) {
  const { jobId, itemId, url, attempt } = data;
  const redis = getRedis();
  const itemKey = `item:${jobId}:${itemId}`;
  const jobKey = `job:${jobId}`;

  try {
    // Step 1: Detecting quality
    await redis.hset(itemKey, 'status', 'detecting_quality');
    await updateJobStats(jobId);

    console.log(`🔍 [${itemId}] Detecting metadata for: ${url}`);
    const metadata = await detectMetadata(url);

    await redis.hset(itemKey, {
      status: 'detecting_quality',
      title: metadata.title,
      videoId: metadata.videoId,
      resolution: metadata.resolution,
      width: String(metadata.width),
      height: String(metadata.height),
      format: metadata.format,
      quality: metadata.quality,
      duration: String(metadata.duration),
      uploader: metadata.uploader,
      url,
    });

    // Step 2: Downloading
    await redis.hset(itemKey, 'status', 'downloading');
    await updateJobStats(jobId);

    console.log(`⬇️  [${itemId}] Downloading: ${metadata.title}`);
    const outputPath = getItemPath(jobId, itemId);
    await ensureJobDir(jobId);

    // Check if file already exists (retry)
    const exists = await fileExists(outputPath);
    if (exists) {
      console.log(`📁 [${itemId}] File already exists, skipping download`);
    } else {
      await downloadVideo(url, outputPath);
    }

    // Step 3: Complete
    await redis.hset(itemKey, {
      status: 'complete',
      filePath: outputPath,
      completedAt: String(Date.now()),
    });
    await updateJobStats(jobId);

    console.log(`✅ [${itemId}] Complete: ${metadata.title} (${metadata.resolution})`);

    // Add a delay between downloads (respect rate limit)
    await new Promise((resolve) => setTimeout(resolve, config.downloadDelayMs));

    return { success: true, itemId, title: metadata.title };
  } catch (error) {
    console.error(`❌ [${itemId}] Failed: ${error.message}`);

    const currentAttempts = (attempt || 0) + 1;
    await redis.hset(itemKey, {
      status: currentAttempts >= 3 ? 'failed' : 'waiting',
      error: error.message,
      attempts: String(currentAttempts),
    });

    if (currentAttempts >= 3) {
      await redis.hset(itemKey, 'failedAt', String(Date.now()));
      await updateJobStats(jobId);
    }

    throw error;
  }
}

async function updateJobStats(jobId) {
  const redis = getRedis();
  const items = await redis.keys(`item:${jobId}:*`);

  let waiting = 0;
  let downloading = 0;
  let complete = 0;
  let failed = 0;
  let total = items.length;

  for (const key of items) {
    const status = await redis.hget(key, 'status');
    switch (status) {
      case 'waiting':
      case 'detecting_quality':
        waiting++;
        break;
      case 'downloading':
      case 'merging':
        downloading++;
        break;
      case 'complete':
        complete++;
        break;
      case 'failed':
        failed++;
        break;
    }
  }

  const allDone = total > 0 && (complete + failed) === total;
  const jobStatus = allDone
    ? failed === total
      ? 'failed'
      : 'complete'
    : waiting + downloading > 0
      ? 'processing'
      : 'queued';

  await redis.hset(`job:${jobId}`, {
    status: jobStatus,
    total: String(total),
    waiting: String(waiting),
    downloading: String(downloading),
    complete: String(complete),
    failed: String(failed),
  });
}
