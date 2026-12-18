const DB_NAME = 'myWorkoutHelper_bodyPhotos_v1';
const STORE_NAME = 'photos';
const MAX_RAW_FILE_BYTES = 20 * 1024 * 1024; // 20MB raw limit

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif']);
const ALLOWED_MIME_PREFIXES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

let _dbPromise = null;
const _memoryCache = new Map(); // photoId -> dataUrl (fast synchronous preview cache)

function openPhotoDb() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('이 브라우저에서는 사진 저장소(IndexedDB)를 지원하지 않습니다.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('사진 저장소를 열지 못했습니다.'));
  });
  return _dbPromise;
}

export function getCachedPhotoDataUrl(photoId) {
  return _memoryCache.get(photoId) || null;
}

export async function saveBodyPhotoRecord(record) {
  if (!record || !record.id || !record.dataUrl) return false;
  _memoryCache.set(record.id, record.dataUrl);
  try {
    const db = await openPhotoDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch (err) {
    console.error('[BodyPhotoDB save error]', err);
    return false;
  }
}

export async function getBodyPhotoRecord(photoId) {
  if (!photoId) return null;
  if (_memoryCache.has(photoId)) {
    return { id: photoId, dataUrl: _memoryCache.get(photoId) };
  }
  try {
    const db = await openPhotoDb();
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(photoId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (rec && rec.dataUrl) _memoryCache.set(photoId, rec.dataUrl);
    return rec;
  } catch (err) {
    console.error('[BodyPhotoDB get error]', err);
    return null;
  }
}

export async function deleteBodyPhotoRecord(photoId) {
  if (!photoId) return;
  _memoryCache.delete(photoId);
  try {
    const db = await openPhotoDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(photoId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.error('[BodyPhotoDB delete error]', err);
  }
}

export async function deleteBodyPhotosByIds(photoIds) {
  if (!Array.isArray(photoIds) || photoIds.length === 0) return;
  await Promise.all(photoIds.map(id => deleteBodyPhotoRecord(id)));
}

export function validateImageFile(file) {
  if (!file) return { ok: false, error: '파일이 선택되지 않았습니다.' };
  const name = String(file.name || '');
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const mime = String(file.type || '').toLowerCase();

  const extOk = ext && ALLOWED_EXTENSIONS.has(ext);
  const mimeOk = mime && (ALLOWED_MIME_PREFIXES.includes(mime) || mime.startsWith('image/'));

  if (!extOk && !mimeOk) {
    return { ok: false, error: `'${name || '선택한 파일'}'은(는) 지원하지 않는 형식입니다. JPG, PNG, WebP, HEIC 이미지를 선택해 주세요.` };
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return { ok: false, error: `파일 용량(${mb}MB)이 너무 큽니다. 20MB 이하의 이미지를 선택해 주세요.` };
  }
  const isHeic = ext === 'heic' || ext === 'heif' || mime.includes('heic') || mime.includes('heif');
  return { ok: true, isHeic, ext, mime };
}

// Decode and compress image to JPEG via canvas (strips EXIF metadata automatically).
// If browser cannot natively decode HEIC/HEIF (e.g., some desktop Chrome/Windows), returns a clear guidance error.
export function processImageFileToJpeg(file, maxSide = 1400, quality = 0.84) {
  const check = validateImageFile(file);
  if (!check.ok) return Promise.reject(new Error(check.error));

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('이미지 파일을 읽는 중 오류가 발생했습니다.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        if (check.isHeic) {
          reject(new Error('현재 브라우저에서는 HEIC 형식을 직접 열 수 없습니다. 사진 앱에서 JPG/PNG로 변환하거나 캡처 이미지를 올려주세요.'));
        } else {
          reject(new Error('이미지를 불러올 수 없습니다. 손상된 파일이거나 지원되지 않는 형식입니다.'));
        }
      };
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
        ctx.fillStyle = '#111111';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
        const approxBytes = Math.round((base64.length * 3) / 4);
        resolve({
          dataUrl,
          base64,
          mimeType: 'image/jpeg',
          width: w,
          height: h,
          size: approxBytes,
          name: file.name || `inbody_${Date.now()}.jpg`
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

// Hydrate visible <img data-body-photo-id="..."> elements asynchronously from IndexedDB
export async function hydrateBodyPhotoElements(root = document) {
  const imgs = Array.from(root.querySelectorAll('img[data-body-photo-id]'));
  if (imgs.length === 0) return;
  await Promise.all(imgs.map(async (img) => {
    const pid = img.dataset.bodyPhotoId;
    if (!pid) return;
    if (img.dataset.loaded === '1' && img.src) return;
    const rec = await getBodyPhotoRecord(pid);
    if (rec && rec.dataUrl) {
      img.src = rec.dataUrl;
      img.dataset.loaded = '1';
      img.classList.remove('is-loading');
    } else {
      img.alt = '이 기기에 사진 원본 없음';
      img.classList.add('is-missing');
    }
  }));
}
