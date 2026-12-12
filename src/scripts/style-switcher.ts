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
export const THEME_STORAGE_KEY = 'theme';

export interface SiteStyleChangeDetail {
  style: SiteTemplateId;
  previous: SiteTemplateId;
  source: 'user' | 'reset' | 'api' | 'sync';
}

export interface SiteStyleController {
  get: () => SiteTemplateId;
  set: (
    id: string,
    options?: { persist?: boolean; animate?: boolean; source?: 'user' | 'api' },
  ) => SiteTemplateId;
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

function getActiveStyle(defaultStyle: SiteTemplateId): SiteTemplateId {
  return resolveTemplateId(document.documentElement.dataset.style, defaultStyle);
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

function closeAllMenus(): void {
  document.querySelectorAll<HTMLElement>('[data-style-switcher]').forEach((wrap) => {
    wrap.classList.remove('is-open');
    const trigger = wrap.querySelector<HTMLButtonElement>('[data-style-trigger]');
    const menu = wrap.querySelector<HTMLElement>('[data-style-menu]');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (menu) menu.hidden = true;
  });
}

function syncSwitcherDom(defaultStyle: SiteTemplateId): void {
  const activeId = getActiveStyle(defaultStyle);
  const activeMeta = getTemplateMeta(activeId);
  let hasStoredOverride = false;
  let hasPreviewOverride = false;
  try {
    const stored = localStorage.getItem(STYLE_STORAGE_KEY);
    hasStoredOverride = Boolean(stored && isValidTemplateId(stored) && stored !== defaultStyle);
    const preview = sessionStorage.getItem(STYLE_PREVIEW_STORAGE_KEY);
    hasPreviewOverride = Boolean(preview && isValidTemplateId(preview) && preview !== defaultStyle);
  } catch {
    hasStoredOverride = false;
    hasPreviewOverride = false;
  }
  const hasQueryOverride = Boolean(readQueryStyle() && readQueryStyle() !== defaultStyle);

  document.querySelectorAll<HTMLElement>('[data-style-switcher]').forEach((wrap) => {
    const label = wrap.querySelector<HTMLElement>('[data-style-current-label]');
    if (label) label.textContent = activeMeta.name;

    const resetBtn = wrap.querySelector<HTMLButtonElement>('[data-style-reset]');
    if (resetBtn) {
      resetBtn.hidden = !(hasStoredOverride || hasPreviewOverride || hasQueryOverride);
    }

    wrap.querySelectorAll<HTMLButtonElement>('[data-style-option]').forEach((btn) => {
      const id = btn.dataset.styleOption || '';
      const isActive = id === activeId;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
    });
  });
}

export function initStyleSwitcher(): void {
  const appearance = getDefaultSiteAppearance();
  const defaultStyle = appearance.defaultTemplate;

  const applyStyle = (
    targetId: string,
    options: {
      persist?: boolean;
      animate?: boolean;
      source?: SiteStyleChangeDetail['source'];
    } = {},
  ): SiteTemplateId => {
    const previous = getActiveStyle(defaultStyle);
    const next = resolveTemplateId(targetId, defaultStyle);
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

    syncSwitcherDom(defaultStyle);

    if (next !== previous) {
      window.dispatchEvent(
        new CustomEvent<SiteStyleChangeDetail>('site:style-change', {
          detail: { style: next, previous, source },
        }),
      );
    }
    return next;
  };

  const resetStyle = (options: { animate?: boolean } = {}): SiteTemplateId => {
    const previous = getActiveStyle(defaultStyle);
    try {
      sessionStorage.removeItem(STYLE_PREVIEW_STORAGE_KEY);
      localStorage.removeItem(STYLE_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    clearQueryStyleParam();

    if ((options.animate ?? true) && defaultStyle !== previous) {
      triggerSmoothTransition();
    }

    document.documentElement.dataset.style = defaultStyle;
    maybeSyncPreferredTheme(getTemplateMeta(defaultStyle));
    syncSwitcherDom(defaultStyle);

    if (defaultStyle !== previous) {
      window.dispatchEvent(
        new CustomEvent<SiteStyleChangeDetail>('site:style-change', {
          detail: { style: defaultStyle, previous, source: 'reset' },
        }),
      );
    }
    return defaultStyle;
  };

  window.__siteStyle = {
    get: () => getActiveStyle(defaultStyle),
    set: (id, opts) =>
      applyStyle(id, {
        persist: opts?.persist ?? true,
        animate: opts?.animate ?? true,
        source: opts?.source ?? 'api',
      }),
    reset: resetStyle,
    list: () => SITE_TEMPLATES,
    defaultStyle,
  };

  syncSwitcherDom(defaultStyle);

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
        wrap.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        menu.hidden = false;
      }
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

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeAllMenus();
    }
  });

  document.addEventListener('astro:page-load', () => {
    closeAllMenus();
    syncSwitcherDom(defaultStyle);
  });
}
