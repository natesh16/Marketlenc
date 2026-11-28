import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { seedDefaultUser } from '../services/auth/seedUser.js';

async function main() {
  const forceReset = process.argv.includes('--reset');
  await mongoose.connect(env.MONGODB_URI, {
    maxPoolSize: env.MONGODB_MAX_POOL,
    serverSelectionTimeoutMS: 10_000,
  });

  const result = await seedDefaultUser({ forceReset });
  if (!result.seeded) {
    console.info(`User "${result.loginId}" already exists. Pass --reset to rotate its password.`);
  } else if (!result.generatedPassword) {
    console.info(`Seeded user "${result.loginId}" using AUTH_SEED_PASSWORD.`);
  }

  await mongoose.disconnect();
}

main().catch((error) => {
  console.error('Failed to seed default user:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
