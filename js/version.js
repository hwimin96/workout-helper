export const APP_INFO = {
  version: 'v1.11.0',
  buildDate: '2026-12-18',
  cacheName: 'workout-helper-v28'
};

export function compareVersions(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export async function checkForAppUpdate() {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const remote = await res.json();
    const remoteVer = remote?.version || APP_INFO.version;
    const remoteBuild = remote?.buildDate || '';
    const hasUpdate = compareVersions(remoteVer, APP_INFO.version) > 0
      || (remote?.cacheName && remote.cacheName !== APP_INFO.cacheName);
    return {
      ok: true,
      currentVersion: APP_INFO.version,
      remoteVersion: remoteVer,
      remoteBuildDate: remoteBuild,
      hasUpdate
    };
  } catch (err) {
    return {
      ok: false,
      currentVersion: APP_INFO.version,
      error: '서버 버전 정보를 불러오지 못했습니다. 오프라인 상태이거나 네트워크를 확인해 주세요.'
    };
  }
}

// Force reload latest assets by clearing SW caches & updating SW (NEVER touches localStorage!)
export async function forceReloadApp() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
  } catch (e) {}
  const url = new URL(window.location.href);
  url.searchParams.set('v', `${APP_INFO.version}_${Date.now()}`);
  window.location.replace(url.toString());
}
