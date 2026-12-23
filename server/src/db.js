import dns from 'node:dns';
import mongoose from 'mongoose';
import { config } from './config.js';
import { User, Workspace, Folder, Document, Image, Version } from './models/index.js';

const PUBLIC_DNS = ['8.8.8.8', '1.1.1.1'];

async function connect(uri) {
  const hasName = /^mongodb(\+srv)?:\/\/[^/]+\/[^?]+/.test(uri);
  const options = { serverSelectionTimeoutMS: 15_000, ...(!hasName && { dbName: 'intellinote' }) };
  try {
    await mongoose.connect(uri, options);
  } catch (error) {
    // mongodb+srv:// needs SRV and TXT lookups, which some routers and office networks refuse.
    if (!['querySrv', 'queryTxt'].includes(error.syscall)) throw error;
    console.warn(`This network refused the database lookup (${error.code}). Trying public DNS.`);
    dns.setServers(PUBLIC_DNS);
    dns.promises.setServers(PUBLIC_DNS);
    await mongoose.disconnect();
    await mongoose.connect(uri, options);
  }
}

export async function connectDatabase(uri = config.mongoUri) {
  await connect(uri);

  // Folder moves and archive cascades run in transactions, which need a replica set.
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    await mongoose.disconnect();
    throw new Error(
      'MongoDB is running as a standalone server. Intellinote needs a replica set (Atlas already is one). ' +
        'For local use, leave MONGODB_URI empty and run "npm run dev".',
    );
  }

  await Promise.all([User, Workspace, Folder, Document, Image, Version].map((model) => model.init()));
}

export const disconnectDatabase = () => mongoose.disconnect();
