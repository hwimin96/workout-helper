import { getState, saveState } from '../storage.js';
import { ui } from '../state.js';
import {
  DAY_NAMES_KR, getTodayStr, getDayOfWeekFromDateStr, escapeHtml,
  openModal, closeModal, showToast
} from '../utils.js';
import {
  SUP_TIME_SLOTS, SUP_UNITS, getSupTimeLabel, getSupStatusLabel,
  getSortedSupplements, getDaySupplementCompletion, getSupplementStatistics
} from './supplement-analytics.js';

export function toggleSupplementDose(dateStr, doseKey) {
  const st = getState();
  if (!st.supplementLogs) st.supplementLogs = {};
  const { doses } = getDaySupplementCompletion(dateStr);
  const targetDose = doses.find(d => d.key === doseKey);

  if (!st.supplementLogs[dateStr]) {
    st.supplementLogs[dateStr] = {
      scheduleSnapshot: doses.map(d => ({
        key: d.key, supId: d.supId, name: d.name, brand: d.brand,
        dosage: d.dosage, unit: d.unit, slot: d.slot
      })),
      taken: {}
    };
  } else if (dateStr >= getTodayStr()) {
    // Keep today's snapshot synced with active schedule
    st.supplementLogs[dateStr].scheduleSnapshot = doses.map(d => ({
      key: d.key, supId: d.supId, name: d.name, brand: d.brand,
      dosage: d.dosage, unit: d.unit, slot: d.slot
    }));
  }

  const takenMap = st.supplementLogs[dateStr].taken;
  const isNowTaken = !Boolean(takenMap[doseKey]?.taken);
  if (isNowTaken) {
    const now = new Date();
    const at = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    takenMap[doseKey] = {
      taken: true,
      at,
      supId: targetDose?.supId || doseKey.split(':')[0],
      name: targetDose?.name || '',
      brand: targetDose?.brand || '',
      dosage: targetDose?.dosage || '1',
      unit: targetDose?.unit || '정',
      slot: targetDose?.slot || doseKey.split(':')[1] || 'morning'
    };
  } else {
    delete takenMap[doseKey];
  }
  saveState(st);
}

export function moveSupplementOrder(supId, dir) {
  const st = getState();
  const list = getSortedSupplements();
  const idx = list.findIndex(s => s.id === supId);
  const nxt = idx + dir;
  if (idx < 0 || nxt < 0 || nxt >= list.length) return;
  const tmp = list[idx];
  list[idx] = list[nxt];
  list[nxt] = tmp;
  list.forEach((s, i) => { s.order = i + 1; });
  st.supplements = list;
  saveState(st);
}

export function deleteSupplementById(supId) {
  const st = getState();
  st.supplements = (st.supplements || []).filter(s => s.id !== supId);
  saveState(st);
  showToast('영양제가 삭제되었습니다. (과거 복용 기록은 보존됩니다)');
}

export function renderSupplementsTab() {
  const seg = `
    <div class="segment-bar cols-3">
      <button type="button" class="segment-btn ${ui.supSubTab === 'today' ? 'active' : ''}" data-sup-sub="today">오늘 복용</button>
      <button type="button" class="segment-btn ${ui.supSubTab === 'manage' ? 'active' : ''}" data-sup-sub="manage">영양제 관리</button>
      <button type="button" class="segment-btn ${ui.supSubTab === 'stats' ? 'active' : ''}" data-sup-sub="stats">복용 통계</button>
    </div>
  `;
  if (ui.supSubTab === 'manage') return seg + renderSupplementManageView();
  if (ui.supSubTab === 'stats') return seg + renderSupplementStatsView();
  return seg + renderSupplementTodayView();
}

function renderSupplementTodayView() {
  const todayStr = getTodayStr();
  const dateStr = ui.supDate || todayStr;
  const dow = DAY_NAMES_KR[getDayOfWeekFromDateStr(dateStr)];
  const { doses, takenMap, takenCount, totalCount, rate } = getDaySupplementCompletion(dateStr);
  const pausedList = getSortedSupplements().filter(s => s.status === 'paused');

  const dateBar = `
    <div class="date-nav-bar">
      <button type="button" class="btn xs" data-sup-date-delta="-1" aria-label="이전 날짜">◀</button>
      <div class="date-nav-title">${escapeHtml(dateStr)} (${dow})</div>
      <button type="button" class="btn xs" data-sup-date-delta="1" aria-label="다음 날짜">▶</button>
      <button type="button" class="btn xs ${dateStr === todayStr ? 'primary' : ''}" id="supTodayBtn">오늘</button>
    </div>
  `;

  const progressCard = `
    <div class="card">
      <div class="flex-between" style="margin-bottom:4px;">
        <div>
          <strong style="font-size:15px;">${dateStr === todayStr ? '오늘의 복용 현황' : `${dateStr} 복용 현황`}</strong>
          <div class="dim">${totalCount > 0 ? `${takenCount} / ${totalCount}회 복용 완료` : '복용 예정 영양제 없음'}</div>
        </div>
        <span class="pill ${rate === 100 ? 'success' : 'primary'}">${rate !== null ? `${rate}%` : '-'}</span>
      </div>
      ${totalCount > 0 ? `<div class="progress-wrap"><div class="progress-fill ${rate === 100 ? 'success' : ''}" style="width:${rate}%"></div></div>` : ''}
    </div>
  `;

  let bodyHtml = '';
  if (totalCount === 0) {
    bodyHtml = `
      <div class="card" style="text-align:center;padding:22px 14px;">
        <p class="muted" style="margin:0 0 12px;">이 날짜에 복용할 영양제가 등록되어 있지 않습니다.</p>
        <button type="button" class="btn sm primary" id="openAddSupBtn">+ 영양제 등록하기</button>
      </div>
    `;
  } else {
    SUP_TIME_SLOTS.forEach(slot => {
      const slotDoses = doses.filter(d => d.slot === slot.id);
      if (slotDoses.length === 0) return;
      const slotDone = slotDoses.filter(d => takenMap[d.key]?.taken).length;
      bodyHtml += `
        <div class="sup-slot-section">
          <div class="sup-slot-title">
            <span>${slot.emoji} ${slot.label}</span>
            <span>${slotDone}/${slotDoses.length}</span>
          </div>
          ${slotDoses.map(d => {
            const isTaken = Boolean(takenMap[d.key]?.taken);
            const atTime = takenMap[d.key]?.at || '';
            return `
              <div class="sup-check-card ${isTaken ? 'taken' : ''}">
                <div style="min-width:0;flex:1;">
                  <div style="font-size:14px;font-weight:700;">
                    ${escapeHtml(d.name)}
                    ${d.brand ? `<span class="dim" style="font-weight:500;"> · ${escapeHtml(d.brand)}</span>` : ''}
                  </div>
                  <div class="dim">
                    ${escapeHtml(d.dosage)}${escapeHtml(d.unit)}
                    ${d.reminderTime ? ` · 알림 ${escapeHtml(d.reminderTime)}` : ''}
                    ${isTaken && atTime ? ` · ${escapeHtml(atTime)} 복용` : ''}
                  </div>
                  ${d.memo ? `<div class="dim" style="margin-top:2px;">메모: ${escapeHtml(d.memo)}</div>` : ''}
                  ${d.needRestock ? `<span class="pill warn" style="margin-top:4px;">재구매 필요${d.restockMemo ? `: ${escapeHtml(d.restockMemo)}` : ''}</span>` : ''}
                </div>
                <button type="button" class="sup-check-btn" data-sup-toggle="${escapeHtml(d.key)}" aria-label="${escapeHtml(d.name)} 복용 체크">${isTaken ? '✓' : '○'}</button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    });
  }

  let pausedHtml = '';
  if (pausedList.length > 0) {
    pausedHtml = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">일시 중단된 영양제 (${pausedList.length})</h3>
          <span class="pill warn">일시 중단</span>
        </div>
        ${pausedList.map(s => `
          <div class="sup-check-card paused" style="margin-bottom:6px;">
            <div>
              <div style="font-size:13.5px;font-weight:700;">${escapeHtml(s.name)}${s.brand ? ` · ${escapeHtml(s.brand)}` : ''}</div>
              <div class="dim">${escapeHtml(s.dosage)}${escapeHtml(s.unit)} · ${(s.times || []).map(getSupTimeLabel).join(', ')}</div>
            </div>
            <button type="button" class="btn xs" data-sup-edit="${escapeHtml(s.id)}">설정</button>
          </div>
        `).join('')}
      </div>
    `;
  }

  return dateBar + progressCard + bodyHtml + pausedHtml;
}

function renderSupplementManageView() {
  const list = getSortedSupplements();
  const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
  const notifPerm = notifSupported ? Notification.permission : 'unsupported';
  const permLabel = notifPerm === 'granted' ? '허용됨' : (notifPerm === 'denied' ? '차단됨' : (notifPerm === 'default' ? '미설정' : '미지원'));

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">등록된 영양제 (${list.length})</h3>
        <button type="button" class="btn xs primary" id="openAddSupBtn">+ 영양제 추가</button>
      </div>
      ${list.length === 0 ? `<p class="muted" style="margin:4px 0;">등록된 영양제가 없습니다. 복용 중인 영양제를 직접 등록해 관리해 보세요.</p>` : list.map((s, idx) => {
        const statusCls = s.status === 'active' ? 'success' : (s.status === 'paused' ? 'warn' : '');
        const timesTxt = (s.times || []).map(getSupTimeLabel).join(' · ');
        return `
          <div class="sup-manage-card">
            <div class="flex-between" style="margin-bottom:4px;">
              <strong style="font-size:14.5px;">${escapeHtml(s.name)} ${s.brand ? `<span class="dim" style="font-weight:500;">(${escapeHtml(s.brand)})</span>` : ''}</strong>
              <span class="pill ${statusCls}">${getSupStatusLabel(s.status)}</span>
            </div>
            <div class="dim" style="margin-bottom:4px;">
              1회 ${escapeHtml(s.dosage)}${escapeHtml(s.unit)} · 하루 ${(s.times || []).length}회 (${escapeHtml(timesTxt)})
            </div>
            <div class="dim" style="margin-bottom:6px;">
              기간: ${escapeHtml(s.startDate || '-')} ~ ${escapeHtml(s.endDate || '계속')}
              ${s.reminderTime ? ` · 알림 ${escapeHtml(s.reminderTime)}` : ''}
            </div>
            ${s.needRestock ? `<div style="margin-bottom:6px;"><span class="pill warn">재구매 필요${s.restockMemo ? ` · ${escapeHtml(s.restockMemo)}` : ''}</span></div>` : ''}
            ${s.memo ? `<div class="dim" style="margin-bottom:6px;">메모: ${escapeHtml(s.memo)}</div>` : ''}
            <div class="flex-row flex-wrap" style="gap:4px;">
              <button type="button" class="btn xs" data-sup-move="${escapeHtml(s.id)}" data-dir="-1" ${idx === 0 ? 'disabled style="opacity:0.4;"' : ''}>▲</button>
              <button type="button" class="btn xs" data-sup-move="${escapeHtml(s.id)}" data-dir="1" ${idx === list.length - 1 ? 'disabled style="opacity:0.4;"' : ''}>▼</button>
              <button type="button" class="btn xs" style="flex:1;" data-sup-edit="${escapeHtml(s.id)}">수정</button>
              <button type="button" class="btn xs danger" data-sup-del="${escapeHtml(s.id)}">삭제</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">복용 알림 설정 안내</h3>
        <span class="pill ${notifPerm === 'granted' ? 'success' : ''}">권한: ${permLabel}</span>
      </div>
      <div class="sup-notice-box" style="margin-bottom:10px;">
        <strong>GitHub Pages 정적 웹앱 알림 한계 안내:</strong><br/>
        별도 푸시 서버가 없는 브라우저 웹앱이므로, 복용 알림은 <strong>앱(브라우저 탭)이 열려 있는 동안</strong>에만 설정 시각에 맞춰 알림·토스트로 표시됩니다. 브라우저를 완전히 종료한 상태에서는 백그라운드 알림이 오지 않을 수 있습니다.
      </div>
      ${notifSupported && notifPerm !== 'granted' ? `
        <button type="button" class="btn sm primary block" id="requestSupNotifBtn">브라우저 알림 권한 요청</button>
      ` : (notifPerm === 'granted' ? `<div class="dim">알림 권한이 허용되어 있습니다. 각 영양제 수정 화면에서 알림 시각(HH:MM)을 지정할 수 있습니다.</div>` : `<div class="dim">현재 사용 중인 브라우저는 웹 알림 API를 지원하지 않습니다. 앱 내 화면 토스트로만 안내됩니다.</div>`)}
    </div>
  `;
}

function renderSupplementStatsView() {
  const stats = getSupplementStatistics(getTodayStr());

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">복용 완료율 및 연속 기록</h3>
      </div>
      <div class="stat-mini-grid">
        <div class="stat-mini-box">
          <div class="dim">주간 완료율</div>
          <div class="stat-mini-val" style="color:#93c5fd;">${stats.weekly.rate !== null ? `${stats.weekly.rate}%` : '-'}</div>
          <div class="dim">${stats.weekly.totalTaken}/${stats.weekly.totalScheduled}</div>
        </div>
        <div class="stat-mini-box">
          <div class="dim">월간 완료율</div>
          <div class="stat-mini-val" style="color:#6ee7b7;">${stats.monthly.rate !== null ? `${stats.monthly.rate}%` : '-'}</div>
          <div class="dim">${stats.monthly.totalTaken}/${stats.monthly.totalScheduled}</div>
        </div>
        <div class="stat-mini-box">
          <div class="dim">연속 복용</div>
          <div class="stat-mini-val">${stats.streak}일</div>
          <div class="dim">일정 있는 날 기준</div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">영양제별 복용 이력 (최근 30일)</h3>
      </div>
      ${stats.perSupplement.length === 0 ? `<p class="muted" style="margin:4px 0;">복용 이력이 없습니다.</p>` : stats.perSupplement.map(p => {
        const rate = p.scheduled > 0 ? Math.round((p.taken / p.scheduled) * 100) : null;
        return `
          <div class="tpl-ex-row">
            <div class="flex-between" style="font-size:13.5px;margin-bottom:4px;">
              <strong>${escapeHtml(p.name)} ${p.brand ? `<span class="dim">· ${escapeHtml(p.brand)}</span>` : ''}</strong>
              <span class="pill ${rate === 100 ? 'success' : ''}">${rate !== null ? `${rate}% (${p.taken}/${p.scheduled})` : '일정 없음'}</span>
            </div>
            ${rate !== null ? `<div class="progress-wrap" style="margin-bottom:4px;"><div class="progress-fill ${rate === 100 ? 'success' : ''}" style="width:${rate}%"></div></div>` : ''}
            <div class="dim">최근 복용일: ${p.lastTakenDate ? escapeHtml(p.lastTakenDate) : '기록 없음'} · 상태: ${getSupStatusLabel(p.status)}</div>
          </div>
        `;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">최근 14일 복용 누락 현황</h3>
      </div>
      ${stats.missedList.length === 0 ? `<p class="muted" style="margin:4px 0;">최근 14일간 예정된 복용 중 누락된 기록이 없습니다.</p>` : stats.missedList.map(m => `
        <div class="meal-item">
          <div>
            <div style="font-size:13px;font-weight:700;">${escapeHtml(m.date)} · ${m.count}건 미복용</div>
            <div class="dim">${escapeHtml(m.labels.join(', '))}</div>
          </div>
          <button type="button" class="btn xs" data-sup-jump-date="${escapeHtml(m.date)}">이동</button>
        </div>
      `).join('')}
    </div>
  `;
}

export function openSupplementModal(editId, onSaved) {
  const st = getState();
  const existing = editId ? (st.supplements || []).find(s => s.id === editId) : null;
  const s = existing || {
    id: `sup_${Date.now()}`,
    name: '',
    brand: '',
    dosage: '1',
    unit: '정',
    times: ['morning'],
    startDate: getTodayStr(),
    endDate: '',
    status: 'active',
    memo: '',
    needRestock: false,
    restockMemo: '',
    reminderTime: '',
    order: (st.supplements || []).length + 1
  };
  const timeSet = new Set(Array.isArray(s.times) ? s.times : ['morning']);

  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${existing ? '영양제 정보 수정' : '영양제 등록'}</h3>
    <form id="supModalForm">
      <div class="grid-2">
        <div class="field"><label for="supName">제품명 (필수)</label><input id="supName" class="input" type="text" value="${escapeHtml(s.name)}" placeholder="예: 오메가3" required /></div>
        <div class="field"><label for="supBrand">브랜드명</label><input id="supBrand" class="input" type="text" value="${escapeHtml(s.brand || '')}" placeholder="예: 나우푸드" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="supDosage">1회 복용량</label><input id="supDosage" class="input" type="text" value="${escapeHtml(s.dosage || '1')}" placeholder="1" required /></div>
        <div class="field">
          <label for="supUnit">복용 단위</label>
          <select id="supUnit" class="select">
            ${SUP_UNITS.map(u => `<option value="${u}" ${s.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label>복용 시간 (1개 이상 선택 · 선택한 수 = 하루 복용 횟수)</label>
        <div class="grid-2">
          ${SUP_TIME_SLOTS.map(slot => `
            <label class="checkbox-row" style="margin-bottom:2px;">
              <input type="checkbox" name="supTimes" value="${slot.id}" ${timeSet.has(slot.id) ? 'checked' : ''} />
              <span>${slot.emoji} ${slot.label}</span>
            </label>
          `).join('')}
        </div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="supStart">복용 시작일</label><input id="supStart" class="input" type="date" value="${escapeHtml(s.startDate || getTodayStr())}" required /></div>
        <div class="field"><label for="supEnd">복용 종료일 (선택)</label><input id="supEnd" class="input" type="date" value="${escapeHtml(s.endDate || '')}" /></div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label for="supStatus">복용 상태</label>
          <select id="supStatus" class="select">
            <option value="active" ${s.status === 'active' ? 'selected' : ''}>복용 중</option>
            <option value="paused" ${s.status === 'paused' ? 'selected' : ''}>일시 중단</option>
            <option value="ended" ${s.status === 'ended' ? 'selected' : ''}>복용 종료</option>
          </select>
        </div>
        <div class="field"><label for="supReminder">알림 시간 (선택)</label><input id="supReminder" class="input" type="time" value="${escapeHtml(s.reminderTime || '')}" /></div>
      </div>
      <div class="field"><label for="supMemo">복용 메모 (선택)</label><input id="supMemo" class="input" type="text" value="${escapeHtml(s.memo || '')}" placeholder="식후 복용 등 개인 메모" /></div>
      <label class="checkbox-row">
        <input type="checkbox" id="supNeedRestock" ${s.needRestock ? 'checked' : ''} />
        <span>재구매 필요 표시</span>
      </label>
      <div class="field"><label for="supRestockMemo">재구매 메모 (선택)</label><input id="supRestockMemo" class="input" type="text" value="${escapeHtml(s.restockMemo || '')}" placeholder="잔여 약 10일치 등" /></div>
      <div class="grid-2" style="margin-top:10px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);

  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('supModalForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('supName').value.trim();
    if (!name) { showToast('제품명을 입력해 주세요.'); return; }
    const times = Array.from(document.querySelectorAll('input[name="supTimes"]:checked')).map(el => el.value);
    if (times.length === 0) { showToast('복용 시간을 최소 1개 이상 선택해 주세요.'); return; }
    const startDate = document.getElementById('supStart').value || getTodayStr();
    const endDate = document.getElementById('supEnd').value || '';
    if (endDate && endDate < startDate) { showToast('종료일은 시작일 이후여야 합니다.'); return; }

    const record = {
      id: s.id,
      name,
      brand: document.getElementById('supBrand').value.trim(),
      dosage: document.getElementById('supDosage').value.trim() || '1',
      unit: document.getElementById('supUnit').value || '정',
      timesPerDay: times.length,
      times,
      startDate,
      endDate,
      status: document.getElementById('supStatus').value || 'active',
      memo: document.getElementById('supMemo').value.trim(),
      needRestock: document.getElementById('supNeedRestock').checked,
      restockMemo: document.getElementById('supRestockMemo').value.trim(),
      reminderTime: document.getElementById('supReminder').value || '',
      order: s.order || ((st.supplements || []).length + 1)
    };

    if (!Array.isArray(st.supplements)) st.supplements = [];
    if (existing) {
      const idx = st.supplements.findIndex(x => x.id === existing.id);
      if (idx >= 0) st.supplements[idx] = record;
    } else {
      st.supplements.push(record);
    }
    saveState(st);
    closeModal();
    showToast(existing ? '영양제 정보가 수정되었습니다.' : '영양제가 등록되었습니다.');
    if (onSaved) onSaved();
  };
}

// In-app reminder poller (fires only while browser tab is open)
const notifiedKeysToday = new Set();
export function startSupplementReminderPoller() {
  setInterval(() => {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const todayStr = getTodayStr();
    const { doses, takenMap } = getDaySupplementCompletion(todayStr);

    doses.forEach(d => {
      if (!d.reminderTime || d.reminderTime !== hhmm) return;
      if (takenMap[d.key]?.taken) return;
      const nKey = `${todayStr}:${d.supId}:${hhmm}`;
      if (notifiedKeysToday.has(nKey)) return;
      notifiedKeysToday.add(nKey);
      const msg = `영양제 복용 시간: ${d.name} (${d.dosage}${d.unit})`;
      showToast(msg);
      if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification('나의 운동 헬퍼 · 영양제 알림', { body: msg }); } catch (e) {}
      }
    });
  }, 30000);
}
