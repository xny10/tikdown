import { execFile } from 'child_process';
import { promisify } from 'util';
import { mkdir } from 'fs/promises';
import path from 'path';
import { config } from '../config.js';

const execFileAsync = promisify(execFile);

export async function detectMetadata(url) {
  try {
    const { stdout } = await execFileAsync('yt-dlp', [
      '-J',
      '--no-playlist',
      url,
    ], {
      timeout: 30000,
      maxBuffer: 1024 * 1024,
    });

    const meta = JSON.parse(stdout);
    return {
      status: 'detecting_quality',
      title: meta.title || meta.uploader || 'Untitled',
      videoId: meta.id || '',
      width: meta.width || 0,
      height: meta.height || 0,
      resolution: meta.width && meta.height ? `${meta.width}x${meta.height}` : 'unknown',
      duration: meta.duration || 0,
      format: config.mergeFormat,
      quality: 'highest_available',
      uploader: meta.uploader || '',
    };
  } catch (error) {
    throw new Error(`Metadata detection failed: ${error.message}`);
  }
}

export async function downloadVideo(url, outputPath) {
  const outputDir = path.dirname(outputPath);
  const outputBase = path.basename(outputPath, path.extname(outputPath));

  await mkdir(outputDir, { recursive: true });

  const outputTemplate = path.join(outputDir, `${outputBase}.%(ext)s`);

  try {
    const { stdout, stderr } = await execFileAsync('yt-dlp', [
      '-f', config.videoFormat,
      '--merge-output-format', config.mergeFormat,
      '--no-playlist',
      '--restrict-filenames',
      '-o', outputTemplate,
      '--no-warnings',
      url,
    ], {
      timeout: 300000,
      maxBuffer: 1024 * 1024 * 10,
    });

    return { success: true, output: stdout };
  } catch (error) {
    if (error.stderr && error.stderr.includes('Private video')) {
      throw new Error('Private video — cannot download');
    }
    if (error.stderr && error.stderr.includes('Video unavailable')) {
      throw new Error('Video unavailable or deleted');
    }
    throw new Error(`Download failed: ${error.message}`);
  }
}
