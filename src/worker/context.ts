import type { AuthUser, FbUser } from '../shared/types';
import type { Env } from './env';
import type { PermissionLookup } from './schedule';

export interface AppBindings {
  Bindings: Env;
  Variables: {
    fbUser: FbUser | null;
    authUser: AuthUser | null;
    lookup: PermissionLookup | null;
  };
}
