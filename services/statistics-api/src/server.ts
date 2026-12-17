import { createApp, serviceName } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();

const server = createApp(config).listen(config.port, () => {
  console.log(JSON.stringify({ level: 'info', msg: `${serviceName} escuchando`, port: config.port }));
});

// Render y Docker envían SIGTERM al reiniciar: se cierran las conexiones antes de salir.
function shutdown(): void {
  // Evita que conexiones keep-alive mantengan el proceso vivo indefinidamente.
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(() => process.exit(0));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
