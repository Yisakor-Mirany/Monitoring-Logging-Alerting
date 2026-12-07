'use strict';

const { createReceiver, createJsonLogger } = require('./receiver');

const port = Number(process.env.PORT || 8080);
const logger = createJsonLogger();
const { server } = createReceiver({ logger });

server.listen(port, '0.0.0.0', () => {
  logger.info({ port }, 'alert webhook receiver listening');
});

const shutdown = (signal) => {
  logger.info({ signal }, 'shutting down');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
