export const THEME_STORAGE_KEY = 'myWorkoutHelperApp_theme';
export const DEFAULT_THEME_ID = 'military_khaki';

export const COLOR_THEMES = [
  {
    id: 'military_khaki',
    name: 'MILITARY KHAKI',
    desc: '차분한 밀리터리 카키 기본 다크 테마',
    bg: '#191C19',
    card: '#292E28',
    primary: '#737B50',
    accent: '#B39468',
    text: '#F0EFE7',
    muted: '#A9AA9D'
  },
  {
    id: 'sage_green',
    name: 'SAGE GREEN',
    desc: '부드럽고 균형 잡힌 세이지 그린 테마',
    bg: '#171B19',
    card: '#252D28',
    primary: '#8CA99A',
    accent: '#C2B9A3',
    text: '#F0F1EB',
    muted: '#AAB6AC'
  },
  {
    id: 'bronze_luxury',
    name: 'BRONZE LUXURY',
    desc: '따뜻하고 묵직한 브론즈 럭셔리 테마',
    bg: '#181716',
    card: '#292622',
    primary: '#B58B65',
    accent: '#D0B58F',
    text: '#F1ECE4',
    muted: '#AAA198'
  },
  {
    id: 'steel_blue',
    name: 'STEEL BLUE',
    desc: '정제된 스틸 블루 다크 테마',
    bg: '#171C24',
    card: '#252D39',
    primary: '#8296B4',
    accent: '#B4C0CD',
    text: '#EDF1F6',
    muted: '#A1ADBC'
  },
  {
    id: 'burgundy_wine',
    name: 'BURGUNDY WINE',
    desc: '깊이 있는 버건디 와인 다크 테마',
    bg: '#1D171A',
    card: '#2D2228',
    primary: '#A56D7C',
    accent: '#C9A18C',
    text: '#F3EDEF',
    muted: '#B6A5AA'
  }
];

export function isValidThemeId(id) {
  return COLOR_THEMES.some(t => t.id === id);
}

export function getThemeMeta(id) {
  return COLOR_THEMES.find(t => t.id === id) || COLOR_THEMES[0];
}

export function getSavedThemeId(fallbackFromState = null) {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw && isValidThemeId(raw)) return raw;
  } catch (e) {}
  if (fallbackFromState && isValidThemeId(fallbackFromState)) return fallbackFromState;
  return DEFAULT_THEME_ID;
}

export function applyTheme(themeId, persist = true) {
  const validId = isValidThemeId(themeId) ? themeId : DEFAULT_THEME_ID;
  const meta = getThemeMeta(validId);

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = validId;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', meta.bg);
  }

  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, validId);
    } catch (e) {}
  }
  return validId;
}

export function initTheme(stateSettingsTheme = null) {
  const id = getSavedThemeId(stateSettingsTheme);
  return applyTheme(id, true);
}
