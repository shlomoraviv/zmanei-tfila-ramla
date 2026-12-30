export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  FREEBUFF_CLIENT_ID: string;
  FREEBUFF_ISSUER?: string;
  APP_ORIGIN: string;
  ADMIN_SETUP_CODE?: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  SETTINGS_ENCRYPTION_KEY?: string;
}

export interface TestEnvOverrides {
  resolveFbUser?: (request: Request) => Promise<import('../shared/types').FbUser | null>;
}
