import { getState, setState, saveState, backupBeforeImport, getCardioState } from '../storage.js';
import { BODY_PARTS, createDefaultNutritionTargets, createDefaultWeeklyVolumeTargets, ui } from '../state.js';
import { normalizeState } from '../migration.js';
import { APP_INFO, checkForAppUpdate, forceReloadApp } from '../version.js';
import { COLOR_THEMES, getSavedThemeId, applyTheme } from '../theme.js';
import { getSyncConfig, renderSyncStatusInner } from '../sync.js';
import { escapeHtml, getTodayStr, DAY_NAMES_KR, getDayOfWeekFromDateStr, openModal, closeModal, showToast, downloadFile } from '../utils.js';

export function renderSettingsTab() {
  const st = getState();
  const s = st.settings;
  const tplList = st.templates[ui.selectedTplPart] || [];
  const nt = s.nutritionTargets || createDefaultNutritionTargets();
  const vt = s.weeklyVolumeTargets || createDefaultWeeklyVolumeTargets();
  const allKcalEqual = Number(nt.rest.kcal) === Number(nt.upper.kcal) && Number(nt.upper.kcal) === Number(nt.lower.kcal);
  const activeThemeId = getSavedThemeId(s.theme);
  const syncCfg = getSyncConfig();

  return `
    <div class="card" style="margin-bottom:12px;">
      <div class="card-header">
        <h3 class="card-title">컬러 테마</h3>
        <span class="pill primary" id="currentThemeBadge">${escapeHtml(COLOR_THEMES.find(t => t.id === activeThemeId)?.name || 'MILITARY KHAKI')}</span>
      </div>
      <div class="dim" style="margin-bottom:10px;">테마를 선택하면 앱 전체에 즉시 반영되고 자동 저장됩니다.</div>
      <div class="theme-grid">
        ${COLOR_THEMES.map(t => {
          const isCur = t.id === activeThemeId;
          return `
            <button type="button" class="theme-option-card ${isCur ? 'active' : ''}" data-select-theme="${escapeHtml(t.id)}">
              <div class="theme-preview-mini" style="background:${t.bg};">
                <div class="theme-preview-card" style="background:${t.card};">
                  <span style="width:26px;height:4px;border-radius:2px;background:${t.text};display:inline-block;"></span>
                  <span style="width:14px;height:4px;border-radius:2px;background:${t.muted};display:inline-block;"></span>
                </div>
                <div class="theme-preview-bar">
                  <span class="theme-preview-btn" style="background:${t.primary};"></span>
                  <span class="theme-preview-accent" style="background:${t.accent};"></span>
                </div>
              </div>
              <div style="flex:1;min-width:0;">
                <div style="font-size:13.5px;font-weight:800;letter-spacing:0.2px;">${escapeHtml(t.name)}</div>
                <div class="dim">${escapeHtml(t.desc)}</div>
              </div>
              <span class="pill ${isCur ? 'primary' : ''}">${isCur ? '적용 중' : '선택'}</span>
            </button>
          `;
        }).join('')}
      </div>
    </div>

    <details class="settings-details" data-sec="workout" ${ui.openSettingsSections.has('workout') ? 'open' : ''}>
      <summary class="settings-summary">운동 · 볼륨 목표</summary>
      <div class="settings-body">
        <div class="settings-subblock">
          <div class="card-header"><h3 class="card-title">중점 부위</h3></div>
          <select id="focusPartSelect" class="select">
            ${BODY_PARTS.map(bp => `<option value="${bp.id}" ${s.focusPart === bp.id ? 'selected' : ''}>${bp.emoji} ${bp.label}</option>`).join('')}
          </select>
        </div>

        <div class="settings-subblock">
          <div class="card-header"><h3 class="card-title">부위별 주간 목표 세트</h3></div>
          <form id="volumeTargetsForm">
            <div class="grid-4" style="margin-bottom:8px;">
              ${BODY_PARTS.filter(bp => bp.id !== 'bodyweight').map(bp => `
                <div>
                  <div class="dim">${bp.label}</div>
                  <input class="input" style="min-height:38px;padding:4px 6px;" type="text" inputmode="numeric" data-vt-part="${bp.id}" value="${vt[bp.id] ?? 0}" />
                </div>
              `).join('')}
            </div>
            <button type="submit" class="btn sm primary block">주간 목표 세트 저장</button>
          </form>
        </div>

        <div class="settings-subblock">
          <div class="card-header">
            <h3 class="card-title">부위별 종목 템플릿</h3>
            <button type="button" class="btn sm primary" id="addTplExBtn">+ 종목 추가</button>
          </div>
          <div class="sub-tabs">
            ${BODY_PARTS.map(p => `<button type="button" class="sub-tab ${ui.selectedTplPart === p.id ? 'active' : ''}" data-tpl-part="${p.id}">${p.emoji} ${p.label}</button>`).join('')}
          </div>
          ${tplList.length === 0 ? `<p class="muted">등록된 종목이 없습니다.</p>` : tplList.map((ex, idx) => `
            <div class="tpl-ex-row">
              <div style="font-weight:700;font-size:14px;margin-bottom:4px;">${escapeHtml(ex.name)} ${ex.isBodyweight ? `<span class="pill">맨몸</span>` : ''}</div>
              <div class="dim" style="margin-bottom:6px;">${ex.sets}세트 × ${ex.repMin}~${ex.repMax}${ex.isTimed ? '초' : '회'} · 휴식 ${ex.restSec}초</div>
              <div class="flex-row flex-wrap">
                <button type="button" class="btn xs" data-tpl-move="${idx}" data-dir="-1" ${idx === 0 ? 'disabled style="opacity:0.4;"' : ''}>▲</button>
                <button type="button" class="btn xs" data-tpl-move="${idx}" data-dir="1" ${idx === tplList.length - 1 ? 'disabled style="opacity:0.4;"' : ''}>▼</button>
                <button type="button" class="btn xs" data-tpl-edit="${idx}" style="flex:1;">수정</button>
                <button type="button" class="btn xs danger" data-tpl-del="${idx}">삭제</button>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="settings-subblock">
          <div class="card-header">
            <h3 class="card-title">활동 종류</h3>
            <button type="button" class="btn sm primary" id="addActivityTypeBtn">+ 활동 추가</button>
          </div>
          ${(st.activityTypes || []).map((a, idx) => `
            <div class="tpl-ex-row">
              <div class="flex-between">
                <div><div style="font-weight:700;font-size:14px;">${escapeHtml(a.emoji)} ${escapeHtml(a.label)}</div><div class="dim">추가 +${a.extraKcal}kcal</div></div>
                <div class="flex-row" style="gap:4px;">
                  <button type="button" class="btn xs" data-act-edit="${idx}">수정</button>
                  <button type="button" class="btn xs danger" data-act-del="${idx}">삭제</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    </details>

    <details class="settings-details" data-sec="nutrition" ${ui.openSettingsSections.has('nutrition') ? 'open' : ''}>
      <summary class="settings-summary">영양 목표</summary>
      <div class="settings-body">
        ${allKcalEqual ? `<div class="dim" style="color:#fcd34d;margin-bottom:8px;">세 유형의 목표가 같아서 자동 전환 효과가 없어요</div>` : ''}
        <form id="nutritionTargetsForm">
          ${['rest', 'upper', 'lower'].map(k => `
            <div class="tpl-ex-row">
              <div style="font-weight:700;font-size:13px;margin-bottom:6px;">${escapeHtml(nt[k].label)}</div>
              <div class="grid-4">
                <div><div class="dim">kcal</div><input class="input" style="min-height:38px;padding:4px 6px;" type="text" inputmode="numeric" data-nt-key="${k}" data-nt-field="kcal" value="${nt[k].kcal}" /></div>
                <div><div class="dim">탄수(g)</div><input class="input" style="min-height:38px;padding:4px 6px;" type="text" inputmode="numeric" data-nt-key="${k}" data-nt-field="carbs" value="${nt[k].carbs}" /></div>
                <div><div class="dim">단백(g)</div><input class="input" style="min-height:38px;padding:4px 6px;" type="text" inputmode="numeric" data-nt-key="${k}" data-nt-field="protein" value="${nt[k].protein}" /></div>
                <div><div class="dim">지방(g)</div><input class="input" style="min-height:38px;padding:4px 6px;" type="text" inputmode="numeric" data-nt-key="${k}" data-nt-field="fat" value="${nt[k].fat}" /></div>
              </div>
            </div>
          `).join('')}
          <button type="submit" class="btn primary block">영양 목표 저장</button>
        </form>
      </div>
    </details>

    <details class="settings-details" data-sec="body" ${ui.openSettingsSections.has('body') ? 'open' : ''}>
      <summary class="settings-summary">신체 · 목표</summary>
      <div class="settings-body">
        <form id="profileSettingsForm">
          <div class="grid-2">
            <div class="field"><label for="setHeight">키 (cm)</label><input id="setHeight" class="input" type="text" inputmode="decimal" value="${s.height}" /></div>
            <div class="field"><label for="setCurWeight">기본 체중 (kg)</label><input id="setCurWeight" class="input" type="text" inputmode="decimal" value="${s.currentWeight}" /></div>
          </div>
          <div class="grid-2">
            <div class="field"><label for="setMinWeight">목표 체중 최소 (kg)</label><input id="setMinWeight" class="input" type="text" inputmode="decimal" value="${s.targetWeightMin}" /></div>
            <div class="field"><label for="setMaxWeight">목표 체중 최대 (kg)</label><input id="setMaxWeight" class="input" type="text" inputmode="decimal" value="${s.targetWeightMax}" /></div>
          </div>
          <div class="grid-3">
            <div class="field"><label for="setSmm">목표 근육(kg)</label><input id="setSmm" class="input" type="text" inputmode="decimal" value="${s.targetSmm}" /></div>
            <div class="field"><label for="setBf">목표 지방(%)</label><input id="setBf" class="input" type="text" inputmode="decimal" value="${s.targetBf}" /></div>
            <div class="field"><label for="setWaist">목표 허리(cm)</label><input id="setWaist" class="input" type="text" inputmode="decimal" value="${s.targetWaist ?? 80}" /></div>
          </div>
          <button type="submit" class="btn primary block">신체·목표 저장</button>
        </form>
      </div>
    </details>

    
    <details class="settings-details" data-sec="sync" ${ui.openSettingsSections.has('sync') ? 'open' : ''}>
      <summary class="settings-summary">클라우드 동기화 (Google Sheets)</summary>
      <div class="settings-body">
        <div id="syncStatusBox" class="update-status-box" style="margin-bottom:10px;">
          ${renderSyncStatusInner()}
        </div>
        <form id="syncConfigForm">
          <div class="field">
            <label for="syncUrlInput">Apps Script 웹 앱 URL</label>
            <input id="syncUrlInput" class="input" type="url" placeholder="https://script.google.com/macros/s/.../exec" value="${escapeHtml(syncCfg.webAppUrl)}" />
          </div>
          <div class="field">
            <label for="syncTokenInput">동기화 비밀번호 (토큰)</label>
            <input id="syncTokenInput" class="input" type="password" autocomplete="off" placeholder="Code.gs에 설정한 SYNC_TOKEN" value="${escapeHtml(syncCfg.token)}" />
          </div>
          <label class="checkbox-row" style="margin-bottom:10px;">
            <input type="checkbox" id="syncAutoChk" ${syncCfg.autoSync ? 'checked' : ''} />
            <span>자동 동기화 켜기 (기록 수정 시 자동 업로드 · 앱 열 때 자동 불러오기)</span>
          </label>
          <button type="submit" class="btn primary block" style="margin-bottom:8px;">설정 저장 및 연결 테스트</button>
        </form>
        <div class="grid-2">
          <button type="button" class="btn sm" id="syncPushNowBtn">지금 업로드</button>
          <button type="button" class="btn sm" id="syncPullNowBtn">지금 내려받기</button>
        </div>
      </div>
    </details>

    <details class="settings-details" data-sec="data" ${ui.openSettingsSections.has('data') ? 'open' : ''}>
      <summary class="settings-summary">데이터 백업 · 삭제</summary>
      <div class="settings-body">
        <div class="settings-subblock">
          <div class="grid-2" style="margin-bottom:8px;">
            <button type="button" class="btn primary" id="exportJsonBtn">JSON 전체 백업</button>
            <button type="button" class="btn" id="importJsonBtn">JSON 복원</button>
          </div>
          <input type="file" id="importJsonFile" accept="application/json,.json" class="hidden" />
          <button type="button" class="btn block" id="exportCsvBtn">CSV 요약 내보내기</button>
        </div>
        <div class="settings-subblock">
          <div class="field"><label for="deleteLogDateInput">삭제할 날짜 선택</label><input id="deleteLogDateInput" class="input" type="date" value="${escapeHtml(ui.deleteLogDate)}" /></div>
          <button type="button" class="btn danger block" id="deleteLogByDateBtn">선택 날짜 기록 삭제</button>
        </div>
      </div>
    </details>

    <div class="card" style="margin-top:12px;">
      <div class="card-header">
        <h3 class="card-title">앱 버전 및 업데이트</h3>
        <span class="pill primary">${escapeHtml(APP_INFO.version)}</span>
      </div>
      <div id="updateStatusBox" class="update-status-box">
        <div>현재 버전: <strong>${escapeHtml(APP_INFO.version)}</strong> <span class="dim">(빌드 ${escapeHtml(APP_INFO.buildDate)})</span></div>
        <div class="dim" style="margin-top:3px;">업데이트 확인 후 새 버전이 있으면 기록을 유지한 채 최신 파일만 다시 불러옵니다.</div>
      </div>
      <div class="grid-2">
        <button type="button" class="btn sm" id="checkAppUpdateBtn">업데이트 확인</button>
        <button type="button" class="btn sm primary" id="forceReloadAppBtn">강제 업데이트 로드</button>
      </div>
    </div>

    <div class="app-version-footer">
      <span>버전 <strong>${escapeHtml(APP_INFO.version)}</strong></span>
      <span>빌드 ${escapeHtml(APP_INFO.buildDate)}</span>
    </div>
  `;
}

export function exportJson() {
  downloadFile(JSON.stringify(getState(), null, 2), `workout_backup_${getTodayStr()}.json`, 'application/json');
  showToast('JSON 전체 백업 파일이 저장되었습니다.');
}

export function exportCsv() {
  const st = getState();
  const rows = [['날짜', '요일', '항목', '종목/활동', '완료세트/시간', '최고무게/RPE', '총볼륨(kg)', '칼로리', '단백질', '탄수화물', '지방', '수분(ml)', '수면(h)', '체중(kg)']];
  const dates = Array.from(new Set([...Object.keys(st.dailyLogs), ...Object.keys(st.bodyLogs || {}), ...Object.keys(st.sleepLogs || {})])).sort().reverse();
  dates.forEach(d => {
    const l = st.dailyLogs[d] || {};
    const b = st.bodyLogs?.[d];
    const dow = DAY_NAMES_KR[getDayOfWeekFromDateStr(d)];
    const itemsStr = (l.items || []).map(i => i.label).join('+');
    const meals = l.meals || [];
    const kcal = meals.reduce((a, m) => a + (Number(m.kcal) || 0), 0);
    const prot = meals.reduce((a, m) => a + (Number(m.protein) || 0), 0);
    const carbs = meals.reduce((a, m) => a + (Number(m.carbs) || 0), 0);
    const fat = meals.reduce((a, m) => a + (Number(m.fat) || 0), 0);
    const water = Number(l.water) || 0;
    const slpObj = st.sleepLogs?.[d];
    const slp = slpObj ? (Math.round((slpObj.durationMin / 60) * 100) / 100) : (l.sleep?.hours || '');
    const wt = b?.weight ?? '';
    let pushed = false;
    Object.values(l.exercises || {}).forEach(ex => {
      const done = (ex.sets || []).filter(s => s.done);
      if (done.length === 0) return;
      const maxWVal = Math.max(...done.map(s => Number(s.weight) || 0));
      const maxW = ex.isTimed ? '시간형' : (ex.isBodyweight ? (maxWVal > 0 ? `+${maxWVal}kg` : '맨몸') : maxWVal);
      const vol = ex.isTimed ? 0 : done.reduce((a, s) => a + (Number(s.weight) || 0) * (Number(s.reps) || 0), 0);
      rows.push([d, dow, itemsStr, ex.name, done.length, maxW, Math.round(vol), kcal, prot, carbs, fat, water, slp, wt]);
      pushed = true;
    });
    const cardio = getCardioState(l);
    if (cardio.done) {
      rows.push([d, dow, itemsStr, '유산소', `${cardio.minutes}분`, cardio.memo || '-', 0, kcal, prot, carbs, fat, water, slp, wt]);
      pushed = true;
    }
    if (!pushed) rows.push([d, dow, itemsStr || '기록', '-', 0, 0, 0, kcal, prot, carbs, fat, water, slp, wt]);
  });
  const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  downloadFile(csv, `workout_summary_${getTodayStr()}.csv`, 'text/csv;charset=utf-8;');
  showToast('CSV 요약 파일이 저장되었습니다.');
}

export function handleJsonImportFile(file, onRestored) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (!parsed || !parsed.templates || !parsed.weeklyPlans || !parsed.dailyLogs || !parsed.settings) {
        showToast('올바른 백업 JSON 파일이 아닙니다.'); return;
      }
      openModal(`
        <h3 style="margin:0 0 8px;font-size:16px;">JSON 데이터 복원 확인</h3>
        <p class="muted" style="margin:0 0 10px;">복원 전 현재 데이터는 자동 백업됩니다.<br/>가져올 날짜별 기록: <strong>${Object.keys(parsed.dailyLogs).length}일</strong></p>
        <div class="grid-2" style="margin-top:14px;">
          <button type="button" class="btn" id="modalCancelBtn">취소</button>
          <button type="button" class="btn primary" id="confirmImportBtn">복원 실행</button>
        </div>
      `);
      document.getElementById('modalCancelBtn').onclick = closeModal;
      document.getElementById('confirmImportBtn').onclick = () => {
        backupBeforeImport();
        const restored = normalizeState(parsed, null);
        setState(restored);
        if (restored.settings?.theme) applyTheme(restored.settings.theme, true);
        closeModal(); showToast('데이터가 안전하게 복원되었습니다.');
        if (onRestored) onRestored();
      };
    } catch (err) { showToast('JSON 파일을 읽는 중 오류가 발생했습니다.'); }
  };
  reader.readAsText(file);
}

export function openActivityTypeModal(editIdx, onSaved) {
  const st = getState();
  const isEdit = editIdx !== null && editIdx !== undefined;
  const a = isEdit ? st.activityTypes[editIdx] : { id: `act_${Date.now()}`, label: '', emoji: '🏃', kind: 'duration', legLoad: 'mid', extraKcal: 200 };
  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${isEdit ? '활동 종류 수정' : '새 활동 종류 추가'}</h3>
    <form id="actTypeModalForm">
      <div class="grid-2">
        <div class="field"><label>활동 이름</label><input id="mActLabel" class="input" type="text" value="${escapeHtml(a.label)}" required /></div>
        <div class="field"><label>이모지</label><input id="mActEmoji" class="input" type="text" value="${escapeHtml(a.emoji)}" required /></div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>하체 부담도</label>
          <select id="mActLegLoad" class="select">
            <option value="high" ${a.legLoad === 'high' ? 'selected' : ''}>높음 (high)</option>
            <option value="mid" ${a.legLoad === 'mid' ? 'selected' : ''}>보통 (mid)</option>
            <option value="low" ${a.legLoad === 'low' ? 'selected' : ''}>낮음 (low)</option>
          </select>
        </div>
        <div class="field"><label>추가 칼로리 (kcal)</label><input id="mActKcal" class="input" type="text" inputmode="numeric" value="${a.extraKcal}" required /></div>
      </div>
      <div class="grid-2" style="margin-top:12px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('actTypeModalForm').onsubmit = (e) => {
    e.preventDefault();
    const label = document.getElementById('mActLabel').value.trim();
    const emoji = document.getElementById('mActEmoji').value.trim() || '🏃';
    if (!label) return;
    const updated = { id: a.id, label, emoji, kind: 'duration', legLoad: document.getElementById('mActLegLoad').value, extraKcal: Math.max(0, parseInt(document.getElementById('mActKcal').value, 10) || 0) };
    if (isEdit) st.activityTypes[editIdx] = updated; else st.activityTypes.push(updated);
    saveState(st); closeModal(); showToast('활동 종류가 저장되었습니다.');
    if (onSaved) onSaved();
  };
}


export async function handleCheckAppUpdate() {
  const box = document.getElementById('updateStatusBox');
  const btn = document.getElementById('checkAppUpdateBtn');
  if (btn) { btn.disabled = true; btn.textContent = '확인 중...'; }
  const res = await checkForAppUpdate();
  if (btn) { btn.disabled = false; btn.textContent = '업데이트 확인'; }

  if (!res.ok) {
    if (box) {
      box.className = 'update-status-box';
      box.innerHTML = `<div>현재 버전: <strong>${escapeHtml(APP_INFO.version)}</strong></div><div class="dim" style="color:#fca5a5;margin-top:3px;">${escapeHtml(res.error)}</div>`;
    }
    showToast(res.error);
    return;
  }

  if (res.hasUpdate) {
    if (box) {
      box.className = 'update-status-box available';
      box.innerHTML = `
        <div style="color:var(--primary);font-weight:800;">새 버전 발견: ${escapeHtml(res.remoteVersion)} ${res.remoteBuildDate ? `(${escapeHtml(res.remoteBuildDate)})` : ''}</div>
        <div class="dim" style="margin-top:3px;">현재 ${escapeHtml(res.currentVersion)} → '강제 업데이트 로드'를 눌러 최신 버전을 적용하세요. (기록은 유지됩니다)</div>
      `;
    }
    showToast(`새 버전(${res.remoteVersion})이 있습니다.`);
  } else {
    if (box) {
      box.className = 'update-status-box';
      box.innerHTML = `
        <div style="color:var(--primary);font-weight:700;">최신 버전을 사용 중입니다 (${escapeHtml(res.currentVersion)})</div>
        <div class="dim" style="margin-top:3px;">캐시 갱신이 필요하면 오른쪽 '강제 업데이트 로드'를 눌러 최신 파일을 다시 받을 수 있습니다.</div>
      `;
    }
    showToast('이미 최신 버전입니다.');
  }
}

export function handleForceReloadApp() {
  showToast('캐시를 정리하고 최신 버전을 불러옵니다...');
  setTimeout(() => forceReloadApp(), 250);
}
