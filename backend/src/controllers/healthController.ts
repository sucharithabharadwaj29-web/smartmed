import { Request, Response } from 'express';
import mongoose from 'mongoose';

export async function healthCheck(req: Request, res: Response): Promise<void> {
  const dbState = mongoose.connection.readyState;
  const dbStateMap: Record<number, string> = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  const dbStatus = dbStateMap[dbState] ?? 'unknown';

  const status = dbState === 1 ? 'ok' : 'degraded';

  res.status(dbState === 1 ? 200 : 503).json({
    success: true,
    status,
    timestamp: new Date().toISOString(),
    service: 'SmartMed API',
    version: '1.0.0',
    database: {
      status: dbStatus,
      name: mongoose.connection.name || 'unknown',
    },
    uptime: process.uptime(),
  });
}
