import { config } from './config.js';
import { createServer } from './server.js';
import { closeQueue } from './queue.js';
import { closeRedis } from './redis.js';
import { startCleanupWorker } from './services/cleanup.service.js';

console.log('═══════════════════════════════════');
console.log(`  🎬 ${config.appName}`);
console.log(`  v1.0.0 — Railway Deploy`);
console.log('═══════════════════════════════════');
console.log(`  📁 Storage: ${config.storageDir}`);
console.log(`  🔗 Max URLs: ${config.maxUrlsPerJob}`);
console.log(`  ⚡ Concurrency: ${config.maxConcurrency}`);
console.log(`  ⏱️  Job Expire: ${config.jobExpireMinutes} min`);
console.log('═══════════════════════════════════');

const app = createServer();

// Start cleanup worker
startCleanupWorker();

const server = app.listen(config.port, () => {
  console.log(`\n✅ Server running on http://0.0.0.0:${config.port}`);
  console.log(`🏥 Health check: http://0.0.0.0:${config.port}/health\n`);
});

// Graceful shutdown
async function shutdown(signal) {
  console.log(`\n🛑 Received ${signal}, shutting down gracefully...`);

  server.close(async () => {
    console.log('🔌 HTTP server closed');
    try {
      await closeQueue();
      await closeRedis();
    } catch (err) {
      console.error('Error during cleanup:', err);
    }
    process.exit(0);
  });

  // Force exit after 10s
  setTimeout(() => {
    console.error('⏰ Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('uncaughtException', (err) => {
  console.error('❌ Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('❌ Unhandled rejection:', reason);
});
