import {
  SITE_TEMPLATES,
  getDefaultSiteAppearance,
  getTemplateMeta,
  isValidTemplateId,
  resolveTemplateId,
  type SiteTemplateId,
  type SiteTemplateMeta,
} from '../config/templates';

export const STYLE_STORAGE_KEY = 'site-style';
export const STYLE_PREVIEW_STORAGE_KEY = 'site-style-preview';
export const STYLE_DEFAULT_STORAGE_KEY = 'site-style-default';
export const STYLE_DEFAULT_META_KEY = 'site-style-default-meta';
export const THEME_STORAGE_KEY = 'theme';

interface StoredDefaultMeta {
  base?: string;
  scope?: 'sync' | 'local';
}

export interface SiteStyleChangeDetail {
  style: SiteTemplateId;
  previous: SiteTemplateId;
  source: 'user' | 'reset' | 'api' | 'sync' | 'default';
}

export interface SetDefaultResult {
  ok: boolean;
  scope: 'sync' | 'local' | 'auth-required' | 'error';
  style: SiteTemplateId;
  message?: string;
}

export interface SiteStyleController {
  get: () => SiteTemplateId;
  getDefault: () => SiteTemplateId;
  set: (
    id: string,
    options?: { persist?: boolean; animate?: boolean; source?: 'user' | 'api' },
  ) => SiteTemplateId;
  setDefault: (
    id: string,
    options?: { localOnly?: boolean; animate?: boolean },
  ) => Promise<SetDefaultResult>;
  reset: (options?: { animate?: boolean }) => SiteTemplateId;
  list: () => readonly SiteTemplateMeta[];
  defaultStyle: SiteTemplateId;
}

declare global {
  interface Window {
    __siteStyle?: SiteStyleController;
  }
}

let initialized = false;
let switchTimer = 0;
let pendingAuthDefaultId: SiteTemplateId | null = null;
let isSavingDefault = false;

function readQueryStyle(): SiteTemplateId | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('style')?.trim();
    return raw && isValidTemplateId(raw) ? raw : null;
  } catch {
    return null;
  }
}

function clearQueryStyleParam(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('style')) return;
    url.searchParams.delete('style');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API restrictions.
  }
}

function readStoredDefaultMeta(): StoredDefaultMeta | null {
  try {
    const raw = localStorage.getItem(STYLE_DEFAULT_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDefaultMeta;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function getEffectiveDefaultInfo(buildDefaultStyle: SiteTemplateId): {
  id: SiteTemplateId;
  scope: 'build' | 'sync' | 'local';
} {
  try {
    const stored = localStorage.getItem(STYLE_DEFAULT_STORAGE_KEY)?.trim();
    if (stored && isValidTemplateId(stored)) {
      const meta = readStoredDefaultMeta();
      if (meta?.scope === 'sync' && meta.base && meta.base !== buildDefaultStyle) {
        localStorage.removeItem(STYLE_DEFAULT_STORAGE_KEY);
        localStorage.removeItem(STYLE_DEFAULT_META_KEY);
        return { id: buildDefaultStyle, scope: 'build' };
      }
      return {
        id: stored,
        scope: meta?.scope === 'sync' ? 'sync' : 'local',
      };
    }
  } catch {
    // Ignore storage errors.
  }
  return { id: buildDefaultStyle, scope: 'build' };
}

function getActiveStyle(defaultStyle: SiteTemplateId): SiteTemplateId {
  const effectiveDefault = getEffectiveDefaultInfo(defaultStyle).id;
  return resolveTemplateId(document.documentElement.dataset.style, effectiveDefault);
}

function triggerSmoothTransition(): void {
  const root = document.documentElement;
  window.clearTimeout(switchTimer);
  root.classList.add('is-style-switching');
  switchTimer = window.setTimeout(() => {
    root.classList.remove('is-style-switching');
  }, 260);
}

function maybeSyncPreferredTheme(meta: SiteTemplateMeta): void {
  try {
    if (localStorage.getItem(THEME_STORAGE_KEY)) return;
  } catch {
    return;
  }
  if (meta.preferredTheme === 'auto') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = prefersDark ? 'dark' : 'light';
    return;
  }
  document.documentElement.dataset.theme = meta.preferredTheme;
}

function setMenuStatus(text: string, kind: 'ok' | 'err' | 'info' = 'info'): void {
  document.querySelectorAll<HTMLElement>('[data-style-status]').forEach((el) => {
    if (!text) {
      el.hidden = true;
      el.textContent = '';
      el.classList.remove('is-ok', 'is-err', 'is-info');
      return;
    }
    el.hidden = false;
    el.textContent = text;
    el.classList.remove('is-ok', 'is-err', 'is-info');
    el.classList.add(`is-${kind}`);
  });
}

function showAuthDrawer(targetId: SiteTemplateId | null): void {
  pendingAuthDefaultId = targetId;
  const meta = targetId ? getTemplateMeta(targetId) : null;
  document.querySelectorAll<HTMLFormElement>('[data-style-auth]').forEach((form) => {
    form.hidden = !targetId;
    const title = form.querySelector<HTMLElement>('[data-style-auth-title]');
    if (title && meta) {
      title.textContent = `设为全站默认：「${meta.name}」`;
    }
    if (targetId) {
      const pw = form.querySelector<HTMLInputElement>('input[name="password"]');
      if (pw) {
        pw.value = '';
        window.setTimeout(() => pw.focus(), 30);
      }
    }
  });
}

function setSavingState(saving: boolean): void {
  isSavingDefault = saving;
  document.querySelectorAll<HTMLButtonElement>('[data-style-make-default]').forEach((btn) => {
    btn.disabled = saving;
  });
  document.querySelectorAll<HTMLButtonElement>('[data-style-set-default]').forEach((btn) => {
    btn.disabled = saving;
  });
  document.querySelectorAll<HTMLButtonElement>('[data-style-auth-submit]').forEach((btn) => {
    btn.disabled = saving;
    btn.textContent = saving ? '同步中…' : '登录并同步全站';
  });
}

function closeAllMenus(): void {
  showAuthDrawer(null);
  document.querySelectorAll<HTMLElement>('[data-style-switcher]').forEach((wrap) => {
    wrap.classList.remove('is-open');
    const trigger = wrap.querySelector<HTMLButtonElement>('[data-style-trigger]');
    const menu = wrap.querySelector<HTMLElement>('[data-style-menu]');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (menu) menu.hidden = true;
  });
}

function syncSwitcherDom(buildDefaultStyle: SiteTemplateId): void {
  const defInfo = getEffectiveDefaultInfo(buildDefaultStyle);
  const effectiveDefault = defInfo.id;
  const activeId = getActiveStyle(buildDefaultStyle);
  const activeMeta = getTemplateMeta(activeId);

  let hasStoredOverride = false;
  let hasPreviewOverride = false;
  try {
    const stored = localStorage.getItem(STYLE_STORAGE_KEY);
    hasStoredOverride = Boolean(stored && isValidTemplateId(stored) && stored !== effectiveDefault);
    const preview = sessionStorage.getItem(STYLE_PREVIEW_STORAGE_KEY);
    hasPreviewOverride = Boolean(
      preview && isValidTemplateId(preview) && preview !== effectiveDefault,
    );
  } catch {
    hasStoredOverride = false;
    hasPreviewOverride = false;
  }
  const queryStyle = readQueryStyle();
  const hasQueryOverride = Boolean(queryStyle && queryStyle !== effectiveDefault);
  const hasTempOverride =
    hasStoredOverride || hasPreviewOverride || hasQueryOverride || activeId !== effectiveDefault;
  const hasLocalOnlyDefault = defInfo.scope === 'local' && effectiveDefault !== buildDefaultStyle;

  document.querySelectorAll<HTMLElement>('[data-style-switcher]').forEach((wrap) => {
    const label = wrap.querySelector<HTMLElement>('[data-style-current-label]');
    if (label) label.textContent = activeMeta.name;

    const setDefBtn = wrap.querySelector<HTMLButtonElement>('[data-style-set-default]');
    if (setDefBtn) {
      setDefBtn.hidden = activeId === effectiveDefault;
    }

    const resetBtn = wrap.querySelector<HTMLButtonElement>('[data-style-reset]');
    if (resetBtn) {
      resetBtn.hidden = !(hasTempOverride || hasLocalOnlyDefault);
      resetBtn.textContent = hasTempOverride ? '恢复默认' : '还原站点默认';
    }

    wrap.querySelectorAll<HTMLElement>('[data-style-row]').forEach((row) => {
      const id = row.dataset.styleRow || '';
      const isActive = id === activeId;
      const isDef = id === effectiveDefault;
      row.classList.toggle('is-active', isActive);
      row.classList.toggle('is-default', isDef);

      const btn = row.querySelector<HTMLButtonElement>('[data-style-option]');
      if (btn) {
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
      }

      const badge = row.querySelector<HTMLElement>('[data-style-default-badge]');
      if (badge) {
        badge.hidden = !isDef;
        badge.textContent = isDef && hasLocalOnlyDefault ? '本机默认' : '默认';
      }

      const mkBtn = row.querySelector<HTMLButtonElement>('[data-style-make-default]');
      if (mkBtn) {
        mkBtn.hidden = isDef;
      }
    });
  });

  if (window.__siteStyle) {
    window.__siteStyle.defaultStyle = effectiveDefault;
  }
}

export function initStyleSwitcher(): void {
  const appearance = getDefaultSiteAppearance();
  const buildDefaultStyle = appearance.defaultTemplate;
  const allowVisitorSwitch = appearance.allowVisitorSwitch;

  const applyStyle = (
    targetId: string,
    options: {
      persist?: boolean;
      animate?: boolean;
      source?: SiteStyleChangeDetail['source'];
    } = {},
  ): SiteTemplateId => {
    const effectiveDefault = getEffectiveDefaultInfo(buildDefaultStyle).id;
    const previous = getActiveStyle(buildDefaultStyle);
    const next = resolveTemplateId(targetId, effectiveDefault);
    const animate = options.animate ?? true;
    const persist = options.persist ?? true;
    const source = options.source ?? 'api';

    if (animate && next !== previous) {
      triggerSmoothTransition();
    }

    document.documentElement.dataset.style = next;
    maybeSyncPreferredTheme(getTemplateMeta(next));

    if (persist) {
      try {
        sessionStorage.removeItem(STYLE_PREVIEW_STORAGE_KEY);
        localStorage.setItem(STYLE_STORAGE_KEY, next);
      } catch {
        // Ignore storage quota or private-mode errors.
      }
      clearQueryStyleParam();
    }

    syncSwitcherDom(buildDefaultStyle);

    if (next !== previous) {
      window.dispatchEvent(
        new CustomEvent<SiteStyleChangeDetail>('site:style-change', {
          detail: { style: next, previous, source },
        }),
      );
    }
    return next;
  };

  const commitLocalDefault = (
    nextDefault: SiteTemplateId,
    scope: 'sync' | 'local',
    animate: boolean,
  ): void => {
    const previous = getActiveStyle(buildDefaultStyle);
    try {
      localStorage.setItem(STYLE_DEFAULT_STORAGE_KEY, nextDefault);
      localStorage.setItem(
        STYLE_DEFAULT_META_KEY,
        JSON.stringify({ base: buildDefaultStyle, scope } satisfies StoredDefaultMeta),
      );
      localStorage.removeItem(STYLE_STORAGE_KEY);
      sessionStorage.removeItem(STYLE_PREVIEW_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    clearQueryStyleParam();

    if (animate && nextDefault !== previous) {
      triggerSmoothTransition();
    }

    document.documentElement.dataset.style = nextDefault;
    maybeSyncPreferredTheme(getTemplateMeta(nextDefault));
    syncSwitcherDom(buildDefaultStyle);

    if (nextDefault !== previous) {
      window.dispatchEvent(
        new CustomEvent<SiteStyleChangeDetail>('site:style-change', {
          detail: { style: nextDefault, previous, source: 'default' },
        }),
      );
    }
  };

  const setDefaultStyle = async (
    targetId: string,
    options: { localOnly?: boolean; animate?: boolean } = {},
  ): Promise<SetDefaultResult> => {
    const nextDefault = resolveTemplateId(targetId, getEffectiveDefaultInfo(buildDefaultStyle).id);
    const meta = getTemplateMeta(nextDefault);
    const animate = options.animate ?? true;

    if (options.localOnly) {
      showAuthDrawer(null);
      commitLocalDefault(nextDefault, 'local', animate);
      const message = `✓ 已将「${meta.name}」设为当前浏览器默认`;
      setMenuStatus(message, 'ok');
      return { ok: true, scope: 'local', style: nextDefault, message };
    }

    if (isSavingDefault) {
      return { ok: false, scope: 'error', style: nextDefault, message: '正在保存，请稍候…' };
    }

    setSavingState(true);
    setMenuStatus(`正在将「${meta.name}」设为默认模板…`, 'info');

    try {
      const res = await fetch('/api/appearance', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultTemplate: nextDefault,
          allowVisitorSwitch,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');

      if (res.status === 401) {
        setMenuStatus('请先验证站长密码以同步全站默认，或选择「仅设为本机默认」。', 'info');
        showAuthDrawer(nextDefault);
        return { ok: false, scope: 'auth-required', style: nextDefault };
      }

      if (res.status === 404 || res.status === 405 || res.status === 501 || !isJson) {
        // Local preview / static dev environment without serverless functions
        showAuthDrawer(null);
        commitLocalDefault(nextDefault, 'local', animate);
        const message = `✓ 已将「${meta.name}」设为当前浏览器默认（线上站点登录后可同步全站）`;
        setMenuStatus(message, 'ok');
        return { ok: true, scope: 'local', style: nextDefault, message };
      }

      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        const errMsg = data.error || `保存失败（HTTP ${res.status}）`;
        setMenuStatus(`⚠ ${errMsg}`, 'err');
        return { ok: false, scope: 'error', style: nextDefault, message: errMsg };
      }

      showAuthDrawer(null);
      commitLocalDefault(nextDefault, 'sync', animate);
      const message = `✓ 已将「${meta.name}」设为全站默认（已提交 GitHub，约 1 分钟后全站生效）`;
      setMenuStatus(message, 'ok');
      return { ok: true, scope: 'sync', style: nextDefault, message };
    } catch {
      // Network unavailable or static-only server
      showAuthDrawer(null);
      commitLocalDefault(nextDefault, 'local', animate);
      const message = `✓ 已将「${meta.name}」设为当前浏览器默认（线上站点登录后可同步全站）`;
      setMenuStatus(message, 'ok');
      return { ok: true, scope: 'local', style: nextDefault, message };
    } finally {
      setSavingState(false);
    }
  };

  const resetStyle = (options: { animate?: boolean } = {}): SiteTemplateId => {
    const defInfo = getEffectiveDefaultInfo(buildDefaultStyle);
    const activeId = getActiveStyle(buildDefaultStyle);
    let hasTemp = activeId !== defInfo.id || Boolean(readQueryStyle());
    try {
      const stored = localStorage.getItem(STYLE_STORAGE_KEY);
      const preview = sessionStorage.getItem(STYLE_PREVIEW_STORAGE_KEY);
      if (stored && stored !== defInfo.id) hasTemp = true;
      if (preview && preview !== defInfo.id) hasTemp = true;
    } catch {
      // Ignore storage errors.
    }

    let targetDefault = defInfo.id;
    try {
      sessionStorage.removeItem(STYLE_PREVIEW_STORAGE_KEY);
      localStorage.removeItem(STYLE_STORAGE_KEY);
      if (!hasTemp && defInfo.scope === 'local' && defInfo.id !== buildDefaultStyle) {
        localStorage.removeItem(STYLE_DEFAULT_STORAGE_KEY);
        localStorage.removeItem(STYLE_DEFAULT_META_KEY);
        targetDefault = buildDefaultStyle;
      }
    } catch {
      // Ignore storage errors.
    }
    clearQueryStyleParam();

    if ((options.animate ?? true) && targetDefault !== activeId) {
      triggerSmoothTransition();
    }

    document.documentElement.dataset.style = targetDefault;
    maybeSyncPreferredTheme(getTemplateMeta(targetDefault));
    syncSwitcherDom(buildDefaultStyle);

    if (targetDefault !== activeId) {
      window.dispatchEvent(
        new CustomEvent<SiteStyleChangeDetail>('site:style-change', {
          detail: { style: targetDefault, previous: activeId, source: 'reset' },
        }),
      );
    }
    return targetDefault;
  };

  window.__siteStyle = {
    get: () => getActiveStyle(buildDefaultStyle),
    getDefault: () => getEffectiveDefaultInfo(buildDefaultStyle).id,
    set: (id, opts) =>
      applyStyle(id, {
        persist: opts?.persist ?? true,
        animate: opts?.animate ?? true,
        source: opts?.source ?? 'api',
      }),
    setDefault: setDefaultStyle,
    reset: resetStyle,
    list: () => SITE_TEMPLATES,
    defaultStyle: getEffectiveDefaultInfo(buildDefaultStyle).id,
  };

  syncSwitcherDom(buildDefaultStyle);

  if (initialized) return;
  initialized = true;

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const trigger = target.closest<HTMLButtonElement>('[data-style-trigger]');
    if (trigger) {
      const wrap = trigger.closest<HTMLElement>('[data-style-switcher]');
      const menu = wrap?.querySelector<HTMLElement>('[data-style-menu]');
      if (!wrap || !menu) return;
      const willOpen = menu.hidden;
      closeAllMenus();
      if (willOpen) {
        setMenuStatus('');
        wrap.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        menu.hidden = false;
      }
      return;
    }

    const mkDefBtn = target.closest<HTMLButtonElement>('[data-style-make-default]');
    if (mkDefBtn) {
      event.stopPropagation();
      const targetId = mkDefBtn.dataset.styleMakeDefault;
      if (targetId) {
        void setDefaultStyle(targetId, { animate: true });
      }
      return;
    }

    const setDefBtn = target.closest<HTMLButtonElement>('[data-style-set-default]');
    if (setDefBtn) {
      event.stopPropagation();
      void setDefaultStyle(getActiveStyle(buildDefaultStyle), { animate: true });
      return;
    }

    const localDefBtn = target.closest<HTMLButtonElement>('[data-style-local-default]');
    if (localDefBtn) {
      event.stopPropagation();
      const targetId = pendingAuthDefaultId || getActiveStyle(buildDefaultStyle);
      void setDefaultStyle(targetId, { localOnly: true, animate: true });
      return;
    }

    const authCancelBtn = target.closest<HTMLButtonElement>('[data-style-auth-cancel]');
    if (authCancelBtn) {
      event.stopPropagation();
      showAuthDrawer(null);
      setMenuStatus('');
      return;
    }

    if (target.closest('[data-style-auth]')) {
      return;
    }

    const optionBtn = target.closest<HTMLButtonElement>('[data-style-option]');
    if (optionBtn) {
      const nextId = optionBtn.dataset.styleOption;
      if (nextId) {
        applyStyle(nextId, { persist: true, animate: true, source: 'user' });
      }
      closeAllMenus();
      return;
    }

    const resetBtn = target.closest<HTMLButtonElement>('[data-style-reset]');
    if (resetBtn) {
      resetStyle({ animate: true });
      closeAllMenus();
      return;
    }

    if (!target.closest('[data-style-switcher]')) {
      closeAllMenus();
    }
  });

  document.addEventListener('submit', (event) => {
    const form =
      event.target instanceof HTMLFormElement && event.target.matches('[data-style-auth]')
        ? event.target
        : null;
    if (!form) return;
    event.preventDefault();
    if (isSavingDefault || !pendingAuthDefaultId) return;

    const targetId = pendingAuthDefaultId;
    const fd = new FormData(form);
    const username = String(fd.get('username') || '').trim();
    const password = String(fd.get('password') || '');

    if (!username || !password) {
      setMenuStatus('⚠ 请输入管理员账号和密码。', 'err');
      return;
    }

    setSavingState(true);
    setMenuStatus('正在验证站长身份…', 'info');

    void (async () => {
      try {
        const authRes = await fetch('/api/auth', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const authData = (await authRes.json().catch(() => ({}))) as {
          authenticated?: boolean;
          error?: string;
        };
        if (!authRes.ok || !authData.authenticated) {
          setMenuStatus(`⚠ ${authData.error || '账号或密码错误'}`, 'err');
          setSavingState(false);
          return;
        }
        setSavingState(false);
        await setDefaultStyle(targetId, { animate: true });
      } catch {
        setMenuStatus('⚠ 无法连接登录接口，可点击「仅设为本机默认」。', 'err');
        setSavingState(false);
      }
    })();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeAllMenus();
    }
  });

  document.addEventListener('astro:page-load', () => {
    closeAllMenus();
    syncSwitcherDom(buildDefaultStyle);
  });
}
