import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { NetworkStatusService } from '../services/network-status.service';

export const OFFLINE_ALLOWED_MODULES = new Set(['workout']);

export const offlineGuard: CanActivateFn = (route) => {
  const network = inject(NetworkStatusService);
  const router = inject(Router);

  const moduleName = (route.data?.['module'] as string) || route.routeConfig?.path || '';
  if (OFFLINE_ALLOWED_MODULES.has(moduleName)) {
    return true;
  }

  if (network.checkNow()) {
    return true;
  }

  return router.createUrlTree(['/offline'], {
    queryParams: { module: moduleName },
  });
};
