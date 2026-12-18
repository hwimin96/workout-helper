/**
 * 나의 운동 헬퍼 (Workout Helper) - Google Sheets 동기화 스크립트 (v1.9.0)
 *
 * [설치 방법]
 * 1. Google Sheets 새 스프레드시트를 만듭니다.
 * 2. 상단 메뉴: 확장 프로그램 > Apps Script 클릭
 * 3. 기본 코드를 모두 지우고 이 파일 내용을 그대로 붙여넣습니다.
 * 4. 아래 SYNC_TOKEN 값을 본인이 정한 비밀번호로 바꿉니다.
 * 5. 우측 상단 [배포] > [새 배포] > 유형: [웹 앱]
 *    - 다음 사용자 권한으로 실행: 나(본인 계정)
 *    - 액세스 권한이 있는 사용자: 모든 사용자
 * 6. 배포 후 나오는 웹 앱 URL을 복사해 앱의 [설정 > 클라우드 동기화]에 붙여넣습니다.
 */

const SYNC_TOKEN = 'CHANGE_THIS_TO_YOUR_SECRET_PASSWORD';
const CHUNK_SIZE = 40000; // Google Sheets 셀 최대 50,000자 제한 안전 마진
const MAX_HISTORY_SNAPSHOTS = 10;

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (headers && headers.length > 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

function splitIntoChunks(str, size) {
  const chunks = [];
  for (let i = 0; i < str.length; i += size) {
    chunks.push(str.slice(i, i + size));
  }
  return chunks.length > 0 ? chunks : [''];
}

function readLatestSnapshot(ss) {
  const sh = ss.getSheetByName('latest');
  if (!sh || sh.getLastRow() < 2) {
    return { hasData: false, updatedAt: 0, payload: null };
  }
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
  // columns: [updatedAt, chunkIdx, totalChunks, data]
  const updatedAt = Number(rows[0][0]) || 0;
  rows.sort((a, b) => (Number(a[1]) || 0) - (Number(b[1]) || 0));
  const raw = rows.map(r => String(r[3] || '')).join('');
  if (!raw) return { hasData: false, updatedAt: 0, payload: null };
  try {
    return { hasData: true, updatedAt, payload: JSON.parse(raw) };
  } catch (err) {
    return { hasData: false, updatedAt: 0, payload: null, parseError: String(err) };
  }
}

function archiveLatestToHistory(ss, latestSheet) {
  if (!latestSheet || latestSheet.getLastRow() < 2) return;
  const rows = latestSheet.getRange(2, 1, latestSheet.getLastRow() - 1, 4).getValues();
  const prevUpdatedAt = Number(rows[0][0]) || Date.now();
  const snapId = 'snap_' + prevUpdatedAt;

  const histSheet = getOrCreateSheet(ss, 'history', ['snapshotId', 'updatedAt', 'chunkIdx', 'data']);
  const appendRows = rows.map(r => [snapId, prevUpdatedAt, r[1], r[3]]);
  const startRow = histSheet.getLastRow() + 1;
  histSheet.getRange(startRow, 1, appendRows.length, 4).setValues(appendRows);

  // Trim old snapshots beyond MAX_HISTORY_SNAPSHOTS
  const allHistRows = histSheet.getLastRow() > 1
    ? histSheet.getRange(2, 1, histSheet.getLastRow() - 1, 4).getValues()
    : [];
  const snapOrder = [];
  const seen = {};
  for (let i = 0; i < allHistRows.length; i++) {
    const id = String(allHistRows[i][0] || '');
    if (id && !seen[id]) {
      seen[id] = true;
      snapOrder.push(id);
    }
  }
  if (snapOrder.length > MAX_HISTORY_SNAPSHOTS) {
    const keepSet = {};
    snapOrder.slice(snapOrder.length - MAX_HISTORY_SNAPSHOTS).forEach(id => { keepSet[id] = true; });
    const kept = allHistRows.filter(r => keepSet[String(r[0] || '')]);
    histSheet.clearContents();
    histSheet.getRange(1, 1, 1, 4).setValues([['snapshotId', 'updatedAt', 'chunkIdx', 'data']]);
    if (kept.length > 0) {
      histSheet.getRange(2, 1, kept.length, 4).setValues(kept);
    }
  }
}

function doGet() {
  return jsonResponse({
    ok: true,
    service: 'workout-helper-sync',
    version: '1.9.0'
  });
}

function doPost(e) {
  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const req = JSON.parse(rawBody);

    if (!SYNC_TOKEN || SYNC_TOKEN === 'CHANGE_THIS_TO_YOUR_SECRET_PASSWORD') {
      return jsonResponse({ ok: false, error: 'Apps Script의 SYNC_TOKEN을 먼저 본인의 비밀번호로 변경해 주세요.' });
    }
    if (String(req.token || '') !== String(SYNC_TOKEN)) {
      return jsonResponse({ ok: false, error: '인증 토큰(비밀번호)이 일치하지 않습니다.' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const action = String(req.action || '');

    if (action === 'ping') {
      const cur = readLatestSnapshot(ss);
      return jsonResponse({
        ok: true,
        hasData: cur.hasData,
        updatedAt: cur.updatedAt
      });
    }

    if (action === 'pull') {
      const cur = readLatestSnapshot(ss);
      return jsonResponse({
        ok: true,
        hasData: cur.hasData,
        updatedAt: cur.updatedAt,
        payload: cur.payload
      });
    }

    if (action === 'push') {
      const payload = req.payload;
      if (!payload || typeof payload !== 'object' || !payload.state) {
        return jsonResponse({ ok: false, error: '유효하지 않은 동기화 데이터입니다.' });
      }
      const incomingUpdatedAt = Number(req.updatedAt) || Date.now();
      const force = Boolean(req.force);

      const lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try {
        const latestSheet = getOrCreateSheet(ss, 'latest', ['updatedAt', 'chunkIdx', 'totalChunks', 'data']);
        const cur = readLatestSnapshot(ss);

        if (!force && cur.hasData && cur.updatedAt > incomingUpdatedAt) {
          return jsonResponse({
            ok: false,
            conflict: true,
            remoteUpdatedAt: cur.updatedAt,
            error: '클라우드에 더 최신 데이터가 있습니다.'
          });
        }

        if (cur.hasData) {
          archiveLatestToHistory(ss, latestSheet);
        }

        const serialized = JSON.stringify(payload);
        const chunks = splitIntoChunks(serialized, CHUNK_SIZE);
        const outRows = chunks.map((chunk, idx) => [incomingUpdatedAt, idx, chunks.length, chunk]);

        latestSheet.clearContents();
        latestSheet.getRange(1, 1, 1, 4).setValues([['updatedAt', 'chunkIdx', 'totalChunks', 'data']]);
        latestSheet.getRange(2, 1, outRows.length, 4).setValues(outRows);

        return jsonResponse({
          ok: true,
          updatedAt: incomingUpdatedAt,
          chunks: chunks.length,
          bytes: serialized.length
        });
      } finally {
        lock.releaseLock();
      }
    }

    return jsonResponse({ ok: false, error: '알 수 없는 요청입니다: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: '서버 오류: ' + String(err) });
  }
}
