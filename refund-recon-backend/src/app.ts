import express from 'express';
import { initDb, closeDb } from './db';
import refundRouter from './routes/refund';
import reconRouter from './routes/reconciliation';

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.use(express.json());

app.use('/api', refundRouter);
app.use('/api', reconRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

let server: ReturnType<typeof app.listen>;

function start(): void {
  initDb();
  console.log('Database initialized');

  server = app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
}

function gracefulShutdown(): void {
  console.log('Shutting down gracefully...');
  if (server) {
    server.close();
  }
  closeDb();
  console.log('Database connection closed');
  process.exit(0);
}

start();

export { app };
