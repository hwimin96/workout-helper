import {
  getState, setState, saveState, backupBeforeImport,
  getLocalUpdatedAt, setLocalUpdatedAt, registerOnStateSavedHook
} from './storage.js';
import { normalizeState } from './migration.js';
import { getSavedThemeId, applyTheme } from './theme.js';
import { APP_INFO } from './version.js';
import { showToast } from './utils.js';

export const SYNC_CONFIG_KEY = 'myWorkoutHelperApp_sync_config';

let _syncTimer = null;
let _isSyncing = false;
let _lastStatus = { state: 'idle', message: '', at: null };
let _renderCallback = null;

export function getSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        webAppUrl: String(parsed.webAppUrl || '').trim(),
        token: String(parsed.token || ''),
        autoSync: parsed.autoSync !== false,
        lastSyncAt: Number(parsed.lastSyncAt) || null
      };
    }
  } catch (e) {}
  return { webAppUrl: '', token: '', autoSync: true, lastSyncAt: null };
}

export function saveSyncConfig(patch) {
  const cur = getSyncConfig();
  const next = {
    webAppUrl: patch.webAppUrl !== undefined ? String(patch.webAppUrl).trim() : cur.webAppUrl,
    token: patch.token !== undefined ? String(patch.token) : cur.token,
    autoSync: patch.autoSync !== undefined ? Boolean(patch.autoSync) : cur.autoSync,
    lastSyncAt: patch.lastSyncAt !== undefined ? patch.lastSyncAt : cur.lastSyncAt
  };
  try {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(next));
  } catch (e) {}
  return next;
}

export function isSyncConfigured() {
  const cfg = getSyncConfig();
  return Boolean(cfg.webAppUrl && cfg.token);
}

export function getSyncStatus() {
  return { ..._lastStatus, isSyncing: _isSyncing };
}

function updateSyncStatus(state, message) {
  _lastStatus = { state, message, at: Date.now() };
  const box = document.getElementById('syncStatusBox');
  if (box) {
    box.innerHTML = renderSyncStatusInner();
  }
}

export function formatSyncTime(ts) {
  if (!ts) return '기록 없음';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

export function renderSyncStatusInner() {
  const cfg = getSyncConfig();
  const lastTxt = formatSyncTime(cfg.lastSyncAt);
  if (_isSyncing) {
    return `<div style="color:var(--primary);font-weight:700;">동기화 중...</div><div class="dim">잠시만 기다려 주세요.</div>`;
  }
  if (_lastStatus.state === 'error') {
    return `<div style="color:var(--danger);font-weight:700;">동기화 오류</div><div class="dim">${_lastStatus.message}</div>`;
  }
  if (!cfg.webAppUrl || !cfg.token) {
    return `<div>연결 상태: <strong>미설정</strong></div><div class="dim">Google Sheets Apps Script 웹 앱 URL과 비밀번호를 입력해 주세요.</div>`;
  }
  return `<div>연결 상태: <strong style="color:var(--success);">연결됨</strong> · 최근 동기화 ${lastTxt}</div><div class="dim">${_lastStatus.message || (cfg.autoSync ? '자동 동기화 켜짐 (수정 후 자동 저장)' : '수동 동기화 모드')}</div>`;
}

async function callAppsScript(action, extraBody = {}) {
  const cfg = getSyncConfig();
  if (!cfg.webAppUrl || !cfg.token) {
    return { ok: false, error: '웹 앱 URL과 비밀번호를 먼저 입력해 주세요.' };
  }
  try {
    const res = await fetch(cfg.webAppUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token: cfg.token, ...extraBody })
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP 오류 (${res.status})` };
    }
    const data = await res.json();
    return data && typeof data === 'object' ? data : { ok: false, error: '응답 형식 오류' };
  } catch (err) {
    return { ok: false, error: '네트워크 오류 또는 웹 앱 URL을 확인해 주세요.' };
  }
}

export async function testCloudSync() {
  _isSyncing = true;
  updateSyncStatus('syncing', '연결 테스트 중...');
  const res = await callAppsScript('ping');
  _isSyncing = false;
  if (!res.ok) {
    updateSyncStatus('error', res.error || '연결 실패');
    showToast(res.error || '연결에 실패했습니다.');
    return res;
  }
  const msg = res.hasData
    ? `연결 성공 (클라우드 최종 저장: ${formatSyncTime(res.updatedAt)})`
    : '연결 성공 (아직 클라우드에 저장된 기록 없음)';
  updateSyncStatus('ok', msg);
  showToast('Google Sheets 연결에 성공했습니다.');
  return res;
}

export async function pushToCloud({ force = false, silent = false } = {}) {
  if (!isSyncConfigured() || _isSyncing) return { ok: false, skipped: true };
  _isSyncing = true;
  if (!silent) updateSyncStatus('syncing', '클라우드로 업로드 중...');

  const nowTs = getLocalUpdatedAt() || Date.now();
  const payload = {
    state: getState(),
    theme: getSavedThemeId(),
    updatedAt: nowTs,
    appVersion: APP_INFO.version
  };

  const res = await callAppsScript('push', { updatedAt: nowTs, force, payload });
  _isSyncing = false;

  if (!res.ok) {
    if (res.conflict) {
      // Remote is newer -> pull instead of overwriting
      return await pullFromCloud({ silent });
    }
    updateSyncStatus('error', res.error || '업로드 실패');
    if (!silent) showToast(res.error || '업로드에 실패했습니다.');
    return res;
  }

  saveSyncConfig({ lastSyncAt: Date.now() });
  updateSyncStatus('ok', `업로드 완료 (${res.chunks || 1}개 블록)`);
  if (!silent) showToast('구글 시트에 안전하게 업로드되었습니다.');
  return res;
}

export async function pullFromCloud({ force = false, silent = false } = {}) {
  if (!isSyncConfigured() || _isSyncing) return { ok: false, skipped: true };
  _isSyncing = true;
  if (!silent) updateSyncStatus('syncing', '클라우드에서 내려받는 중...');

  const res = await callAppsScript('pull');
  _isSyncing = false;

  if (!res.ok) {
    updateSyncStatus('error', res.error || '내려받기 실패');
    if (!silent) showToast(res.error || '데이터를 불러오지 못했습니다.');
    return res;
  }

  if (!res.hasData || !res.payload || !res.payload.state) {
    updateSyncStatus('ok', '클라우드에 저장된 기록이 없습니다.');
    if (!silent) showToast('클라우드에 저장된 기록이 아직 없습니다.');
    return res;
  }

  const localTs = getLocalUpdatedAt();
  const remoteTs = Number(res.updatedAt) || 0;

  if (!force && localTs > remoteTs && localTs > 0) {
    // Local is newer -> push local up to cloud
    return await pushToCloud({ force: false, silent });
  }

  if (!force && remoteTs === localTs && remoteTs > 0) {
    saveSyncConfig({ lastSyncAt: Date.now() });
    updateSyncStatus('ok', '이미 최신 상태입니다.');
    return { ok: true, upToDate: true };
  }

  // Apply remote state safely
  backupBeforeImport();
  const restored = normalizeState(res.payload.state, null);
  setState(restored);
  saveState(restored, { skipSync: true });
  setLocalUpdatedAt(remoteTs || Date.now());

  if (res.payload.theme) {
    applyTheme(res.payload.theme, true);
  } else if (restored.settings?.theme) {
    applyTheme(restored.settings.theme, true);
  }

  saveSyncConfig({ lastSyncAt: Date.now() });
  updateSyncStatus('ok', '클라우드 최신 기록 적용 완료');
  if (_renderCallback) _renderCallback();
  showToast('구글 시트의 최신 기록을 불러왔습니다.');
  return { ok: true, applied: true };
}

export function scheduleAutoPush() {
  const cfg = getSyncConfig();
  if (!cfg.autoSync || !cfg.webAppUrl || !cfg.token) return;
  clearTimeout(_syncTimer);
  _syncTimer = setTimeout(() => {
    pushToCloud({ force: false, silent: true });
  }, 2500);
}

export function initSync(renderFn) {
  _renderCallback = renderFn;
  registerOnStateSavedHook(scheduleAutoPush);

  const cfg = getSyncConfig();
  if (cfg.autoSync && cfg.webAppUrl && cfg.token) {
    // Auto-pull on startup if online
    if (navigator.onLine !== false) {
      pullFromCloud({ force: false, silent: true });
    }
  }
}

export async function parseInbodyImageViaCloud(imageBase64, mimeType = 'image/jpeg') {
  if (!isSyncConfigured()) {
    return { ok: false, error: '설정 > 클라우드 동기화(Google Sheets)를 먼저 연결해 주세요.' };
  }
  return await callAppsScript('parse_inbody', { imageBase64, mimeType });
}
