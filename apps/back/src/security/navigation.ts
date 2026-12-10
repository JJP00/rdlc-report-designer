export function isNavigationAllowed(target: string, appUrl: string): boolean {
  let targetUrl: URL;
  let currentUrl: URL;
  try {
    targetUrl = new URL(target);
    currentUrl = new URL(appUrl);
  } catch {
    return false;
  }

  if (targetUrl.protocol === 'file:' || currentUrl.protocol === 'file:') {
    return targetUrl.protocol === currentUrl.protocol && targetUrl.pathname === currentUrl.pathname;
  }

  return targetUrl.origin === currentUrl.origin;
}

export function isPermissionAllowed(permission: string): boolean {
  return permission === 'clipboard-sanitized-write';
}
