import { features } from './config.js';
import { startServer } from './server.js';

try {
  const server = await startServer();
  console.log(`API and WebSocket server on http://localhost:${server.port}`);
  console.log(`AI: ${features.ai ? 'on' : 'off (set GEMINI_API_KEY)'}`);
  console.log(`Images: ${features.images ? 'on' : 'off (set the CLOUDINARY_ values)'}`);

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await server.stop().catch((error) => console.error('Shutdown problem:', error));
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
