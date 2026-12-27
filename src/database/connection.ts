import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { createChildLogger } from '../config/logger.js';

const log = createChildLogger('database');

mongoose.set('strictQuery', true);

export async function connectDatabase(uri: string = env.MONGODB_URI): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  mongoose.connection.on('error', (err) => {
    log.error({ err: err.message }, 'MongoDB connection error');
  });

  mongoose.connection.on('disconnected', () => {
    log.warn('MongoDB disconnected');
  });

  mongoose.connection.on('reconnected', () => {
    log.info('MongoDB reconnected');
  });

  const conn = await mongoose.connect(uri, {
    serverSelectionTimeoutMS: env.MONGODB_CONNECT_TIMEOUT_MS,
    maxPoolSize: 20,
    minPoolSize: 2,
  });

  log.info('Connected to MongoDB');
  return conn;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    log.info('Disconnected from MongoDB');
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
