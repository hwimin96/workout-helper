/**
 * 나의 운동 헬퍼 (Workout Helper) - Google Sheets 동기화 + 인바디 AI 인식 서버 (v1.10.0)
 *
 * [업데이트 방법]
 * 1. 기존 Apps Script 프로젝트 편집기 내용을 모두 지우고 이 코드를 붙여넣습니다.
 * 2. 아래 SYNC_TOKEN을 기존에 쓰던 본인 비밀번호로 바꿉니다.
 * 3. GEMINI_API_KEY 설정 (둘 중 편한 방법 선택):
 *    - (추천) 좌측 톱니바퀴 [프로젝트 설정] > [스크립트 속성]에 속성명: GEMINI_API_KEY, 값: 발급받은 키 추가
 *    - (간편) 아래 const GEMINI_API_KEY = '' 안에 직접 입력
 * 4. 우측 상단 [배포] > [배포 관리] > 연필(수정) > 버전: [새 버전] > [배포] 클릭
 */

const SHEET_ID = '1eGerGrxKpTNkAn16jnZ2VSqXfxGawNXGSC20Tk67e9M';
const SYNC_TOKEN = '여기에_본인_비밀번호_입력';
const GEMINI_API_KEY = ''; // 스크립트 속성(GEMINI_API_KEY)에 넣었다면 비워두세요.
const GEMINI_MODEL = 'gemini-2.5-flash';

const CHUNK_SIZE = 40000;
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

function getGeminiApiKey() {
  const propKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (propKey && String(propKey).trim()) return String(propKey).trim();
  if (GEMINI_API_KEY && String(GEMINI_API_KEY).trim()) return String(GEMINI_API_KEY).trim();
  return '';
}

function parseInbodyWithGemini(imageBase64, mimeType) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return { ok: false, error: 'Apps Script에 GEMINI_API_KEY가 설정되지 않았습니다. 프로젝트 설정 > 스크립트 속성에 추가해 주세요.' };
  }
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    return { ok: false, error: '이미지 데이터가 비어 있습니다.' };
  }

  const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
  const prompt = [
    '이 이미지는 인바디(InBody) 또는 체성분 측정 결과지(또는 앱 캡처)입니다.',
    '정상 범위(기준치) 숫자가 아닌 실제 측정된 결과 수치만 정확히 추출해 JSON으로 반환하세요.',
    '이미지에서 확인할 수 없는 항목은 반드시 null로 반환하세요. 절대 추측하거나 지어내지 마세요.',
    '반환할 JSON 키:',
    '- date: 측정일 (YYYY-MM-DD 형식 문자열, 없으면 null)',
    '- weight: 체중 (kg, 숫자)',
    '- smm: 골격근량 (kg, 숫자)',
    '- bodyFatMass: 체지방량 (kg, 숫자)',
    '- bodyFatPct: 체지방률 (%, 숫자)',
    '- bmi: BMI (숫자)',
    '- visceralFat: 내장지방 레벨 (정수)',
    '- bmr: 기초대사량 (kcal, 정수)'
  ].join('\n');

  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + GEMINI_MODEL + ':generateContent?key=' + encodeURIComponent(apiKey);
  const body = {
    contents: [{
      parts: [
        { text: prompt },
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64
          }
        }
      ]
    }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json'
    }
  };

  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });

  const code = res.getResponseCode();
  const text = res.getContentText();
  if (code < 200 || code >= 300) {
    return { ok: false, error: 'Gemini API 오류 (' + code + '): ' + text.slice(0, 180) };
  }

  const json = JSON.parse(text);
  const rawText = json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts && json.candidates[0].content.parts[0]
    ? json.candidates[0].content.parts[0].text
    : '';
  if (!rawText) {
    return { ok: false, error: '이미지에서 수치를 인식하지 못했습니다.' };
  }

  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  return {
    ok: true,
    data: {
      date: (parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date))) ? String(parsed.date) : null,
      weight: parsed.weight != null && !isNaN(Number(parsed.weight)) ? Number(parsed.weight) : null,
      smm: parsed.smm != null && !isNaN(Number(parsed.smm)) ? Number(parsed.smm) : null,
      bodyFatMass: parsed.bodyFatMass != null && !isNaN(Number(parsed.bodyFatMass)) ? Number(parsed.bodyFatMass) : null,
      bodyFatPct: parsed.bodyFatPct != null && !isNaN(Number(parsed.bodyFatPct)) ? Number(parsed.bodyFatPct) : null,
      bmi: parsed.bmi != null && !isNaN(Number(parsed.bmi)) ? Number(parsed.bmi) : null,
      visceralFat: parsed.visceralFat != null && !isNaN(Number(parsed.visceralFat)) ? Math.round(Number(parsed.visceralFat)) : null,
      bmr: parsed.bmr != null && !isNaN(Number(parsed.bmr)) ? Math.round(Number(parsed.bmr)) : null
    }
  };
}

function doGet() {
  return jsonResponse({
    ok: true,
    service: 'workout-helper-sync',
    version: '1.10.0'
  });
}

function doPost(e) {
  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const req = JSON.parse(rawBody);

    if (!SYNC_TOKEN || SYNC_TOKEN === '여기에_본인_비밀번호_입력') {
      return jsonResponse({ ok: false, error: 'Apps Script의 SYNC_TOKEN을 먼저 본인의 비밀번호로 변경해 주세요.' });
    }
    if (String(req.token || '') !== String(SYNC_TOKEN)) {
      return jsonResponse({ ok: false, error: '인증 토큰(비밀번호)이 일치하지 않습니다.' });
    }

    const action = String(req.action || '');

    if (action === 'parse_inbody') {
      return jsonResponse(parseInbodyWithGemini(req.imageBase64, req.mimeType));
    }

    const ss = SpreadsheetApp.openById(SHEET_ID);

    if (action === 'ping') {
      const cur = readLatestSnapshot(ss);
      return jsonResponse({
        ok: true,
        hasData: cur.hasData,
        updatedAt: cur.updatedAt,
        hasGeminiKey: Boolean(getGeminiApiKey())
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
