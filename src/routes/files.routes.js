import { Router } from 'express';
import path from 'path';
import { getRedis } from '../redis.js';
import { getItemPath, fileExists } from '../services/storage.service.js';

const router = Router();

// Download single file
router.get('/files/:jobId/:itemId', async (req, res) => {
  try {
    const redis = getRedis();
    const { jobId, itemId } = req.params;

    // Verify item exists and is complete
    const itemKey = `item:${jobId}:${itemId}`;
    const status = await redis.hget(itemKey, 'status');

    if (!status) {
      return res.status(404).json({ error: 'Item not found' });
    }

    if (status !== 'complete') {
      return res.status(400).json({ error: `Item not ready (status: ${status})` });
    }

    const filePath = getItemPath(jobId, itemId);

    const exists = await fileExists(filePath);
    if (!exists) {
      return res.status(404).json({ error: 'File not found on storage' });
    }

    // Get title for filename
    const title = (await redis.hget(itemKey, 'title')) || itemId;
    const safeTitle = title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.mp4"`);

    res.sendFile(filePath, (err) => {
      if (err) {
        console.error('❌ Send file error:', err.message);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to send file' });
        }
      }
    });
  } catch (error) {
    console.error('❌ File download error:', error);
    res.status(500).json({ error: 'Failed to download file' });
  }
});

export default router;
