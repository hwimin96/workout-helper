import { getState, saveState } from '../storage.js';
import { escapeHtml, getTodayStr, toOptNum, openModal, closeModal, showToast } from '../utils.js';
import { isSyncConfigured, parseInbodyImageViaCloud } from '../sync.js';

function compressImageToJpegBase64(file, maxSide = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('이미지 파일을 읽지 못했습니다.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('올바른 이미지 파일이 아닙니다.'));
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl.replace(/^data:image\/jpeg;base64,/, ''));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function renderInbodyView() {
  const st = getState();
  const list = [...(st.inbodyLogs || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">인바디 기록 (${list.length})</h3>
        <button type="button" class="btn xs primary" id="openAddInbodyBtn">+ 인바디 추가</button>
      </div>
      ${list.length === 0 ? `<p class="muted" style="margin:4px 0;">저장된 인바디 기록이 없습니다. 측정 결과를 추가해 체성분 변화를 추적해 보세요.</p>` : list.map(ib => `
        <div class="inbody-card">
          <div class="flex-between">
            <strong>${escapeHtml(ib.date)}</strong>
            <div class="flex-row" style="gap:4px;">
              <button type="button" class="btn xs" data-edit-inbody="${escapeHtml(ib.id)}">수정</button>
              <button type="button" class="btn xs danger" data-del-inbody="${escapeHtml(ib.id)}">삭제</button>
            </div>
          </div>
          <div class="inbody-grid">
            <div class="inbody-cell"><div class="dim">체중</div><strong>${ib.weight ?? '-'}kg</strong></div>
            <div class="inbody-cell"><div class="dim">골격근량</div><strong>${ib.smm ?? '-'}kg</strong></div>
            <div class="inbody-cell"><div class="dim">체지방률</div><strong>${ib.bodyFatPct ?? '-'}%</strong></div>
            <div class="inbody-cell"><div class="dim">체지방량</div><strong>${ib.bodyFatMass ?? '-'}kg</strong></div>
            <div class="inbody-cell"><div class="dim">BMI / 내장</div><strong>${ib.bmi ?? '-'} / ${ib.visceralFat ?? '-'}</strong></div>
            <div class="inbody-cell"><div class="dim">기초대사량</div><strong>${ib.bmr ?? '-'}kcal</strong></div>
          </div>
          ${ib.memo ? `<div class="dim" style="margin-top:6px;">메모: ${escapeHtml(ib.memo)}</div>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

export function openInbodyModal(editId, onSaved) {
  const st = getState();
  const existing = editId ? (st.inbodyLogs || []).find(x => x.id === editId) : null;
  const ib = existing || {
    id: `ib_${Date.now()}`, date: getTodayStr(),
    weight: '', smm: '', bodyFatMass: '', bodyFatPct: '', bmi: '', visceralFat: '', bmr: '', memo: ''
  };
  const syncReady = isSyncConfigured();

  openModal(`
    <h3 style="margin:0 0 10px;font-size:16px;">${existing ? '인바디 기록 수정' : '인바디 기록 추가'}</h3>
    <div class="inbody-ocr-box">
      <button type="button" class="btn sm primary block" id="ibOcrPickBtn">📷 결과지 사진 · 캡처로 자동 채우기</button>
      <input type="file" id="ibOcrFileInput" accept="image/*" class="hidden" />
      <div id="ibOcrStatus" class="inbody-ocr-status">
        ${syncReady
          ? '이름·연락처는 가리고 수치 영역만 올리면 AI가 자동으로 채워줍니다.'
          : '자동 인식을 쓰려면 먼저 [설정 > 클라우드 동기화]를 연결해 주세요.'}
      </div>
    </div>

    <form id="inbodyModalForm">
      <div class="grid-2">
        <div class="field"><label>측정일</label><input id="ibDate" class="input" type="date" value="${escapeHtml(ib.date)}" required /></div>
        <div class="field"><label>체중 (kg)</label><input id="ibWeight" class="input" type="text" inputmode="decimal" value="${ib.weight ?? ''}" placeholder="74.5" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>골격근량 (kg)</label><input id="ibSmm" class="input" type="text" inputmode="decimal" value="${ib.smm ?? ''}" placeholder="35.0" /></div>
        <div class="field"><label>체지방량 (kg)</label><input id="ibBfm" class="input" type="text" inputmode="decimal" value="${ib.bodyFatMass ?? ''}" placeholder="11.5" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>체지방률 (%)</label><input id="ibBfp" class="input" type="text" inputmode="decimal" value="${ib.bodyFatPct ?? ''}" placeholder="15.4" /></div>
        <div class="field"><label>BMI</label><input id="ibBmi" class="input" type="text" inputmode="decimal" value="${ib.bmi ?? ''}" placeholder="23.2" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>내장지방 레벨</label><input id="ibVis" class="input" type="text" inputmode="numeric" value="${ib.visceralFat ?? ''}" placeholder="5" /></div>
        <div class="field"><label>기초대사량 (kcal)</label><input id="ibBmr" class="input" type="text" inputmode="numeric" value="${ib.bmr ?? ''}" placeholder="1720" /></div>
      </div>
      <div class="field"><label>메모</label><input id="ibMemo" class="input" type="text" value="${escapeHtml(ib.memo || '')}" placeholder="공복 측정, 헬스장 기기 등" /></div>
      <div class="grid-2" style="margin-top:10px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);

  const pickBtn = document.getElementById('ibOcrPickBtn');
  const fileInp = document.getElementById('ibOcrFileInput');
  const statusEl = document.getElementById('ibOcrStatus');

  pickBtn.onclick = () => {
    if (!isSyncConfigured()) {
      showToast('먼저 [설정 > 클라우드 동기화]를 연결해 주세요.');
      return;
    }
    fileInp.click();
  };

  fileInp.onchange = async () => {
    const file = fileInp.files && fileInp.files[0];
    fileInp.value = '';
    if (!file) return;

    pickBtn.disabled = true;
    pickBtn.textContent = 'AI가 인바디 수치를 읽는 중...';
    statusEl.className = 'inbody-ocr-status';
    statusEl.textContent = '이미지를 압축(EXIF 제거)하고 수치를 분석하고 있습니다...';

    try {
      const base64 = await compressImageToJpegBase64(file, 1280, 0.82);
      const res = await parseInbodyImageViaCloud(base64, 'image/jpeg');
      if (!res.ok || !res.data) {
        statusEl.className = 'inbody-ocr-status err';
        statusEl.textContent = res.error || '인바디 수치를 인식하지 못했습니다.';
        showToast(res.error || '인식에 실패했습니다.');
      } else {
        const d = res.data;
        let filledCount = 0;
        const setVal = (id, val) => {
          if (val !== null && val !== undefined && val !== '') {
            const el = document.getElementById(id);
            if (el) { el.value = String(val); filledCount += 1; }
          }
        };
        setVal('ibDate', d.date);
        setVal('ibWeight', d.weight);
        setVal('ibSmm', d.smm);
        setVal('ibBfm', d.bodyFatMass);
        setVal('ibBfp', d.bodyFatPct);
        setVal('ibBmi', d.bmi);
        setVal('ibVis', d.visceralFat);
        setVal('ibBmr', d.bmr);

        statusEl.className = 'inbody-ocr-status ok';
        statusEl.textContent = filledCount > 0
          ? `${filledCount}개 항목을 자동으로 채웠습니다. 숫자가 맞는지 확인 후 저장해 주세요.`
          : '이미지에서 읽을 수 있는 인바디 수치를 찾지 못했습니다.';
        showToast(filledCount > 0 ? `인바디 ${filledCount}개 항목 자동 입력 완료` : '인식된 수치가 없습니다.');
      }
    } catch (err) {
      statusEl.className = 'inbody-ocr-status err';
      statusEl.textContent = String(err?.message || err);
    } finally {
      pickBtn.disabled = false;
      pickBtn.textContent = '📷 결과지 사진 · 캡처로 자동 채우기';
    }
  };

  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('inbodyModalForm').onsubmit = (e) => {
    e.preventDefault();
    const record = {
      id: ib.id,
      date: document.getElementById('ibDate').value,
      weight: toOptNum(document.getElementById('ibWeight').value),
      smm: toOptNum(document.getElementById('ibSmm').value),
      bodyFatMass: toOptNum(document.getElementById('ibBfm').value),
      bodyFatPct: toOptNum(document.getElementById('ibBfp').value),
      bmi: toOptNum(document.getElementById('ibBmi').value),
      visceralFat: toOptNum(document.getElementById('ibVis').value),
      bmr: toOptNum(document.getElementById('ibBmr').value),
      memo: document.getElementById('ibMemo').value.trim()
    };
    if (existing) {
      const idx = st.inbodyLogs.findIndex(x => x.id === existing.id);
      if (idx >= 0) st.inbodyLogs[idx] = record;
    } else {
      st.inbodyLogs.push(record);
    }
    saveState(st);
    closeModal();
    showToast('인바디 기록이 저장되었습니다.');
    if (onSaved) onSaved();
  };
}
