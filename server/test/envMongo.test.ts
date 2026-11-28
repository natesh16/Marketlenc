import { describe, expect, it } from 'vitest';
import { resolveMongoUri } from '../src/config/env.js';

describe('resolveMongoUri', () => {
  const base = {
    MONGODB_URI: 'mongodb://127.0.0.1:27017/marketlens',
    MONGODB_URI_DEV: 'mongodb://127.0.0.1:27017/marketlens_dev',
    MONGODB_URI_PROD: 'mongodb+srv://prod-cluster.example.com/marketlens_prod',
  };

  it('selects MONGODB_URI_DEV in development and test environments', () => {
    expect(resolveMongoUri({ NODE_ENV: 'development', ...base })).toBe(base.MONGODB_URI_DEV);
    expect(resolveMongoUri({ NODE_ENV: 'test', ...base })).toBe(base.MONGODB_URI_DEV);
  });

  it('selects MONGODB_URI_PROD in production environment', () => {
    expect(resolveMongoUri({ NODE_ENV: 'production', ...base })).toBe(base.MONGODB_URI_PROD);
  });

  it('falls back to MONGODB_URI when environment-specific URIs are empty', () => {
    expect(
      resolveMongoUri({
        NODE_ENV: 'development',
        MONGODB_URI: base.MONGODB_URI,
        MONGODB_URI_DEV: '',
        MONGODB_URI_PROD: base.MONGODB_URI_PROD,
      }),
    ).toBe(base.MONGODB_URI);

    expect(
      resolveMongoUri({
        NODE_ENV: 'production',
        MONGODB_URI: base.MONGODB_URI,
        MONGODB_URI_DEV: base.MONGODB_URI_DEV,
        MONGODB_URI_PROD: '   ',
      }),
    ).toBe(base.MONGODB_URI);
  });
});
