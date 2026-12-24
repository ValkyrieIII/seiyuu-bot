export type BgPrefs = {
  enabled: boolean
  blur: number
  veil: number
  loginBg: string
}

export const loginWallpapers = [
  '/bg/login/01.webp',
  '/bg/login/02.webp',
  '/bg/login/03.webp',
  '/bg/login/04.webp',
  '/bg/login/05.webp',
  '/bg/login/06.webp',
  '/bg/login/07.webp',
  '/bg/login/08.webp',
  '/bg/login/09.webp',
  '/bg/login/10.webp',
  '/bg/login/11.webp',
  '/bg/login/12.webp',
  '/bg/login/13.webp',
  '/bg/login/14.webp',
] as const

const LAST_LOGIN_BG_KEY = 'seiyuu_last_login_bg'

export function pickRandomLoginBg(): string {
  const prev = localStorage.getItem(LAST_LOGIN_BG_KEY)
  const pool =
    loginWallpapers.length > 1
      ? loginWallpapers.filter((p) => p !== prev)
      : loginWallpapers
  const chosen = pool[Math.floor(Math.random() * pool.length)]
  localStorage.setItem(LAST_LOGIN_BG_KEY, chosen)
  return chosen
}

export const defaultBgPrefs: BgPrefs = {
  enabled: true,
  blur: 2,
  veil: 36,
  loginBg: 'auto',
}

const KEY = 'seiyuu_bg_prefs'

export function loadBgPrefs(): BgPrefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultBgPrefs
    const parsed = JSON.parse(raw) as Partial<BgPrefs>
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      blur:
        typeof parsed.blur === 'number'
          ? Math.max(0, Math.min(12, Math.round(parsed.blur)))
          : defaultBgPrefs.blur,
      veil:
        typeof parsed.veil === 'number'
          ? Math.max(0, Math.min(75, Math.round(parsed.veil)))
          : defaultBgPrefs.veil,
      loginBg: typeof parsed.loginBg === 'string' ? parsed.loginBg : 'auto',
    }
  } catch {
    return defaultBgPrefs
  }
}

export function applyBgPrefs(prefs: BgPrefs) {
  const root = document.documentElement
  root.classList.toggle('no-bg-image', !prefs.enabled)
  root.style.setProperty('--bg-blur', `${prefs.blur}px`)
  root.style.setProperty('--bg-veil-alpha', (prefs.veil / 100).toFixed(2))
  if (prefs.loginBg && prefs.loginBg !== 'auto') {
    root.style.setProperty('--login-bg-image', `url('${prefs.loginBg}')`)
  } else {
    root.style.removeProperty('--login-bg-image')
  }
}

export function saveBgPrefs(prefs: BgPrefs) {
  localStorage.setItem(KEY, JSON.stringify(prefs))
  applyBgPrefs(prefs)
}
