import { getState } from '../storage.js';
import { ui } from '../state.js';
import { escapeHtml, roundNum } from '../utils.js';
import { getLatestMetricValue, getBodySeries, renderMetricSvgChart } from './body-analysis.js';
import { renderInbodyView } from './inbody.js';

export function renderBodyTabView() {
  const st = getState();
  const s = st.settings;
  const latestW = getLatestMetricValue('weight');
  const latestSmm = getLatestMetricValue('smm');
  const latestBf = getLatestMetricValue('bodyFatPct');
  const latestWaist = getLatestMetricValue('waist');

  const topSummary = `
    <div class="body-summary-line">
      <span>체중 <strong>${latestW ? latestW.value : s.currentWeight}kg</strong></span>
      <span class="dim">·</span>
      <span>근육 ${latestSmm ? `${latestSmm.value}kg` : '-'}</span>
      <span class="dim">·</span>
      <span>체지방 ${latestBf ? `${latestBf.value}%` : '-'}</span>
      <span class="dim">·</span>
      <span class="muted">허리 ${latestWaist ? `${latestWaist.value}cm` : '-'}</span>
    </div>
    <div class="segment-bar cols-3">
      <button type="button" class="segment-btn ${ui.bodySubView === 'records' ? 'active' : ''}" data-body-sub="records">신체 기록</button>
      <button type="button" class="segment-btn ${ui.bodySubView === 'inbody' ? 'active' : ''}" data-body-sub="inbody">인바디</button>
      <button type="button" class="segment-btn ${ui.bodySubView === 'analysis' ? 'active' : ''}" data-body-sub="analysis">변화 분석</button>
    </div>
  `;

  if (ui.bodySubView === 'inbody') {
    return topSummary + renderInbodyView();
  }

  if (ui.bodySubView === 'analysis') {
    const p = ui.bodyPeriod;
    const wSeries = getBodySeries('weight', p).filtered;
    const smmSeries = getBodySeries('smm', p).filtered;
    const bfSeries = getBodySeries('bodyFatPct', p).filtered;
    const bfmSeries = getBodySeries('bodyFatMass', p).filtered;
    const waistSeries = getBodySeries('waist', p).filtered;

    // Positive recomp interpretation
    let interpHtml = '';
    if (wSeries.length >= 2 && smmSeries.length >= 2) {
      const wDiff = roundNum(wSeries[wSeries.length - 1].value - wSeries[0].value);
      const smmDiff = roundNum(smmSeries[smmSeries.length - 1].value - smmSeries[0].value);
      if (wDiff <= 0 && smmDiff >= 0) {
        interpHtml = `<div class="rec-item success" style="margin-bottom:10px;">체중이 ${wDiff}kg 변화하는 동안 골격근량이 ${smmDiff > 0 ? `+${smmDiff}kg 증가` : '유지'}되어 이상적인 리컴프 흐름입니다.</div>`;
      }
    }

    return topSummary + `
      <div class="segment-bar cols-4">
        ${[['7', '7일'], ['30', '30일'], ['90', '90일'], ['all', '전체']].map(([val, lbl]) => `
          <button type="button" class="segment-btn ${p === val ? 'active' : ''}" data-body-period="${val}">${lbl}</button>
        `).join('')}
      </div>
      ${interpHtml}
      ${renderMetricSvgChart({ title: '체중 변화 (7일 이동평균)', unit: 'kg', series: wSeries, color: '#3b82f6', targetBand: { min: s.targetWeightMin, max: s.targetWeightMax }, showMa7: true })}
      ${renderMetricSvgChart({ title: '골격근량 변화', unit: 'kg', series: smmSeries, color: '#10b981' })}
      ${renderMetricSvgChart({ title: '체지방률 변화', unit: '%', series: bfSeries, color: '#f59e0b' })}
      ${renderMetricSvgChart({ title: '체지방량 변화', unit: 'kg', series: bfmSeries, color: '#ef4444' })}
      ${renderMetricSvgChart({ title: '허리둘레 변화', unit: 'cm', series: waistSeries, color: '#8b5cf6' })}
    `;
  }

  // Default: 'records'
  const existing = st.bodyLogs?.[ui.selectedDate] || {};
  const bodyDatesDesc = Object.keys(st.bodyLogs || {}).sort().reverse();

  return topSummary + `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">신체 기록 입력</h3>
        <span class="dim">측정한 항목만 입력</span>
      </div>
      <form id="bodyLogForm">
        <div class="grid-2">
          <div class="field"><label for="bodyDateInput">측정 날짜</label><input id="bodyDateInput" class="input" type="date" value="${ui.selectedDate}" required /></div>
          <div class="field"><label for="bodyWeightInput">체중 (kg)</label><input id="bodyWeightInput" class="input" type="text" inputmode="decimal" value="${existing.weight ?? ''}" placeholder="${latestW ? latestW.value : s.currentWeight}" /></div>
        </div>
        <div class="grid-3">
          <div class="field"><label for="bodyBfInput">체지방률 (%)</label><input id="bodyBfInput" class="input" type="text" inputmode="decimal" value="${existing.bodyFatPct ?? ''}" placeholder="15.0" /></div>
          <div class="field"><label for="bodySmmInput">골격근량 (kg)</label><input id="bodySmmInput" class="input" type="text" inputmode="decimal" value="${existing.smm ?? ''}" placeholder="35.0" /></div>
          <div class="field"><label for="bodyBfmInput">체지방량 (kg)</label><input id="bodyBfmInput" class="input" type="text" inputmode="decimal" value="${existing.bodyFatMass ?? ''}" placeholder="11.2" /></div>
        </div>
        <div class="grid-2">
          <div class="field"><label for="bodyWaistInput">허리둘레 (cm)</label><input id="bodyWaistInput" class="input" type="text" inputmode="decimal" value="${existing.waist ?? ''}" placeholder="80.0" /></div>
          <div class="field"><label for="bodyChestInput">가슴둘레 (cm)</label><input id="bodyChestInput" class="input" type="text" inputmode="decimal" value="${existing.chest ?? ''}" placeholder="98.0" /></div>
        </div>
        <details class="settings-details" style="margin-bottom:10px;">
          <summary class="settings-summary" style="min-height:42px;padding:8px 12px;font-size:13px;">추가 항목 (BMI·내장지방·어깨·팔·허벅지·메모)</summary>
          <div class="settings-body">
            <div class="grid-2">
              <div class="field"><label for="bodyBmiInput">BMI</label><input id="bodyBmiInput" class="input" type="text" inputmode="decimal" value="${existing.bmi ?? ''}" /></div>
              <div class="field"><label for="bodyVisInput">내장지방 레벨</label><input id="bodyVisInput" class="input" type="text" inputmode="numeric" value="${existing.visceralFat ?? ''}" /></div>
            </div>
            <div class="grid-3">
              <div class="field"><label for="bodyShoulderInput">어깨(cm)</label><input id="bodyShoulderInput" class="input" type="text" inputmode="decimal" value="${existing.shoulder ?? ''}" /></div>
              <div class="field"><label for="bodyArmInput">팔(cm)</label><input id="bodyArmInput" class="input" type="text" inputmode="decimal" value="${existing.arm ?? ''}" /></div>
              <div class="field"><label for="bodyThighInput">허벅지(cm)</label><input id="bodyThighInput" class="input" type="text" inputmode="decimal" value="${existing.thigh ?? ''}" /></div>
            </div>
            <div class="field" style="margin-bottom:0;"><label for="bodyMemoInput">메모</label><input id="bodyMemoInput" class="input" type="text" value="${escapeHtml(existing.memo || '')}" /></div>
          </div>
        </details>
        <button type="submit" class="btn primary block">신체 기록 저장</button>
      </form>
    </div>

    <div class="card">
      <div class="card-header"><h3 class="card-title">최근 신체 기록 (${bodyDatesDesc.length})</h3></div>
      ${bodyDatesDesc.length === 0 ? `<p class="muted" style="margin:4px 0;">아직 기록이 없습니다.</p>` : bodyDatesDesc.slice(0, 8).map(d => {
        const b = st.bodyLogs[d];
        const parts = [];
        if (b.weight != null) parts.push(`${b.weight}kg`);
        if (b.smm != null) parts.push(`근 ${b.smm}kg`);
        if (b.bodyFatPct != null) parts.push(`지방 ${b.bodyFatPct}%`);
        if (b.waist != null) parts.push(`허리 ${b.waist}cm`);
        return `
          <div class="meal-item">
            <div style="font-size:13px;"><strong>${escapeHtml(d)}</strong> · ${escapeHtml(parts.join(' / ') || '기록됨')}</div>
            <button type="button" class="btn xs danger" data-del-body="${escapeHtml(d)}">삭제</button>
          </div>
        `;
      }).join('')}
    </div>
  `;
}
