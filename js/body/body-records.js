import { getState, saveState } from '../storage.js';
import { ui } from '../state.js';
import { escapeHtml, roundNum, openModal, closeModal, showToast } from '../utils.js';
import { isSyncConfigured, parseInbodyImageViaCloud } from '../sync.js';
import { getLatestMetricValue, getBodySeries, renderMetricSvgChart } from './body-analysis.js';
import {
  getCachedPhotoDataUrl, saveBodyPhotoRecord, getBodyPhotoRecord,
  deleteBodyPhotoRecord, deleteBodyPhotosByIds, processImageFileToJpeg,
  hydrateBodyPhotoElements
} from './body-photos-db.js';

function ensureBodyLogEntry(dateStr) {
  const st = getState();
  if (!st.bodyLogs || typeof st.bodyLogs !== 'object') st.bodyLogs = {};
  if (!st.bodyLogs[dateStr] || typeof st.bodyLogs[dateStr] !== 'object') {
    st.bodyLogs[dateStr] = { photos: [] };
  }
  if (!Array.isArray(st.bodyLogs[dateStr].photos)) {
    st.bodyLogs[dateStr].photos = [];
  }
  return st.bodyLogs[dateStr];
}

export function hasAnyBodyContent(b) {
  if (!b || typeof b !== 'object') return false;
  const numKeys = ['weight', 'smm', 'bodyFatMass', 'bodyFatPct', 'bmi', 'bmr', 'visceralFat', 'waist', 'chest', 'shoulder', 'arm', 'thigh'];
  if (numKeys.some(k => b[k] !== null && b[k] !== undefined && b[k] !== '')) return true;
  if (Array.isArray(b.photos) && b.photos.length > 0) return true;
  if (b.memo && String(b.memo).trim()) return true;
  return false;
}

function formatPhotoSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))}KB`;
  return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

function renderPhotoThumbImg(photo) {
  const cached = getCachedPhotoDataUrl(photo.id);
  if (cached) {
    return `<img class="body-photo-thumb" src="${cached}" data-body-photo-id="${escapeHtml(photo.id)}" data-loaded="1" alt="${escapeHtml(photo.name || '인바디 사진')}" />`;
  }
  return `<img class="body-photo-thumb is-loading" data-body-photo-id="${escapeHtml(photo.id)}" alt="${escapeHtml(photo.name || '인바디 사진')}" />`;
}

export function renderBodyTabView() {
  const st = getState();
  const s = st.settings;
  if (ui.bodySubView === 'inbody') ui.bodySubView = 'records';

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
    <div class="segment-bar">
      <button type="button" class="segment-btn ${ui.bodySubView === 'records' ? 'active' : ''}" data-body-sub="records">신체 기록</button>
      <button type="button" class="segment-btn ${ui.bodySubView === 'analysis' ? 'active' : ''}" data-body-sub="analysis">변화 분석</button>
    </div>
  `;

  if (ui.bodySubView === 'analysis') {
    const p = ui.bodyPeriod;
    const wSeries = getBodySeries('weight', p).filtered;
    const smmSeries = getBodySeries('smm', p).filtered;
    const bfSeries = getBodySeries('bodyFatPct', p).filtered;
    const bfmSeries = getBodySeries('bodyFatMass', p).filtered;
    const waistSeries = getBodySeries('waist', p).filtered;
    const bmrSeries = getBodySeries('bmr', p).filtered;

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
      ${bmrSeries.length > 0 ? renderMetricSvgChart({ title: '기초대사량 변화', unit: 'kcal', series: bmrSeries, color: '#06b6d4' }) : ''}
    `;
  }

  // Unified 'records' view (Body + InBody + Multi-Photo Upload)
  const existing = st.bodyLogs?.[ui.selectedDate] || {};
  const photos = Array.isArray(existing.photos) ? existing.photos : [];
  const syncReady = isSyncConfigured();
  const hasExtraValues = [existing.waist, existing.chest, existing.shoulder, existing.arm, existing.thigh, existing.memo]
    .some(v => v !== null && v !== undefined && String(v).trim() !== '');

  const bodyDatesDesc = Object.keys(st.bodyLogs || {})
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && hasAnyBodyContent(st.bodyLogs[d]))
    .sort()
    .reverse();

  const visibleDates = ui.bodyShowAllHistory ? bodyDatesDesc : bodyDatesDesc.slice(0, 10);

  return topSummary + `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">신체 · 인바디 기록</h3>
        <span class="pill ${hasAnyBodyContent(existing) ? 'primary' : ''}">${escapeHtml(ui.selectedDate)}</span>
      </div>

      <!-- 인바디 사진 업로드 및 미리보기 -->
      <div class="inbody-ocr-box">
        <div class="flex-between" style="margin-bottom:8px;">
          <strong style="font-size:13px;">📷 인바디 결과지 사진 (${photos.length}장)</strong>
          <span class="dim">JPG · PNG · HEIC 지원</span>
        </div>
        <div class="body-photo-actions">
          <button type="button" class="btn sm primary" id="bodyPhotoAlbumBtn">🖼️ 앨범에서 선택</button>
          <button type="button" class="btn sm" id="bodyPhotoCameraBtn">📷 카메라 촬영</button>
        </div>
        <input type="file" id="bodyPhotoAlbumInput" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*" multiple class="hidden" />
        <input type="file" id="bodyPhotoCameraInput" accept="image/*" capture="environment" class="hidden" />
        <input type="file" id="bodyPhotoReplaceInput" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*" class="hidden" />

        <div id="bodyPhotoStatus" class="inbody-ocr-status">
          ${photos.length > 0
            ? '사진을 탭하면 크게 볼 수 있습니다. AI 인식을 누르면 수치를 자동으로 읽어 입력칸에 채워줍니다.'
            : '여러 장 선택 가능 · 업로드한 사진은 선택한 날짜 기록에 안전하게 연결됩니다.'}
        </div>

        ${photos.length > 0 ? `
          <div class="body-photo-grid">
            ${photos.map((ph, idx) => `
              <div class="body-photo-item">
                <button type="button" class="body-photo-thumb-btn" data-body-photo-zoom="${escapeHtml(ph.id)}" data-photo-date="${escapeHtml(ui.selectedDate)}" aria-label="사진 크게 보기">
                  ${renderPhotoThumbImg(ph)}
                </button>
                <div class="body-photo-bar">
                  <button type="button" class="btn xs ${syncReady ? 'primary' : ''}" data-body-photo-ai="${escapeHtml(ph.id)}" title="AI로 인바디 수치 자동 채우기">AI 인식</button>
                  <div class="flex-row" style="gap:3px;">
                    <button type="button" class="btn xs" data-body-photo-replace="${escapeHtml(ph.id)}" title="사진 교체">교체</button>
                    <button type="button" class="btn xs danger" data-body-photo-del="${escapeHtml(ph.id)}" title="사진 삭제">삭제</button>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <!-- 통합 수치 입력 폼 -->
      <form id="bodyLogForm">
        <div class="grid-2">
          <div class="field"><label for="bodyDateInput">측정 날짜</label><input id="bodyDateInput" class="input" type="date" value="${escapeHtml(ui.selectedDate)}" required /></div>
          <div class="field"><label for="bodyWeightInput">체중 (kg)</label><input id="bodyWeightInput" class="input" type="text" inputmode="decimal" value="${existing.weight ?? ''}" placeholder="${latestW ? latestW.value : s.currentWeight}" /></div>
        </div>
        <div class="grid-3">
          <div class="field"><label for="bodySmmInput">골격근량 (kg)</label><input id="bodySmmInput" class="input" type="text" inputmode="decimal" value="${existing.smm ?? ''}" placeholder="35.0" /></div>
          <div class="field"><label for="bodyBfmInput">체지방량 (kg)</label><input id="bodyBfmInput" class="input" type="text" inputmode="decimal" value="${existing.bodyFatMass ?? ''}" placeholder="11.2" /></div>
          <div class="field"><label for="bodyBfInput">체지방률 (%)</label><input id="bodyBfInput" class="input" type="text" inputmode="decimal" value="${existing.bodyFatPct ?? ''}" placeholder="15.0" /></div>
        </div>
        <div class="grid-3">
          <div class="field"><label for="bodyBmiInput">BMI</label><input id="bodyBmiInput" class="input" type="text" inputmode="decimal" value="${existing.bmi ?? ''}" placeholder="23.2" /></div>
          <div class="field"><label for="bodyBmrInput">기초대사량 (kcal)</label><input id="bodyBmrInput" class="input" type="text" inputmode="numeric" value="${existing.bmr ?? ''}" placeholder="1720" /></div>
          <div class="field"><label for="bodyVisInput">내장지방 레벨</label><input id="bodyVisInput" class="input" type="text" inputmode="numeric" value="${existing.visceralFat ?? ''}" placeholder="5" /></div>
        </div>

        <details class="settings-details" style="margin-bottom:10px;" ${hasExtraValues ? 'open' : ''}>
          <summary class="settings-summary" style="min-height:42px;padding:8px 12px;font-size:13px;">둘레 측정 · 메모 (허리·가슴·어깨·팔·허벅지)</summary>
          <div class="settings-body">
            <div class="grid-2">
              <div class="field"><label for="bodyWaistInput">허리둘레 (cm)</label><input id="bodyWaistInput" class="input" type="text" inputmode="decimal" value="${existing.waist ?? ''}" placeholder="80.0" /></div>
              <div class="field"><label for="bodyChestInput">가슴둘레 (cm)</label><input id="bodyChestInput" class="input" type="text" inputmode="decimal" value="${existing.chest ?? ''}" placeholder="98.0" /></div>
            </div>
            <div class="grid-3">
              <div class="field"><label for="bodyShoulderInput">어깨(cm)</label><input id="bodyShoulderInput" class="input" type="text" inputmode="decimal" value="${existing.shoulder ?? ''}" /></div>
              <div class="field"><label for="bodyArmInput">팔(cm)</label><input id="bodyArmInput" class="input" type="text" inputmode="decimal" value="${existing.arm ?? ''}" /></div>
              <div class="field"><label for="bodyThighInput">허벅지(cm)</label><input id="bodyThighInput" class="input" type="text" inputmode="decimal" value="${existing.thigh ?? ''}" /></div>
            </div>
            <div class="field" style="margin-bottom:0;"><label for="bodyMemoInput">메모</label><input id="bodyMemoInput" class="input" type="text" value="${escapeHtml(existing.memo || '')}" placeholder="공복 측정, 헬스장 인바디 등" /></div>
          </div>
        </details>

        <button type="submit" class="btn primary block">신체 기록 저장</button>
      </form>
    </div>

    <!-- 과거 측정 기록 목록 -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">저장된 신체 기록 (${bodyDatesDesc.length})</h3>
        <span class="dim">수정·사진 조회 가능</span>
      </div>
      ${bodyDatesDesc.length === 0 ? `<p class="muted" style="margin:4px 0;">아직 저장된 신체 기록이 없습니다.</p>` : visibleDates.map(d => {
        const b = st.bodyLogs[d];
        const bPhotos = Array.isArray(b.photos) ? b.photos : [];
        const circParts = [];
        if (b.waist != null) circParts.push(`허리 ${b.waist}cm`);
        if (b.chest != null) circParts.push(`가슴 ${b.chest}cm`);
        if (b.shoulder != null) circParts.push(`어깨 ${b.shoulder}cm`);
        if (b.arm != null) circParts.push(`팔 ${b.arm}cm`);
        if (b.thigh != null) circParts.push(`허벅지 ${b.thigh}cm`);
        return `
          <div class="inbody-card">
            <div class="flex-between">
              <div class="flex-row" style="gap:6px;">
                <strong>${escapeHtml(d)}</strong>
                ${bPhotos.length > 0 ? `<span class="pill primary">📷 ${bPhotos.length}장</span>` : ''}
              </div>
              <div class="flex-row" style="gap:4px;">
                <button type="button" class="btn xs" data-edit-body="${escapeHtml(d)}">수정</button>
                <button type="button" class="btn xs danger" data-del-body="${escapeHtml(d)}">삭제</button>
              </div>
            </div>
            <div class="inbody-grid">
              <div class="inbody-cell"><div class="dim">체중</div><strong>${b.weight ?? '-'}kg</strong></div>
              <div class="inbody-cell"><div class="dim">골격근량</div><strong>${b.smm ?? '-'}kg</strong></div>
              <div class="inbody-cell"><div class="dim">체지방률</div><strong>${b.bodyFatPct ?? '-'}%</strong></div>
              <div class="inbody-cell"><div class="dim">체지방량</div><strong>${b.bodyFatMass ?? '-'}kg</strong></div>
              <div class="inbody-cell"><div class="dim">BMI / 내장</div><strong>${b.bmi ?? '-'} / ${b.visceralFat ?? '-'}</strong></div>
              <div class="inbody-cell"><div class="dim">기초대사량</div><strong>${b.bmr ?? '-'}kcal</strong></div>
            </div>
            ${circParts.length > 0 ? `<div class="dim" style="margin-top:6px;">둘레: ${escapeHtml(circParts.join(' · '))}</div>` : ''}
            ${b.memo ? `<div class="dim" style="margin-top:4px;">메모: ${escapeHtml(b.memo)}</div>` : ''}
            ${bPhotos.length > 0 ? `
              <div class="body-history-thumbs">
                ${bPhotos.map(ph => `
                  <button type="button" class="body-history-thumb-btn" data-body-photo-zoom="${escapeHtml(ph.id)}" data-photo-date="${escapeHtml(d)}" aria-label="${escapeHtml(d)} 인바디 사진 보기">
                    ${renderPhotoThumbImg(ph)}
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>
        `;
      }).join('')}
      ${bodyDatesDesc.length > 10 ? `
        <button type="button" class="btn sm block" id="toggleAllBodyHistoryBtn" style="margin-top:6px;">
          ${ui.bodyShowAllHistory ? '최근 10개만 보기' : `전체 기록 모두 보기 (${bodyDatesDesc.length}건)`}
        </button>
      ` : ''}
    </div>
  `;
}

// Handle adding one or multiple photos to the currently selected date (NEVER overwrites existing photos or numbers!)
export async function handleBodyPhotoFilesSelected(fileList, targetDate, onDone) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const statusEl = document.getElementById('bodyPhotoStatus');
  if (statusEl) {
    statusEl.className = 'inbody-ocr-status';
    statusEl.textContent = `사진 ${files.length}장을 검증 및 최적화하는 중...`;
  }

  const entry = ensureBodyLogEntry(targetDate);
  let addedCount = 0;
  const errors = [];

  for (const file of files) {
    try {
      const processed = await processImageFileToJpeg(file, 1400, 0.84);
      const photoId = `bp_${targetDate}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      const saved = await saveBodyPhotoRecord({
        id: photoId,
        date: targetDate,
        name: processed.name,
        mimeType: processed.mimeType,
        size: processed.size,
        width: processed.width,
        height: processed.height,
        dataUrl: processed.dataUrl,
        addedAt: Date.now()
      });
      if (!saved) {
        errors.push(`'${file.name}' 저장 실패 (브라우저 저장 공간 확인)`);
        continue;
      }
      entry.photos.push({
        id: photoId,
        name: processed.name,
        mimeType: processed.mimeType,
        size: processed.size,
        addedAt: Date.now()
      });
      addedCount += 1;
    } catch (err) {
      errors.push(String(err?.message || err));
    }
  }

  if (addedCount > 0) {
    saveState(getState());
  }
  if (onDone) onDone();

  if (errors.length > 0 && addedCount === 0) {
    showToast(errors[0]);
    const stBox = document.getElementById('bodyPhotoStatus');
    if (stBox) {
      stBox.className = 'inbody-ocr-status err';
      stBox.textContent = errors[0];
    }
  } else if (errors.length > 0) {
    showToast(`${addedCount}장 추가됨 (실패 ${errors.length}건)`);
  } else if (addedCount > 0) {
    showToast(`사진 ${addedCount}장이 ${targetDate} 기록에 연결되었습니다.`);
  }
}

// Replace a single photo slot without touching other photos or numeric records
export async function handleReplaceBodyPhoto(photoId, file, targetDate, onDone) {
  if (!file || !photoId) return;
  try {
    const processed = await processImageFileToJpeg(file, 1400, 0.84);
    const st = getState();
    const entry = ensureBodyLogEntry(targetDate);
    const idx = entry.photos.findIndex(p => p.id === photoId);
    if (idx < 0) return;

    const newPhotoId = `bp_${targetDate}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const saved = await saveBodyPhotoRecord({
      id: newPhotoId,
      date: targetDate,
      name: processed.name,
      mimeType: processed.mimeType,
      size: processed.size,
      width: processed.width,
      height: processed.height,
      dataUrl: processed.dataUrl,
      addedAt: Date.now()
    });
    if (!saved) {
      showToast('새 사진을 저장하지 못했습니다.');
      return;
    }
    entry.photos[idx] = {
      id: newPhotoId,
      name: processed.name,
      mimeType: processed.mimeType,
      size: processed.size,
      addedAt: Date.now()
    };
    saveState(st);
    await deleteBodyPhotoRecord(photoId);
    showToast('사진이 교체되었습니다.');
    if (onDone) onDone();
  } catch (err) {
    showToast(String(err?.message || err));
  }
}

// Delete a single photo from the selected date
export async function handleDeleteBodyPhoto(photoId, targetDate, onDone) {
  const st = getState();
  const entry = st.bodyLogs?.[targetDate];
  if (!entry || !Array.isArray(entry.photos)) return;
  entry.photos = entry.photos.filter(p => p.id !== photoId);
  if (!hasAnyBodyContent(entry)) {
    delete st.bodyLogs[targetDate];
  }
  saveState(st);
  await deleteBodyPhotoRecord(photoId);
  showToast('사진이 삭제되었습니다.');
  if (onDone) onDone();
}

// Full-screen lightbox preview modal for zooming/inspecting a photo
export async function openBodyPhotoZoomModal(photoId, dateStr) {
  const st = getState();
  const meta = (st.bodyLogs?.[dateStr]?.photos || []).find(p => p.id === photoId);
  const rec = await getBodyPhotoRecord(photoId);

  if (!rec || !rec.dataUrl) {
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">사진을 불러올 수 없습니다</h3>
      <p class="muted" style="margin:0 0 12px;">이 사진은 다른 기기에서 업로드되었거나 브라우저 저장소가 초기화되어 현재 기기에 원본이 없습니다.</p>
      <button type="button" class="btn block" id="modalCancelBtn">닫기</button>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    return;
  }

  const sizeTxt = meta?.size ? formatPhotoSize(meta.size) : '';
  openModal(`
    <div class="photo-zoom-wrap">
      <div class="flex-between">
        <strong style="font-size:14.5px;">${escapeHtml(dateStr || '')} 인바디 사진</strong>
        <span class="dim">${escapeHtml(sizeTxt)}</span>
      </div>
      <img src="${rec.dataUrl}" class="photo-zoom-img" alt="${escapeHtml(meta?.name || '인바디 사진')}" />
      <div class="dim" style="word-break:break-all;">${escapeHtml(meta?.name || '')}</div>
      <button type="button" class="btn primary block" id="modalCancelBtn">닫기</button>
    </div>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
}

// Explicit AI OCR extraction from a selected photo (asks before overwriting existing entered values!)
export async function handleRunOcrOnBodyPhoto(photoId) {
  if (!isSyncConfigured()) {
    showToast('AI 자동 인식은 [설정 > 클라우드 동기화] 연결 후 사용할 수 있습니다.');
    return;
  }
  const statusEl = document.getElementById('bodyPhotoStatus');
  if (statusEl) {
    statusEl.className = 'inbody-ocr-status';
    statusEl.textContent = 'AI가 선택한 사진에서 인바디 수치를 읽고 있습니다...';
  }

  const rec = await getBodyPhotoRecord(photoId);
  if (!rec || !rec.dataUrl) {
    showToast('사진 원본을 불러오지 못했습니다.');
    return;
  }

  const base64 = rec.dataUrl.replace(/^data:[^;]+;base64,/, '');
  const res = await parseInbodyImageViaCloud(base64, 'image/jpeg');
  if (!res.ok || !res.data) {
    if (statusEl) {
      statusEl.className = 'inbody-ocr-status err';
      statusEl.textContent = res.error || '인바디 수치를 인식하지 못했습니다.';
    }
    showToast(res.error || '인식에 실패했습니다.');
    return;
  }

  const d = res.data;
  const fieldPairs = [
    ['bodyWeightInput', d.weight],
    ['bodySmmInput', d.smm],
    ['bodyBfmInput', d.bodyFatMass],
    ['bodyBfInput', d.bodyFatPct],
    ['bodyBmiInput', d.bmi],
    ['bodyBmrInput', d.bmr],
    ['bodyVisInput', d.visceralFat]
  ].filter(([, val]) => val !== null && val !== undefined && val !== '');

  if (fieldPairs.length === 0) {
    if (statusEl) {
      statusEl.className = 'inbody-ocr-status err';
      statusEl.textContent = '사진에서 읽을 수 있는 인바디 수치를 찾지 못했습니다.';
    }
    showToast('인식된 수치가 없습니다.');
    return;
  }

  const hasConflict = fieldPairs.some(([id, val]) => {
    const el = document.getElementById(id);
    return el && el.value.trim() !== '' && el.value.trim() !== String(val);
  });

  const applyFields = (overwriteAll) => {
    let filled = 0;
    fieldPairs.forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (overwriteAll || el.value.trim() === '') {
        el.value = String(val);
        filled += 1;
      }
    });
    if (statusEl) {
      statusEl.className = 'inbody-ocr-status ok';
      statusEl.textContent = `${filled}개 항목이 입력되었습니다. 수치를 확인한 뒤 아래 [신체 기록 저장]을 눌러주세요.`;
    }
    showToast(`인바디 ${filled}개 항목 입력 완료`);
  };

  if (hasConflict) {
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">기존 입력값이 있습니다</h3>
      <p class="muted" style="margin:0 0 12px;">이미 입력된 수치가 있습니다. AI가 인식한 값(${fieldPairs.length}개)을 어떻게 적용할까요?</p>
      <div class="grid-2" style="margin-bottom:8px;">
        <button type="button" class="btn sm" id="ocrFillEmptyOnlyBtn">빈 칸만 채우기</button>
        <button type="button" class="btn sm primary" id="ocrOverwriteAllBtn">인식값으로 덮어쓰기</button>
      </div>
      <button type="button" class="btn block" id="modalCancelBtn">취소</button>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('ocrFillEmptyOnlyBtn').onclick = () => { closeModal(); applyFields(false); };
    document.getElementById('ocrOverwriteAllBtn').onclick = () => { closeModal(); applyFields(true); };
  } else {
    applyFields(true);
  }
}

export async function deleteBodyLogAndPhotos(dateStr, onDone) {
  const st = getState();
  const entry = st.bodyLogs?.[dateStr];
  const photoIds = Array.isArray(entry?.photos) ? entry.photos.map(p => p.id) : [];
  delete st.bodyLogs[dateStr];
  saveState(st);
  if (photoIds.length > 0) {
    await deleteBodyPhotosByIds(photoIds);
  }
  showToast(`${dateStr} 신체 기록이 삭제되었습니다.`);
  if (onDone) onDone();
}

export { hydrateBodyPhotoElements };
