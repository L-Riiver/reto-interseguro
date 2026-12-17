import { createApp, serviceName } from './app.ts';

const port = Number(process.env.PORT ?? 3000);

const server = createApp().listen(port, () => {
  console.log(JSON.stringify({ level: 'info', msg: `${serviceName} escuchando`, port }));
});

// Render y Docker envían SIGTERM al reiniciar: se cierran las conexiones antes de salir.
function shutdown(): void {
  server.close(() => process.exit(0));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
