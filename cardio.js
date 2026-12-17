import { getState, saveState, ensureDailyLog } from '../storage.js';
import { escapeHtml, toOptNum, openModal, closeModal, showToast } from '../utils.js';
import { getMergedExerciseLibrary } from './exercise-library.js';

export function getCardioLogsForDate(dateStr) {
  const st = getState();
  const log = st.dailyLogs[dateStr];
  if (!log) return [];
  if (Array.isArray(log.cardioLogs)) return log.cardioLogs;
  // Backward compatibility with v4-v8 single cardio object
  if (log.cardio && log.cardio.done) {
    return [{
      id: 'legacy_cardio',
      exerciseId: 'lib_car_incline_walk',
      name: '유산소',
      minutes: Number(log.cardio.minutes) || 20,
      distance: null,
      speed: null,
      incline: null,
      kcal: null,
      avgHr: null,
      memo: log.cardio.memo || '',
      done: true
    }];
  }
  return [];
}

export function renderCardioSection(dateStr) {
  const logs = getCardioLogsForDate(dateStr);
  const totalMin = logs.reduce((a, c) => a + (Number(c.minutes) || 0), 0);
  const totalKcal = logs.reduce((a, c) => a + (Number(c.kcal) || 0), 0);

  return `
    <div class="card" style="margin-top:12px;">
      <div class="card-header">
        <h3 class="card-title">유산소 기록 ${logs.length > 0 ? `(${totalMin}분${totalKcal > 0 ? ` · ${totalKcal}kcal` : ''})` : ''}</h3>
        <button type="button" class="btn xs primary" id="openAddCardioModalBtn">+ 유산소 추가</button>
      </div>
      ${logs.length === 0 ? `<p class="dim" style="margin:4px 0;">트레드밀·실내 자전거·스텝밀 등 유산소 운동을 별도로 기록할 수 있습니다.</p>` : logs.map(c => {
        const meta = [];
        if (c.minutes) meta.push(`${c.minutes}분`);
        if (c.distance != null) meta.push(`${c.distance}km`);
        if (c.speed != null) meta.push(`속도 ${c.speed}`);
        if (c.incline != null) meta.push(`경사 ${c.incline}%`);
        if (c.kcal != null) meta.push(`${c.kcal}kcal`);
        if (c.avgHr != null) meta.push(`심박 ${c.avgHr}bpm`);
        return `
          <div class="meal-item">
            <div>
              <div style="font-size:14px;font-weight:700;">🏃 ${escapeHtml(c.name)}</div>
              <div class="dim">${escapeHtml(meta.join(' · '))}${c.memo ? ` · ${escapeHtml(c.memo)}` : ''}</div>
            </div>
            <div class="flex-row" style="gap:4px;">
              <button type="button" class="btn xs" data-edit-cardio="${escapeHtml(c.id)}">수정</button>
              <button type="button" class="btn xs danger" data-del-cardio="${escapeHtml(c.id)}">삭제</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function openCardioRecordModal(dateStr, editId, onSaved) {
  const cardioLib = getMergedExerciseLibrary(false).filter(e => e.isCardio || e.category === 'cardio');
  const existing = editId ? getCardioLogsForDate(dateStr).find(c => c.id === editId) : null;
  const c = existing || {
    id: `car_${Date.now()}`,
    exerciseId: cardioLib[0]?.id || 'lib_car_incline_walk',
    name: cardioLib[0]?.name || '경사 걷기',
    minutes: 20,
    distance: '',
    speed: '',
    incline: '',
    kcal: '',
    avgHr: '',
    memo: '',
    done: true
  };

  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${existing ? '유산소 기록 수정' : '유산소 운동 기록'}</h3>
    <form id="cardioRecordModalForm">
      <div class="field">
        <label>유산소 종목</label>
        <select id="carExSel" class="select">
          ${cardioLib.map(item => `<option value="${escapeHtml(item.id)}" ${item.id === c.exerciseId ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}
        </select>
      </div>
      <div class="grid-2">
        <div class="field"><label>운동 시간 (분)</label><input id="carMin" class="input" type="text" inputmode="numeric" value="${c.minutes ?? 20}" required /></div>
        <div class="field"><label>거리 (km · 선택)</label><input id="carDist" class="input" type="text" inputmode="decimal" value="${c.distance ?? ''}" placeholder="3.5" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>속도 (km/h · 선택)</label><input id="carSpeed" class="input" type="text" inputmode="decimal" value="${c.speed ?? ''}" placeholder="6.0" /></div>
        <div class="field"><label>경사도 (% · 선택)</label><input id="carInc" class="input" type="text" inputmode="decimal" value="${c.incline ?? ''}" placeholder="8" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>소모 칼로리 (kcal)</label><input id="carKcal" class="input" type="text" inputmode="numeric" value="${c.kcal ?? ''}" placeholder="220" /></div>
        <div class="field"><label>평균 심박수 (bpm · 선택)</label><input id="carHr" class="input" type="text" inputmode="numeric" value="${c.avgHr ?? ''}" placeholder="130" /></div>
      </div>
      <div class="field"><label>메모</label><input id="carMemo" class="input" type="text" value="${escapeHtml(c.memo || '')}" placeholder="컨디션, 호흡 등" /></div>
      <div class="grid-2" style="margin-top:10px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);

  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('cardioRecordModalForm').onsubmit = (e) => {
    e.preventDefault();
    const st = getState();
    const sel = document.getElementById('carExSel');
    const exId = sel.value;
    const exName = sel.options[sel.selectedIndex]?.text || '유산소';
    const record = {
      id: c.id === 'legacy_cardio' ? `car_${Date.now()}` : c.id,
      exerciseId: exId,
      name: exName,
      minutes: Math.max(1, parseInt(document.getElementById('carMin').value, 10) || 20),
      distance: toOptNum(document.getElementById('carDist').value),
      speed: toOptNum(document.getElementById('carSpeed').value),
      incline: toOptNum(document.getElementById('carInc').value),
      kcal: toOptNum(document.getElementById('carKcal').value),
      avgHr: toOptNum(document.getElementById('carHr').value),
      memo: document.getElementById('carMemo').value.trim(),
      done: true
    };
    const log = ensureDailyLog(dateStr);
    if (!Array.isArray(log.cardioLogs)) log.cardioLogs = [];
    if (existing && existing.id !== 'legacy_cardio') {
      const idx = log.cardioLogs.findIndex(x => x.id === existing.id);
      if (idx >= 0) log.cardioLogs[idx] = record;
    } else {
      log.cardioLogs.push(record);
    }
    log.cardio = { done: true, minutes: record.minutes, memo: record.memo };
    saveState(st);
    closeModal();
    showToast(`${exName} ${record.minutes}분이 저장되었습니다.`);
    if (onSaved) onSaved();
  };
}
