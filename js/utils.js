export const DAY_NAMES_KR = ['일', '월', '화', '수', '목', '금', '토'];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function escapeHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDateLocal(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDateLocal(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(dateStr, delta) {
  const d = parseDateLocal(dateStr);
  d.setDate(d.getDate() + delta);
  return formatDateLocal(d);
}

export function getTodayStr() {
  return formatDateLocal(new Date());
}

export function getDayOfWeekFromDateStr(dateStr) {
  return parseDateLocal(dateStr).getDay();
}

export function getMondayKey(dateStr) {
  const d = parseDateLocal(dateStr);
  const dow = d.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff);
  return formatDateLocal(d);
}

export function getWeekDatesFromMonday(mondayStr) {
  const base = parseDateLocal(mondayStr);
  const res = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    res.push({
      dateStr: formatDateLocal(d),
      dow: d.getDay(),
      dayNum: d.getDate()
    });
  }
  return res;
}

export function getDefaultPlanWeekMode() {
  const dow = getDayOfWeekFromDateStr(getTodayStr());
  return (dow === 5 || dow === 6 || dow === 0) ? 'next' : 'this';
}

export function roundNum(n) {
  return Math.round(n * 100) / 100;
}

export function toOptNum(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const n = parseFloat(s);
  return isNaN(n) ? null : roundNum(n);
}

export function getRecordMode(ex) {
  if (ex.isTimed) return 'timed';
  if (ex.isBodyweight) return 'bodyweight';
  return 'weight';
}

export function formatSetRecord(ex, s) {
  if (ex.isTimed) return `${s.reps}초`;
  if (ex.isBodyweight) {
    const w = Number(s.weight) || 0;
    return w > 0 ? `+${w}kg×${s.reps}` : `${s.reps}회`;
  }
  return `${s.weight}×${s.reps}`;
}

export function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 2400);
}

export function openModal(html, opts = {}) {
  const backdrop = document.getElementById('modalBackdrop');
  const box = document.getElementById('modalBox');
  if (!backdrop || !box) return;
  box.innerHTML = html;
  backdrop.classList.toggle('sheet-mode', Boolean(opts && opts.sheet));
  backdrop.classList.add('show');
  document.body.classList.add('modal-open');
}

export function closeModal() {
  const backdrop = document.getElementById('modalBackdrop');
  if (backdrop) {
    backdrop.classList.remove('show');
    backdrop.classList.remove('sheet-mode');
  }
  document.body.classList.remove('modal-open');
}

export function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
