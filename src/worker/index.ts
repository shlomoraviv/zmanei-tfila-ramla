import { createApp } from './app';
import { getAuth } from './auth';
import type { Env } from './env';

const app = createApp();

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const auth = getAuth(env);
    return auth.wrap((req: Request) => app.fetch(req, env, ctx))(request);
  },
};
