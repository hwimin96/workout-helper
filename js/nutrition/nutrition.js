import { getState, saveState, ensureDailyLog } from '../storage.js';
import { MEAL_SLOTS, ui } from '../state.js';
import { escapeHtml, openModal, closeModal, showToast } from '../utils.js';
import { getEffectiveNutrition, getDailyMacroTotals, getWeeklyNutritionStats } from './nutrition-analysis.js';
import { getWeightSummary } from '../body/body-analysis.js';
import { renderSupplementsTab } from '../supplements/supplements.js';
import { getDaySupplementCompletion, getSupTimeLabel } from '../supplements/supplement-analytics.js';

export function renderRecordDietView() {
  const seg = `
    <div class="segment-bar cols-4">
      <button type="button" class="segment-btn ${ui.dietSubTab === 'overview' ? 'active' : ''}" data-diet-sub="overview">일일 현황</button>
      <button type="button" class="segment-btn ${ui.dietSubTab === 'meals' ? 'active' : ''}" data-diet-sub="meals">식단 기록</button>
      <button type="button" class="segment-btn ${ui.dietSubTab === 'analysis' ? 'active' : ''}" data-diet-sub="analysis">영양소 분석</button>
      <button type="button" class="segment-btn ${ui.dietSubTab === 'supplements' ? 'active' : ''}" data-diet-sub="supplements">💊 영양제</button>
    </div>
  `;
  if (ui.dietSubTab === 'meals') return seg + renderDietMealsSubView();
  if (ui.dietSubTab === 'analysis') return seg + renderDietAnalysisSubView();
  if (ui.dietSubTab === 'supplements') return seg + renderSupplementsTab();
  return seg + renderDietOverviewSubView();
}

// 4-5: Integrated Daily Intake Overview (Food + Supplements separated cleanly)
function renderDietOverviewSubView() {
  const eff = getEffectiveNutrition(ui.selectedDate);
  const targets = eff.target;
  const totals = getDailyMacroTotals(ui.selectedDate);
  const remainKcal = targets.kcal - totals.kcal;
  const kcalPct = Math.min(100, Math.round((totals.kcal / Math.max(1, targets.kcal)) * 100));
  const protPct = Math.min(100, Math.round((totals.protein / Math.max(1, targets.protein)) * 100));
  const carbPct = Math.min(100, Math.round((totals.carbs / Math.max(1, targets.carbs)) * 100));
  const fatPct = Math.min(100, Math.round((totals.fat / Math.max(1, targets.fat)) * 100));

  const supData = getDaySupplementCompletion(ui.selectedDate);

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">오늘의 식단 섭취 현황</h3>
        <button type="button" class="btn xs primary" data-diet-sub="meals">+ 식단 입력</button>
      </div>
      <div class="flex-between" style="margin-bottom:4px;">
        <div>
          <span style="font-size:20px;font-weight:800;">${totals.kcal.toLocaleString()}</span>
          <span class="muted"> / ${targets.kcal.toLocaleString()}kcal (${kcalPct}%)</span>
        </div>
        <span class="pill ${remainKcal < 0 ? 'warn' : 'primary'}">
          ${remainKcal >= 0 ? `${remainKcal.toLocaleString()} 남음` : `${Math.abs(remainKcal).toLocaleString()} 초과`}
        </span>
      </div>
      <div class="progress-wrap" style="margin-bottom:10px;"><div class="progress-fill ${remainKcal < 0 ? 'warn' : ''}" style="width:${kcalPct}%"></div></div>

      <div class="grid-3" style="margin-bottom:8px;font-size:12px;">
        <div>
          <div class="flex-between"><span>단백질</span><strong>${totals.protein}/${targets.protein}g</strong></div>
          <div class="progress-wrap"><div class="progress-fill success" style="width:${protPct}%"></div></div>
        </div>
        <div>
          <div class="flex-between"><span>탄수</span><strong>${totals.carbs}/${targets.carbs}g</strong></div>
          <div class="progress-wrap"><div class="progress-fill" style="width:${carbPct}%"></div></div>
        </div>
        <div>
          <div class="flex-between"><span>지방</span><strong>${totals.fat}/${targets.fat}g</strong></div>
          <div class="progress-wrap"><div class="progress-fill warn" style="width:${fatPct}%"></div></div>
        </div>
      </div>

      <div class="water-inline">
        <span style="font-size:13px;">수분 <strong>${(totals.water / 1000).toFixed(2)}L</strong> <span class="dim">· 목표 ${escapeHtml(eff.reason)}</span></span>
        <div class="flex-row" style="gap:5px;">
          <button type="button" class="btn xs" data-water-delta="250">+250</button>
          <button type="button" class="btn xs primary" data-water-delta="500">+500</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">💊 오늘의 영양제 복용 현황</h3>
        <div class="flex-row" style="gap:5px;">
          <span class="pill ${supData.rate === 100 ? 'success' : 'primary'}">${supData.rate !== null ? `${supData.rate}% (${supData.takenCount}/${supData.totalCount})` : '없음'}</span>
          <button type="button" class="btn xs" data-diet-sub="supplements">관리</button>
        </div>
      </div>
      ${supData.totalCount > 0 ? `<div class="progress-wrap" style="margin-bottom:10px;"><div class="progress-fill ${supData.rate === 100 ? 'success' : ''}" style="width:${supData.rate}%"></div></div>` : ''}
      ${supData.totalCount === 0 ? `
        <p class="muted" style="margin:4px 0 8px;">이 날짜에 복용할 영양제가 없습니다.</p>
        <button type="button" class="btn xs primary" id="openAddSupBtn">+ 영양제 등록</button>
      ` : supData.doses.map(d => {
        const isTaken = Boolean(supData.takenMap[d.key]?.taken);
        return `
          <div class="sup-check-card ${isTaken ? 'taken' : ''}">
            <div style="min-width:0;flex:1;">
              <div style="font-size:13.5px;font-weight:700;">${escapeHtml(d.name)} <span class="dim">· ${getSupTimeLabel(d.slot)}</span></div>
              <div class="dim">${escapeHtml(d.dosage)}${escapeHtml(d.unit)}${d.brand ? ` · ${escapeHtml(d.brand)}` : ''}</div>
            </div>
            <button type="button" class="sup-check-btn" data-sup-toggle-date="${escapeHtml(ui.selectedDate)}" data-sup-toggle="${escapeHtml(d.key)}" aria-label="${escapeHtml(d.name)} 체크">${isTaken ? '✓' : '○'}</button>
          </div>
        `;
      }).join('')}
      <div class="dim" style="margin-top:6px;">※ 영양제 복용 기록은 식단 칼로리·탄단지 통계와 별도로 관리됩니다.</div>
    </div>
  `;
}

// 4-1: Diet Meals Sub-view
function renderDietMealsSubView() {
  const st = getState();
  const eff = getEffectiveNutrition(ui.selectedDate);
  const targets = eff.target;
  const totals = getDailyMacroTotals(ui.selectedDate);
  const log = st.dailyLogs[ui.selectedDate] || { meals: [], water: 0 };
  const allMeals = log.meals || [];
  const slotMeals = allMeals.filter(m => (m.slot || 'snack') === ui.selectedMealSlot);
  const remainKcal = targets.kcal - totals.kcal;
  const kcalPct = Math.min(100, Math.round((totals.kcal / Math.max(1, targets.kcal)) * 100));
  const slotObj = MEAL_SLOTS.find(s => s.id === ui.selectedMealSlot) || MEAL_SLOTS[0];

  const slotSummaries = MEAL_SLOTS.map(s => {
    const list = allMeals.filter(m => (m.slot || 'snack') === s.id);
    if (list.length === 0) return '';
    const sk = list.reduce((a, m) => a + (Number(m.kcal) || 0), 0);
    const sp = list.reduce((a, m) => a + (Number(m.protein) || 0), 0);
    return `
      <button type="button" class="check-item checked" data-meal-slot="${s.id}">
        <span style="font-size:13px;font-weight:700;">✓ ${s.label} (${list.length}건)</span>
        <span class="dim" style="color:#a7f3d0;">${sk.toLocaleString()}kcal · 단 ${sp}g</span>
      </button>
    `;
  }).join('');

  return `
    <div class="card">
      <div class="flex-between" style="margin-bottom:4px;">
        <div>
          <span style="font-size:18px;font-weight:800;">${totals.kcal.toLocaleString()}</span>
          <span class="muted"> / ${targets.kcal.toLocaleString()}kcal</span>
        </div>
        <span class="pill ${remainKcal < 0 ? 'warn' : 'primary'}">
          ${remainKcal >= 0 ? `${remainKcal.toLocaleString()} 남음` : `${Math.abs(remainKcal).toLocaleString()} 초과`}
        </span>
      </div>
      <div class="progress-wrap" style="margin-bottom:8px;"><div class="progress-fill ${remainKcal < 0 ? 'warn' : ''}" style="width:${kcalPct}%"></div></div>

      <div class="flex-between dim" style="margin-bottom:6px;">
        <span>목표: ${escapeHtml(eff.reason)}</span>
        <div class="flex-row" style="gap:4px;">
          ${['upper', 'lower', 'rest'].map(k => `<button type="button" class="btn xs ${eff.type === k ? 'primary' : ''}" style="min-height:28px;padding:2px 7px;" data-diet-override="${k}">${k === 'upper' ? '상체' : (k === 'lower' ? '하체' : '휴식')}</button>`).join('')}
        </div>
      </div>

      <div class="water-inline">
        <span style="font-size:13px;">수분 <strong>${(totals.water / 1000).toFixed(2)}L</strong></span>
        <div class="flex-row" style="gap:5px;">
          <button type="button" class="btn xs" data-water-delta="250">+250</button>
          <button type="button" class="btn xs primary" data-water-delta="500">+500</button>
          <button type="button" class="btn xs" data-water-delta="-250">-250</button>
        </div>
      </div>
    </div>

    <div class="meal-slot-bar">
      ${MEAL_SLOTS.map(s => `<button type="button" class="meal-slot-btn ${ui.selectedMealSlot === s.id ? 'active' : ''}" data-meal-slot="${s.id}">${s.label}</button>`).join('')}
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">${slotObj.label} 기록</h3>
        <div class="flex-row" style="gap:5px;">
          <button type="button" class="btn xs" id="manageMealPresetsBtn">프리셋</button>
          <button type="button" class="btn xs primary" id="openCustomMealModalBtn">+ 직접 입력</button>
        </div>
      </div>
      <div class="preset-scroll" style="margin-bottom:10px;">
        ${(st.mealPresets || []).map((p, idx) => `
          <button type="button" class="preset-chip" data-preset-idx="${idx}">
            <span class="preset-name">${escapeHtml(p.name)}</span>
            <span class="preset-sub">${p.kcal}kcal · 단${p.protein} 탄${p.carbs || 0} 지${p.fat || 0}</span>
          </button>
        `).join('')}
      </div>
      ${slotMeals.length > 0 ? slotMeals.map(m => `
        <div class="meal-item">
          <div>
            <div style="font-size:14px;font-weight:700;">${escapeHtml(m.name)} ${m.amount ? `<span class="dim">(${escapeHtml(m.amount)})</span>` : ''}</div>
            <div class="dim">${m.kcal}kcal · 단 ${m.protein}g · 탄 ${m.carbs || 0}g · 지 ${m.fat || 0}g${m.memo ? ` · ${escapeHtml(m.memo)}` : ''}</div>
          </div>
          <button type="button" class="btn xs danger" data-del-meal="${escapeHtml(m.id)}">삭제</button>
        </div>
      `).join('') : `<div class="dim">위 퀵 식단을 탭하거나 직접 입력해 ${slotObj.label}을 기록하세요.</div>`}
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">하루 식단 요약</h3>
        <button type="button" class="btn xs" id="copyYesterdayDietBtn">어제와 같게</button>
      </div>
      ${slotSummaries || `<p class="muted" style="margin:4px 0;">아직 기록된 끼니가 없습니다.</p>`}
    </div>
  `;
}

// 4-1: Nutrition Analysis Sub-view
function renderDietAnalysisSubView() {
  const eff = getEffectiveNutrition(ui.selectedDate);
  const targets = eff.target;
  const totals = getDailyMacroTotals(ui.selectedDate);
  const protPct = Math.min(100, Math.round((totals.protein / Math.max(1, targets.protein)) * 100));
  const carbPct = Math.min(100, Math.round((totals.carbs / Math.max(1, targets.carbs)) * 100));
  const fatPct = Math.min(100, Math.round((totals.fat / Math.max(1, targets.fat)) * 100));
  const weekly = getWeeklyNutritionStats(ui.selectedDate);
  const wSum = getWeightSummary('30');

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">${escapeHtml(ui.selectedDate)} 탄단지 분석</h3>
        <span class="dim">${escapeHtml(eff.reason)}</span>
      </div>
      <div style="margin-bottom:8px;">
        <div class="flex-between" style="font-size:13px;"><span>단백질</span><strong>${totals.protein}g / ${targets.protein}g (${protPct}%)</strong></div>
        <div class="progress-wrap"><div class="progress-fill success" style="width:${protPct}%"></div></div>
      </div>
      <div style="margin-bottom:8px;">
        <div class="flex-between" style="font-size:13px;"><span>탄수화물</span><strong>${totals.carbs}g / ${targets.carbs}g (${carbPct}%)</strong></div>
        <div class="progress-wrap"><div class="progress-fill" style="width:${carbPct}%"></div></div>
      </div>
      <div>
        <div class="flex-between" style="font-size:13px;"><span>지방</span><strong>${totals.fat}g / ${targets.fat}g (${fatPct}%)</strong></div>
        <div class="progress-wrap"><div class="progress-fill warn" style="width:${fatPct}%"></div></div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">주간 영양 분석 (최근 7일)</h3>
        <span class="dim">${weekly.loggedDays}일 기록</span>
      </div>
      ${weekly.loggedDays === 0 ? `<p class="muted" style="margin:4px 0;">최근 7일 식단 기록이 부족합니다.</p>` : `
        <div class="stat-mini-grid">
          <div class="stat-mini-box"><div class="dim">평균 칼로리</div><div class="stat-mini-val">${weekly.avgKcal}</div></div>
          <div class="stat-mini-box"><div class="dim">평균 단백질</div><div class="stat-mini-val" style="color:#6ee7b7;">${weekly.avgProt}g</div></div>
          <div class="stat-mini-box"><div class="dim">칼로리 달성</div><div class="stat-mini-val">${weekly.kcalRate}%</div></div>
        </div>
        <div class="dim" style="margin-bottom:8px;">평균 탄수화물 ${weekly.avgCarbs}g · 지방 ${weekly.avgFat}g · 단백질 달성률 ${weekly.protRate}%</div>
        ${weekly.days.map(d => {
          const pct = Math.min(100, Math.round((d.kcal / Math.max(1, d.targetKcal)) * 100));
          return `
            <div class="bar-chart-row">
              <span style="width:24px;font-weight:700;">${d.dow}</span>
              <div class="bar-chart-track"><div class="progress-fill ${d.kcal > d.targetKcal ? 'warn' : ''}" style="width:${pct}%"></div></div>
              <span style="width:68px;text-align:right;" class="dim">${d.kcal > 0 ? `${d.kcal}kcal` : '-'}</span>
            </div>
          `;
        }).join('')}
        <div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--border);font-size:12.5px;">
          ${wSum.hasData && weekly.loggedDays >= 3
            ? `체중-영양 연계: 7일 평균 섭취 <strong>${weekly.avgKcal}kcal</strong> · 7일 평균 체중 <strong>${wSum.ma7}kg</strong> ${wSum.weeklyDelta != null ? `(전주 대비 ${wSum.weeklyDelta > 0 ? '+' : ''}${wSum.weeklyDelta}kg)` : ''}`
            : `<span class="dim">체중-영양 연계 분석을 위해 최소 3일 이상의 식단과 체중 기록이 필요합니다.</span>`}
        </div>
      `}
    </div>
  `;
}

export function openCustomMealModal(onSaved) {
  const slotObj = MEAL_SLOTS.find(s => s.id === ui.selectedMealSlot) || MEAL_SLOTS[0];
  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${slotObj.label} 직접 입력 (${escapeHtml(ui.selectedDate)})</h3>
    <form id="customMealModalForm">
      <div class="grid-2">
        <div class="field"><label for="mMealName">음식 이름</label><input id="mMealName" class="input" type="text" placeholder="소고기 덮밥" required /></div>
        <div class="field"><label for="mMealAmount">섭취량 (선택)</label><input id="mMealAmount" class="input" type="text" placeholder="1인분 / 200g" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="mMealKcal">칼로리 (kcal)</label><input id="mMealKcal" class="input" type="text" inputmode="numeric" placeholder="550" required /></div>
        <div class="field"><label for="mMealProt">단백질 (g)</label><input id="mMealProt" class="input" type="text" inputmode="numeric" placeholder="40" required /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="mMealCarbs">탄수화물 (g)</label><input id="mMealCarbs" class="input" type="text" inputmode="numeric" placeholder="60" value="0" /></div>
        <div class="field"><label for="mMealFat">지방 (g)</label><input id="mMealFat" class="input" type="text" inputmode="numeric" placeholder="12" value="0" /></div>
      </div>
      <div class="field"><label for="mMealMemo">메모 (선택)</label><input id="mMealMemo" class="input" type="text" placeholder="외식, 소스 제외 등" /></div>
      <label class="checkbox-row"><input type="checkbox" id="mMealSavePreset" /><span>즐겨찾기 프리셋에 저장</span></label>
      <div class="grid-2" style="margin-top:8px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">추가</button>
      </div>
    </form>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('customMealModalForm').onsubmit = (e) => {
    e.preventDefault();
    const st = getState();
    const name = document.getElementById('mMealName').value.trim();
    if (!name) return;
    const amount = document.getElementById('mMealAmount').value.trim();
    const kcal = Math.max(0, parseInt(document.getElementById('mMealKcal').value, 10) || 0);
    const protein = Math.max(0, parseInt(document.getElementById('mMealProt').value, 10) || 0);
    const carbs = Math.max(0, parseInt(document.getElementById('mMealCarbs').value, 10) || 0);
    const fat = Math.max(0, parseInt(document.getElementById('mMealFat').value, 10) || 0);
    const memo = document.getElementById('mMealMemo').value.trim();
    const saveAsPreset = document.getElementById('mMealSavePreset')?.checked;

    const log = ensureDailyLog(ui.selectedDate);
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    log.meals.push({ id: `m_${Date.now()}`, name, amount, kcal, protein, carbs, fat, memo, time: timeStr, slot: ui.selectedMealSlot });
    if (saveAsPreset) st.mealPresets.push({ id: `mp_${Date.now()}`, name, kcal, protein, carbs, fat });
    saveState(st);
    closeModal();
    showToast(saveAsPreset ? '식단 추가 및 프리셋 저장됨' : '식단이 추가되었습니다.');
    if (onSaved) onSaved();
  };
}

export function openMealPresetsModal(onClose) {
  const renderList = () => {
    const st = getState();
    openModal(`
      <div class="flex-between" style="margin-bottom:10px;">
        <h3 style="margin:0;font-size:16px;">퀵 식단 프리셋 관리</h3>
        <button type="button" class="btn xs primary" id="mpAddNewBtn">+ 추가</button>
      </div>
      <div style="margin-bottom:12px;">
        ${(st.mealPresets || []).map((p, idx) => `
          <div class="meal-item">
            <div>
              <div style="font-size:13px;font-weight:700;">${escapeHtml(p.name)}</div>
              <div class="dim">${p.kcal}kcal · 단${p.protein} 탄${p.carbs || 0} 지${p.fat || 0}</div>
            </div>
            <div class="flex-row" style="gap:4px;">
              <button type="button" class="btn xs" data-mp-edit="${idx}">수정</button>
              <button type="button" class="btn xs danger" data-mp-del="${idx}">삭제</button>
            </div>
          </div>
        `).join('') || '<p class="muted">등록된 프리셋이 없습니다.</p>'}
      </div>
      <button type="button" class="btn block" id="modalCancelBtn">닫기</button>
    `);
    document.getElementById('modalCancelBtn').onclick = () => { closeModal(); if (onClose) onClose(); };
    document.getElementById('mpAddNewBtn').onclick = () => openMealPresetFormModal(null, renderList);
    document.querySelectorAll('[data-mp-edit]').forEach(b => { b.onclick = () => openMealPresetFormModal(Number(b.dataset.mpEdit), renderList); });
    document.querySelectorAll('[data-mp-del]').forEach(b => { b.onclick = () => { st.mealPresets.splice(Number(b.dataset.mpDel), 1); saveState(st); renderList(); }; });
  };
  renderList();
}

function openMealPresetFormModal(editIdx, onDone) {
  const st = getState();
  const isEdit = editIdx !== null && editIdx !== undefined;
  const p = isEdit ? st.mealPresets[editIdx] : { id: `mp_${Date.now()}`, name: '', kcal: 300, protein: 25, carbs: 30, fat: 8 };
  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${isEdit ? '프리셋 수정' : '새 프리셋 추가'}</h3>
    <form id="mpForm">
      <div class="field"><label>메뉴명</label><input id="mpName" class="input" type="text" value="${escapeHtml(p.name)}" required /></div>
      <div class="grid-2">
        <div class="field"><label>칼로리 (kcal)</label><input id="mpKcal" class="input" type="text" inputmode="numeric" value="${p.kcal}" required /></div>
        <div class="field"><label>단백질 (g)</label><input id="mpProt" class="input" type="text" inputmode="numeric" value="${p.protein}" required /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>탄수화물 (g)</label><input id="mpCarbs" class="input" type="text" inputmode="numeric" value="${p.carbs || 0}" /></div>
        <div class="field"><label>지방 (g)</label><input id="mpFat" class="input" type="text" inputmode="numeric" value="${p.fat || 0}" /></div>
      </div>
      <div class="grid-2" style="margin-top:12px;">
        <button type="button" class="btn" id="mpBackBtn">뒤로</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);
  document.getElementById('mpBackBtn').onclick = onDone;
  document.getElementById('mpForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('mpName').value.trim();
    if (!name) return;
    const updated = {
      id: p.id, name,
      kcal: Math.max(0, parseInt(document.getElementById('mpKcal').value, 10) || 0),
      protein: Math.max(0, parseInt(document.getElementById('mpProt').value, 10) || 0),
      carbs: Math.max(0, parseInt(document.getElementById('mpCarbs').value, 10) || 0),
      fat: Math.max(0, parseInt(document.getElementById('mpFat').value, 10) || 0)
    };
    if (isEdit) st.mealPresets[editIdx] = updated; else st.mealPresets.push(updated);
    saveState(st); onDone();
  };
}
