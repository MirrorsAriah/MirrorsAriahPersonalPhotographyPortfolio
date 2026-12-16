import {
  formatBytes,
  isoToLocalDateTimeInput,
  localDateTimeToIso,
  processPhotoFile,
  titleFromFilename,
  toLocalDateTimeInput,
  type CompressionPreset,
  type ExtractedExif,
  type ProcessedImage,
} from './image-processor';
import {
  SITE_TEMPLATES,
  getDefaultSiteAppearance,
  type SiteAppearanceConfig,
  type SiteTemplateId,
  type SiteTemplateMeta,
} from '../../config/templates';

interface AuthCapabilities {
  password: boolean;
  github: boolean;
  githubToken: boolean;
  sessionSecret: boolean;
}

interface AuthStatus {
  authenticated: boolean;
  user: string | null;
  method: 'password' | 'github' | null;
  capabilities: AuthCapabilities;
}

interface WorkExif {
  camera?: string;
  lens?: string;
  filmStock?: string;
  format?: string;
  focalLength?: string;
  aperture?: string;
  shutter?: string;
  iso?: string | number;
}

interface WorkPhotoMeta {
  src?: string;
  caption?: string;
  roll?: string;
  location?: string;
  date?: string;
  exif?: WorkExif;
}

interface WorkData {
  title: string;
  description: string;
  thumbnail?: string;
  gallery: string[];
  tech: string[];
  location?: string;
  exif?: WorkExif;
  photoMeta?: WorkPhotoMeta[];
  order?: number;
  publishDate: string;
  link?: string;
  repo?: string;
}

interface RepoWorkItem {
  path: string;
  filename: string;
  slug: string;
  data: WorkData;
  body: string;
  referencedImages: string[];
}

interface UploadedBlobRef {
  path: string;
  relativePath: string;
  sha: string;
}

interface UploadDraftItem {
  id: string;
  file: File;
  originalName: string;
  processing: boolean;
  processed?: ProcessedImage;
  processError?: string;
  selected: boolean;
  title: string;
  description: string;
  roll: string;
  location: string;
  tech: string[];
  publishDate: string;
  order: string;
  body: string;
  exif: ExtractedExif;
  uploadStatus: 'idle' | 'uploading' | 'done' | 'error';
  uploadError?: string;
  uploadedBlob?: UploadedBlobRef;
}

interface SeriesMeta {
  title: string;
  description: string;
  location: string;
  tech: string[];
  publishDate: string;
  order: string;
  body: string;
  exif: ExtractedExif;
}

interface PendingUploadForEdit {
  id: string;
  relativePath: string;
  repoPath: string;
  previewUrl: string;
  processed: ProcessedImage;
  uploadedBlob?: UploadedBlobRef;
}

interface EditModalState {
  workPath: string;
  title: string;
  description: string;
  location: string;
  publishDate: string;
  order: string;
  tech: string[];
  body: string;
  exif: WorkExif;
  images: string[]; // relative paths (../../assets/uploads/...)
  photoMeta: WorkPhotoMeta[]; // aligned 1:1 with images
  newUploads: PendingUploadForEdit[];
  saving: boolean;
}

const PRESET_TAGS = [
  '城市风光',
  '自然风光',
  '人文纪实',
  '数码摄影',
  '胶片摄影',
  '海岛',
  '日落',
  '光影',
  '建筑',
  '云朵',
];

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function relativeToRepoPath(rel: string): string | null {
  const clean = rel.trim().replace(/\\/g, '/');
  if (!clean.startsWith('../../assets/uploads/')) return null;
  return `src/assets/uploads/${clean.slice('../../assets/uploads/'.length)}`;
}

async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error(`服务器响应异常 (${res.status})`);
  }
  if (!res.ok) {
    throw new Error(typeof parsed.error === 'string' ? parsed.error : `请求失败 (${res.status})`);
  }
  return parsed as T;
}

async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

export function initAdminStudio(): void {
  const root = document.getElementById('admin-root');
  if (!root) return;

  const params = new URLSearchParams(window.location.search);
  const initialError = params.get('error') || '';
  if (initialError) {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('error');
    window.history.replaceState({}, '', cleanUrl.toString());
  }

  const state: {
    loadingAuth: boolean;
    auth: AuthStatus | null;
    loginError: string;
    loggingIn: boolean;
    loginUsername: string;
    activeTab: 'upload' | 'manage' | 'appearance';
    preset: CompressionPreset;
    uploadMode: 'single' | 'series';
    items: UploadDraftItem[];
    seriesMeta: SeriesMeta;
    commitMessage: string;
    publishing: boolean;
    publishStatus: string;
    publishResult: { commitSha: string; commitUrl: string; filesChanged: number } | null;
    publishError: string;
    manageLoading: boolean;
    manageLoaded: boolean;
    manageError: string;
    works: RepoWorkItem[];
    originalWorksMap: Map<string, RepoWorkItem>;
    dirtyPaths: Set<string>;
    deletedPaths: Set<string>;
    orphanImagesToDelete: Set<string>;
    pendingEditUploads: Map<string, PendingUploadForEdit>;
    manageSaving: boolean;
    manageResult: { commitSha: string; commitUrl: string } | null;
    editModal: EditModalState | null;
    appearanceLoading: boolean;
    appearanceLoaded: boolean;
    appearanceError: string;
    appearanceSaving: boolean;
    appearanceConfig: SiteAppearanceConfig;
    appearanceDraft: SiteAppearanceConfig;
    appearanceTemplates: readonly SiteTemplateMeta[];
    appearanceResult: { commitSha: string; commitUrl: string } | null;
  } = {
    loadingAuth: true,
    auth: null,
    loginError: initialError,
    loggingIn: false,
    loginUsername: 'MirrorsAriah',
    activeTab: 'upload',
    preset: '2400',
    uploadMode: 'single',
    items: [],
    seriesMeta: {
      title: '',
      description: '',
      location: '',
      tech: [],
      publishDate: toLocalDateTimeInput(new Date()),
      order: '',
      body: '',
      exif: {},
    },
    commitMessage: '',
    publishing: false,
    publishStatus: '',
    publishResult: null,
    publishError: '',
    manageLoading: false,
    manageLoaded: false,
    manageError: '',
    works: [],
    originalWorksMap: new Map(),
    dirtyPaths: new Set(),
    deletedPaths: new Set(),
    orphanImagesToDelete: new Set(),
    pendingEditUploads: new Map(),
    manageSaving: false,
    manageResult: null,
    editModal: null,
    appearanceLoading: false,
    appearanceLoaded: false,
    appearanceError: '',
    appearanceSaving: false,
    appearanceConfig: getDefaultSiteAppearance(),
    appearanceDraft: getDefaultSiteAppearance(),
    appearanceTemplates: SITE_TEMPLATES,
    appearanceResult: null,
  };

  function revokeDraftPreview(item: UploadDraftItem): void {
    if (item.processed?.previewUrl) {
      URL.revokeObjectURL(item.processed.previewUrl);
    }
  }

  function buildExifForPublish(exif: ExtractedExif | WorkExif | undefined): WorkExif | undefined {
    if (!exif) return undefined;
    const result: WorkExif = {};
    if (exif.camera?.trim()) result.camera = exif.camera.trim();
    if (exif.lens?.trim()) result.lens = exif.lens.trim();
    if (exif.filmStock?.trim()) result.filmStock = exif.filmStock.trim();
    if (exif.format?.trim()) result.format = exif.format.trim();
    if (exif.focalLength?.trim()) result.focalLength = exif.focalLength.trim();
    if (exif.aperture?.trim()) result.aperture = exif.aperture.trim();
    if (exif.shutter?.trim()) result.shutter = exif.shutter.trim();
    if (exif.iso !== undefined && String(exif.iso).trim()) {
      const isoStr = String(exif.iso).trim();
      result.iso = /^\d+$/.test(isoStr) ? Number(isoStr) : isoStr;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }

  function syncSeriesFromCover(force = false): void {
    const cover = state.items[0];
    if (!cover) return;
    if (force || (!state.seriesMeta.exif.camera && !state.seriesMeta.exif.lens)) {
      state.seriesMeta.exif = { ...cover.exif };
    }
    if (force && cover.exif.shootDate) {
      state.seriesMeta.publishDate = cover.exif.shootDate;
    }
  }

  async function addFilesToQueue(files: FileList | File[]): Promise<void> {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (!list.length) return;

    state.publishResult = null;
    state.publishError = '';

    const newItems: UploadDraftItem[] = list.map((file) => ({
      id: uid(),
      file,
      originalName: file.name,
      processing: true,
      selected: true,
      title: titleFromFilename(file.name),
      description: '',
      roll: '',
      location: '',
      tech: [],
      publishDate: toLocalDateTimeInput(new Date()),
      order: '',
      body: '',
      exif: {},
      uploadStatus: 'idle',
    }));

    state.items.push(...newItems);
    render();

    await runPool(newItems, 3, async (item) => {
      try {
        const processed = await processPhotoFile(item.file, state.preset);
        item.processed = processed;
        item.exif = { ...processed.exif };
        if (processed.exif.shootDate) {
          item.publishDate = processed.exif.shootDate;
        }
        item.processing = false;
      } catch (err) {
        item.processing = false;
        item.processError = err instanceof Error ? err.message : '图片处理失败';
      }
      render();
    });

    if (state.uploadMode === 'series') {
      syncSeriesFromCover(false);
      render();
    }
  }

  async function reprocessQueueWithPreset(preset: CompressionPreset): Promise<void> {
    state.preset = preset;
    if (!state.items.length) {
      render();
      return;
    }
    for (const item of state.items) {
      revokeDraftPreview(item);
      item.processing = true;
      item.processError = undefined;
      item.uploadedBlob = undefined;
      item.uploadStatus = 'idle';
    }
    render();

    await runPool(state.items, 3, async (item) => {
      try {
        item.processed = await processPhotoFile(item.file, preset);
        item.processing = false;
      } catch (err) {
        item.processing = false;
        item.processError = err instanceof Error ? err.message : '重新处理失败';
      }
      render();
    });
  }

  async function loadAuth(): Promise<void> {
    state.loadingAuth = true;
    render();
    try {
      state.auth = await apiJson<AuthStatus>('/api/auth');
    } catch (err) {
      state.loginError = err instanceof Error ? err.message : '检查登录状态失败';
    } finally {
      state.loadingAuth = false;
      render();
    }
  }

  async function loadWorks(): Promise<void> {
    state.manageLoading = true;
    state.manageError = '';
    render();
    try {
      const res = await apiJson<{ works: RepoWorkItem[] }>('/api/works');
      state.works = res.works;
      state.originalWorksMap = new Map(
        res.works.map((w) => [w.path, structuredClone(w) as RepoWorkItem]),
      );
      state.dirtyPaths.clear();
      state.deletedPaths.clear();
      state.orphanImagesToDelete.clear();
      for (const u of state.pendingEditUploads.values()) {
        URL.revokeObjectURL(u.previewUrl);
      }
      state.pendingEditUploads.clear();
      state.manageLoaded = true;
    } catch (err) {
      state.manageError = err instanceof Error ? err.message : '拉取作品失败';
    } finally {
      state.manageLoading = false;
      render();
    }
  }

  function recomputeOrphanImages(): void {
    const activeImages = new Set<string>();
    for (const w of state.works) {
      if (state.deletedPaths.has(w.path)) continue;
      if (w.data.thumbnail) {
        const p = relativeToRepoPath(w.data.thumbnail);
        if (p) activeImages.add(p);
      }
      for (const g of w.data.gallery) {
        const p = relativeToRepoPath(g);
        if (p) activeImages.add(p);
      }
    }

    const candidates = new Set<string>();
    for (const delPath of state.deletedPaths) {
      const orig = state.originalWorksMap.get(delPath);
      if (!orig) continue;
      for (const imgPath of orig.referencedImages) {
        if (!activeImages.has(imgPath)) {
          candidates.add(imgPath);
        }
      }
    }
    state.orphanImagesToDelete = candidates;
  }

  async function handlePublishUploads(): Promise<void> {
    if (state.publishing) return;
    state.publishError = '';
    state.publishResult = null;

    const readyItems = state.items.filter((i) => !i.processing && i.processed && !i.processError);
    if (!readyItems.length) {
      state.publishError = '请先添加至少一张有效图片';
      render();
      return;
    }

    if (state.uploadMode === 'single') {
      const missingTitleIdx = readyItems.findIndex((item) => !item.title.trim());
      if (missingTitleIdx >= 0) {
        state.publishError = `第 ${missingTitleIdx + 1} 张照片还未填写作品标题`;
        render();
        return;
      }
    } else if (!state.seriesMeta.title.trim()) {
      state.publishError = '请先填写组图系列标题';
      render();
      return;
    }

    state.publishing = true;
    let uploadedCount = 0;
    const totalToUpload = readyItems.filter((i) => !i.uploadedBlob).length;
    state.publishStatus =
      totalToUpload > 0 ? `正在上传图片 (0 / ${totalToUpload})...` : '正在提交...';
    render();

    try {
      await runPool(readyItems, 3, async (item) => {
        if (item.uploadedBlob || !item.processed) return;
        item.uploadStatus = 'uploading';
        item.uploadError = undefined;
        render();
        try {
          const blob = await apiJson<UploadedBlobRef>('/api/upload-blob', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              filename: item.processed.filename,
              contentBase64: item.processed.contentBase64,
            }),
          });
          item.uploadedBlob = blob;
          item.uploadStatus = 'done';
          uploadedCount++;
          state.publishStatus = `正在上传图片 (${uploadedCount} / ${totalToUpload})...`;
        } catch (err) {
          item.uploadStatus = 'error';
          item.uploadError = err instanceof Error ? err.message : '上传失败';
          throw err;
        } finally {
          render();
        }
      });

      state.publishStatus = '正在创建 GitHub 单次原子 Commit...';
      render();

      const blobs = readyItems
        .map((i) => i.uploadedBlob)
        .filter((b): b is UploadedBlobRef => Boolean(b))
        .map((b) => ({ path: b.path, sha: b.sha }));

      let worksToWrite: Array<{ slug?: string; data: WorkData; body?: string }>;
      if (state.uploadMode === 'single') {
        worksToWrite = readyItems.map((item) => {
          const orderNum = item.order.trim() ? Number(item.order.trim()) : undefined;
          return {
            slug: `work-${Date.now()}`,
            data: {
              title: item.title.trim(),
              description: item.description.trim(),
              thumbnail: item.uploadedBlob!.relativePath,
              gallery: [],
              tech: [...item.tech],
              location: item.location.trim() || undefined,
              exif: buildExifForPublish(item.exif),
              order: orderNum !== undefined && Number.isFinite(orderNum) ? orderNum : undefined,
              publishDate: localDateTimeToIso(item.publishDate),
            },
            body: item.body.trim() || undefined,
          };
        });
      } else {
        const orderNum = state.seriesMeta.order.trim()
          ? Number(state.seriesMeta.order.trim())
          : undefined;
        const [cover, ...rest] = readyItems;
        const photoMetaList: WorkPhotoMeta[] = readyItems.map((item) => {
          const meta: WorkPhotoMeta = {
            src: item.uploadedBlob!.relativePath,
          };
          if (item.description.trim()) meta.caption = item.description.trim();
          if (item.roll.trim()) meta.roll = item.roll.trim();
          if (item.location.trim()) meta.location = item.location.trim();
          const itemDate =
            item.exif.shootDate || item.publishDate !== state.seriesMeta.publishDate
              ? localDateTimeToIso(item.publishDate)
              : '';
          if (itemDate) meta.date = itemDate;
          const cleanEx = buildExifForPublish(item.exif);
          if (cleanEx) meta.exif = cleanEx;
          return meta;
        });
        const hasPerPhotoData = photoMetaList.some(
          (m) => Boolean(m.caption || m.roll || m.location || m.date || m.exif),
        );
        worksToWrite = [
          {
            slug: `series-${Date.now()}`,
            data: {
              title: state.seriesMeta.title.trim(),
              description: state.seriesMeta.description.trim(),
              thumbnail: cover.uploadedBlob!.relativePath,
              gallery: rest.map((i) => i.uploadedBlob!.relativePath),
              tech: [...state.seriesMeta.tech],
              location: state.seriesMeta.location.trim() || undefined,
              exif: buildExifForPublish(state.seriesMeta.exif),
              photoMeta: hasPerPhotoData ? photoMetaList : undefined,
              order: orderNum !== undefined && Number.isFinite(orderNum) ? orderNum : undefined,
              publishDate: localDateTimeToIso(state.seriesMeta.publishDate),
            },
            body: state.seriesMeta.body.trim() || undefined,
          },
        ];
      }

      const defaultMsg =
        state.uploadMode === 'series'
          ? `发布组图作品：${state.seriesMeta.title.trim()} (${readyItems.length} 张)`
          : worksToWrite.length === 1
            ? `发布摄影作品：${worksToWrite[0].data.title}`
            : `批量发布 ${worksToWrite.length} 篇摄影作品`;

      const res = await apiJson<{ commitSha: string; commitUrl: string; filesChanged: number }>(
        '/api/publish',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            commitMessage: state.commitMessage.trim() || defaultMsg,
            blobs,
            worksToWrite,
          }),
        },
      );

      for (const item of readyItems) {
        revokeDraftPreview(item);
      }
      state.items = state.items.filter((i) => !readyItems.includes(i));
      if (state.uploadMode === 'series') {
        state.seriesMeta = {
          title: '',
          description: '',
          location: '',
          tech: [],
          publishDate: toLocalDateTimeInput(new Date()),
          order: '',
          body: '',
          exif: {},
        };
      }
      state.commitMessage = '';
      state.publishResult = res;
      state.publishStatus = '';
      state.manageLoaded = false; // 下次切到管理页时刷新最新数据
    } catch (err) {
      state.publishError = err instanceof Error ? err.message : '发布失败';
    } finally {
      state.publishing = false;
      render();
    }
  }

  async function handleSaveManageChanges(): Promise<void> {
    if (state.manageSaving) return;
    if (!state.dirtyPaths.size && !state.deletedPaths.size) return;

    state.manageSaving = true;
    state.manageError = '';
    state.manageResult = null;
    render();

    try {
      // 上传编辑弹窗中新添加的组图/封面图片
      const neededUploads = new Map<string, PendingUploadForEdit>();
      for (const workPath of state.dirtyPaths) {
        if (state.deletedPaths.has(workPath)) continue;
        const work = state.works.find((w) => w.path === workPath);
        if (!work) continue;
        const allRefs = [work.data.thumbnail, ...work.data.gallery].filter(Boolean) as string[];
        for (const rel of allRefs) {
          const pending = state.pendingEditUploads.get(rel);
          if (pending) neededUploads.set(rel, pending);
        }
      }

      const uploadList = [...neededUploads.values()];
      await runPool(uploadList, 3, async (pending) => {
        if (pending.uploadedBlob) return;
        pending.uploadedBlob = await apiJson<UploadedBlobRef>('/api/upload-blob', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: pending.processed.filename,
            contentBase64: pending.processed.contentBase64,
          }),
        });
      });

      const blobs = uploadList
        .map((u) => u.uploadedBlob)
        .filter((b): b is UploadedBlobRef => Boolean(b))
        .map((b) => ({ path: b.path, sha: b.sha }));

      const worksToWrite = [...state.dirtyPaths]
        .filter((p) => !state.deletedPaths.has(p))
        .map((p) => state.works.find((w) => w.path === p))
        .filter((w): w is RepoWorkItem => Boolean(w))
        .map((w) => ({
          path: w.path,
          data: w.data,
          body: w.body,
        }));

      const deleteWorkPaths = [...state.deletedPaths];
      const deleteImagePaths = [...state.orphanImagesToDelete];

      const res = await apiJson<{ commitSha: string; commitUrl: string }>('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commitMessage: `更新摄影作品管理（更新 ${worksToWrite.length} 篇，删除 ${deleteWorkPaths.length} 篇）`,
          blobs,
          worksToWrite,
          deleteWorkPaths,
          deleteImagePaths,
        }),
      });

      state.manageResult = res;
      await loadWorks();
    } catch (err) {
      state.manageError = err instanceof Error ? err.message : '保存更改失败';
    } finally {
      state.manageSaving = false;
      render();
    }
  }

  function isAppearanceDirty(): boolean {
    return (
      state.appearanceDraft.defaultTemplate !== state.appearanceConfig.defaultTemplate ||
      state.appearanceDraft.allowVisitorSwitch !== state.appearanceConfig.allowVisitorSwitch
    );
  }

  async function loadAppearance(): Promise<void> {
    state.appearanceLoading = true;
    state.appearanceError = '';
    render();
    try {
      const res = await apiJson<{
        appearance: SiteAppearanceConfig;
        templates: SiteTemplateMeta[];
      }>('/api/appearance');
      state.appearanceConfig = { ...res.appearance };
      state.appearanceDraft = { ...res.appearance };
      if (Array.isArray(res.templates) && res.templates.length > 0) {
        state.appearanceTemplates = res.templates;
      }
      state.appearanceLoaded = true;
    } catch (err) {
      state.appearanceError = err instanceof Error ? err.message : '读取外观配置失败';
    } finally {
      state.appearanceLoading = false;
      render();
    }
  }

  async function saveAppearance(): Promise<void> {
    if (state.appearanceSaving) return;
    state.appearanceSaving = true;
    state.appearanceError = '';
    state.appearanceResult = null;
    render();

    try {
      const res = await apiJson<{
        ok: boolean;
        appearance: SiteAppearanceConfig;
        commitSha: string;
        commitUrl: string;
      }>('/api/appearance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.appearanceDraft),
      });
      state.appearanceConfig = { ...res.appearance };
      state.appearanceDraft = { ...res.appearance };
      state.appearanceResult = { commitSha: res.commitSha, commitUrl: res.commitUrl };
    } catch (err) {
      state.appearanceError = err instanceof Error ? err.message : '保存外观配置失败';
    } finally {
      state.appearanceSaving = false;
      render();
    }
  }

  function renderHeader(): string {
    const isDark = document.documentElement.dataset.theme === 'dark';
    const auth = state.auth;
    return `
      <header class="adm-header">
        <div class="adm-header-inner">
          <div style="display:flex;align-items:center;gap:0.75rem;">
            <a class="adm-brand" href="/">梦地秘境</a>
            <span class="adm-brand-sub">摄影工作台</span>
          </div>
          ${
            auth?.authenticated
              ? `
            <nav class="adm-tabs" aria-label="后台功能切换">
              <button type="button" class="adm-tab ${state.activeTab === 'upload' ? 'is-active' : ''}" data-action="switch-tab" data-tab="upload">
                批量上传${state.items.length ? ` (${state.items.length})` : ''}
              </button>
              <button type="button" class="adm-tab ${state.activeTab === 'manage' ? 'is-active' : ''}" data-action="switch-tab" data-tab="manage">
                已发布作品${state.dirtyPaths.size + state.deletedPaths.size > 0 ? ` · ${state.dirtyPaths.size + state.deletedPaths.size} 变更` : ''}
              </button>
              <button type="button" class="adm-tab ${state.activeTab === 'appearance' ? 'is-active' : ''}" data-action="switch-tab" data-tab="appearance">
                外观模板${isAppearanceDirty() ? ' · 未保存' : ''}
              </button>
            </nav>
          `
              : ''
          }
          <div class="adm-header-actions">
            ${
              auth?.authenticated
                ? `<span class="adm-user-pill">@${esc(auth.user)} · ${auth.method === 'github' ? 'GitHub' : '账密'}</span>`
                : ''
            }
            <button type="button" class="adm-btn adm-btn--sm" data-action="toggle-theme" title="切换颜色主题">
              ${isDark ? '浅色' : '暗色'}
            </button>
            <a href="/works/" target="_blank" rel="noopener noreferrer" class="adm-btn adm-btn--sm">查看作品页 ↗</a>
            ${
              auth?.authenticated
                ? `<button type="button" class="adm-btn adm-btn--sm" data-action="logout">退出</button>`
                : ''
            }
          </div>
        </div>
      </header>
    `;
  }

  function renderLogin(): string {
    const caps = state.auth?.capabilities;
    const missingCore = caps && (!caps.sessionSecret || !caps.githubToken);

    return `
      <div class="adm-login-wrap">
        <div class="adm-login-card">
          <div>
            <h1>登录摄影工作台</h1>
            <p style="margin:0.45rem 0 0;font-size:0.85rem;color:var(--color-muted);">
              批量上传、自动读取 EXIF 参数、一键原子提交发布到 GitHub
            </p>
          </div>
          ${
            state.loginError
              ? `<div class="adm-alert adm-alert--error">${esc(state.loginError)}</div>`
              : ''
          }
          ${
            missingCore
              ? `<div class="adm-alert adm-alert--warn">
                  检测到 Netlify 环境变量尚未配置完整：
                  ${!caps.sessionSecret ? '<code>SESSION_SECRET</code> ' : ''}
                  ${!caps.githubToken ? '<code>GITHUB_TOKEN</code>' : ''}
                  ，请先在 Netlify 控制台 Site configuration → Environment variables 中设置后重新部署。
                </div>`
              : ''
          }
          <form id="adm-login-form" style="display:flex;flex-direction:column;gap:0.9rem;">
            <div class="adm-field">
              <label for="adm-username">管理员账号</label>
              <input id="adm-username" name="username" class="adm-input" type="text" autocomplete="username" value="${esc(state.loginUsername)}" ${!caps?.password ? 'disabled' : ''} required />
            </div>
            <div class="adm-field">
              <label for="adm-password">管理员密码</label>
              <input id="adm-password" name="password" class="adm-input" type="password" autocomplete="current-password" placeholder="${caps?.password ? '请输入密码' : '未配置 ADMIN_PASSWORD'}" ${!caps?.password ? 'disabled' : ''} required />
            </div>
            <button type="submit" class="adm-btn adm-btn--primary" ${!caps?.password || state.loggingIn ? 'disabled' : ''}>
              ${state.loggingIn ? '登录中...' : '使用账号密码登录'}
            </button>
          </form>

          <div class="adm-divider">或</div>

          ${
            caps?.github
              ? `<a href="/api/oauth/github" class="adm-btn adm-btn--github" style="text-decoration:none;">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18.92-.26 1.91-.38 2.89-.39.98.01 1.97.13 2.89.39 2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14 0 1.54-.01 2.79-.01 3.17 0 .3.21.66.79.55C20.21 21.39 23.5 17.08 23.5 12 23.5 5.65 18.35.5 12 .5Z"/>
                  </svg>
                  使用 GitHub 账号登录
                </a>`
              : `<button type="button" class="adm-btn" disabled title="需配置 GITHUB_OAUTH_CLIENT_ID 与 SECRET">
                  GitHub 账号登录（未配置 OAuth）
                </button>`
          }
        </div>
      </div>
    `;
  }

  function renderUploadTab(): string {
    const readyCount = state.items.filter(
      (i) => !i.processing && i.processed && !i.processError,
    ).length;
    const selectedCount = state.items.filter((i) => i.selected).length;

    return `
      ${
        state.publishResult
          ? `<div class="adm-alert adm-alert--success" style="margin-bottom:1.25rem;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.75rem;">
              <div>
                <strong>发布成功！</strong> 已将 ${state.publishResult.filesChanged} 项文件变更合并为 1 次提交推送至 <code>main</code>（Netlify 将在 1–2 分钟内自动构建上线）。
              </div>
              <a href="${esc(state.publishResult.commitUrl)}" target="_blank" rel="noopener noreferrer" class="adm-btn adm-btn--sm">
                查看 GitHub 提交 (${esc(state.publishResult.commitSha.slice(0, 7))}) ↗
              </a>
            </div>`
          : ''
      }
      ${
        state.publishError
          ? `<div class="adm-alert adm-alert--error" style="margin-bottom:1.25rem;">${esc(state.publishError)}</div>`
          : ''
      }

      <div class="adm-dropzone" id="adm-dropzone" tabindex="0" role="button" aria-label="点击或拖拽上传摄影作品">
        <input id="adm-file-input" type="file" accept="image/*" multiple hidden />
        <p class="adm-dropzone-title">拖拽照片到这里，点击多选，或直接 Ctrl+V 粘贴</p>
        <p class="adm-dropzone-sub">
          自动读取 EXIF 拍摄时间/相机/镜头/曝光参数，浏览器端默认压缩至长边 2400px 并自动清除 GPS 位置隐私
        </p>
      </div>

      <div class="adm-toolbar">
        <div class="adm-toolbar-group">
          <span style="font-size:0.8rem;font-weight:700;color:var(--color-muted);">发布模式：</span>
          <div class="adm-tabs">
            <button type="button" class="adm-tab ${state.uploadMode === 'single' ? 'is-active' : ''}" data-action="set-upload-mode" data-mode="single">
              单张独立发布
            </button>
            <button type="button" class="adm-tab ${state.uploadMode === 'series' ? 'is-active' : ''}" data-action="set-upload-mode" data-mode="series">
              合并为一组作品
            </button>
          </div>
        </div>
        <div class="adm-toolbar-group">
          <label for="adm-preset" style="font-size:0.8rem;font-weight:700;color:var(--color-muted);">画质压缩：</label>
          <select id="adm-preset" class="adm-select" style="width:auto;" data-action="change-preset">
            <option value="2400" ${state.preset === '2400' ? 'selected' : ''}>高清压缩 2400px（默认 · 去 GPS）</option>
            <option value="3200" ${state.preset === '3200' ? 'selected' : ''}>超清压缩 3200px（去 GPS）</option>
            <option value="original" ${state.preset === 'original' ? 'selected' : ''}>保留原图（<= 4.5 MB）</option>
          </select>
          ${
            state.items.length
              ? `<button type="button" class="adm-btn adm-btn--sm adm-btn--danger" data-action="clear-queue">清空队列</button>`
              : ''
          }
        </div>
      </div>

      ${
        state.items.length === 0
          ? ''
          : state.uploadMode === 'single'
            ? renderSingleUploadMode(selectedCount)
            : renderSeriesUploadMode()
      }

      ${
        state.items.length > 0
          ? `
        <div class="adm-publish-bar">
          <div style="flex:1;min-width:240px;">
            <input
              type="text"
              class="adm-input"
              placeholder="提交说明（可选，留空自动生成，如：发布海口晚霞组图）"
              value="${esc(state.commitMessage)}"
              data-bind="commit-message"
            />
          </div>
          <div style="display:flex;align-items:center;gap:0.85rem;flex-wrap:wrap;">
            ${
              state.publishStatus
                ? `<span style="font-size:0.82rem;color:var(--color-muted);font-family:var(--font-mono);">${esc(state.publishStatus)}</span>`
                : ''
            }
            <button type="button" class="adm-btn adm-btn--primary" data-action="publish-upload" ${state.publishing || readyCount === 0 ? 'disabled' : ''}>
              ${
                state.publishing
                  ? '正在发布...'
                  : state.uploadMode === 'series'
                    ? `一键发布组图（1 篇 · ${readyCount} 张图）`
                    : `一键发布（${readyCount} 篇 · 单次 Commit）`
              }
            </button>
          </div>
        </div>
      `
          : ''
      }
    `;
  }

  function renderSingleUploadMode(selectedCount: number): string {
    return `
      <div class="adm-toolbar" style="margin-top:0.85rem;">
        <div class="adm-toolbar-group">
          <button type="button" class="adm-btn adm-btn--sm" data-action="select-all">
            ${selectedCount === state.items.length ? '取消全选' : '全选'} (${selectedCount}/${state.items.length})
          </button>
          <span style="font-size:0.78rem;color:var(--color-muted);">点击胶囊批量为已选照片添加标签：</span>
          <div class="adm-chips">
            ${PRESET_TAGS.map(
              (tag) =>
                `<button type="button" class="adm-chip" data-action="batch-add-tag" data-tag="${esc(tag)}">+ ${esc(tag)}</button>`,
            ).join('')}
          </div>
        </div>
        <div class="adm-toolbar-group">
          <input id="adm-batch-location" type="text" class="adm-input" style="width:160px;" placeholder="批量设置地点..." />
          <button type="button" class="adm-btn adm-btn--sm" data-action="batch-set-location">应用地点</button>
        </div>
      </div>

      <div class="adm-grid">
        ${state.items
          .map((item) => {
            const p = item.processed;
            const statusText = item.processing
              ? '压缩处理中...'
              : item.processError
                ? item.processError
                : item.uploadStatus === 'uploading'
                  ? '上传中...'
                  : item.uploadStatus === 'done'
                    ? '已上传 Blob'
                    : item.uploadStatus === 'error'
                      ? item.uploadError || '上传失败'
                      : p
                        ? `${formatBytes(p.originalBytes)} → ${formatBytes(p.processedBytes)} · ${p.width}×${p.height}`
                        : '';
            const statusClass =
              item.uploadStatus === 'done'
                ? 'adm-pill--ok'
                : item.processError || item.uploadStatus === 'error'
                  ? 'adm-pill--err'
                  : '';

            return `
              <article class="adm-card ${item.selected ? 'is-selected' : ''}" data-card-id="${esc(item.id)}">
                <div class="adm-card-media">
                  ${p ? `<img src="${esc(p.previewUrl)}" alt="${esc(item.title || item.originalName)}" />` : ''}
                  <div class="adm-card-top">
                    <label style="display:inline-flex;align-items:center;gap:0.35rem;background:rgba(20,15,10,0.72);color:#fff;padding:0.2rem 0.5rem;border-radius:9999px;font-size:0.72rem;cursor:pointer;">
                      <input type="checkbox" ${item.selected ? 'checked' : ''} data-action="toggle-select" data-id="${esc(item.id)}" />
                      选中
                    </label>
                    <div style="display:flex;align-items:center;gap:0.4rem;">
                      <span class="adm-pill ${statusClass}">${esc(statusText)}</span>
                      <button type="button" class="adm-btn adm-btn--sm" style="min-height:1.5rem;padding:0 0.45rem;" data-action="remove-item" data-id="${esc(item.id)}" aria-label="移除">×</button>
                    </div>
                  </div>
                </div>
                <div class="adm-card-body">
                  <div class="adm-field">
                    <label>作品标题 *</label>
                    <input type="text" class="adm-input" placeholder="例如：海口世纪大桥黄昏" value="${esc(item.title)}" data-item-field="title" data-id="${esc(item.id)}" />
                  </div>
                  <div class="adm-field">
                    <label>画面导语</label>
                    <input type="text" class="adm-input" placeholder="写一句属于这帧画面的注脚" value="${esc(item.description)}" data-item-field="description" data-id="${esc(item.id)}" />
                  </div>
                  <div class="adm-row-2">
                    <div class="adm-field">
                      <label>拍摄地点</label>
                      <input type="text" class="adm-input" placeholder="例如：海南 · 海口" value="${esc(item.location)}" data-item-field="location" data-id="${esc(item.id)}" />
                    </div>
                    <div class="adm-field">
                      <label>排序权重（数字越小越靠前）</label>
                      <input type="number" class="adm-input" placeholder="选填" value="${esc(item.order)}" data-item-field="order" data-id="${esc(item.id)}" />
                    </div>
                  </div>
                  <div class="adm-field">
                    <label>拍摄 / 发布日期</label>
                    <input type="datetime-local" class="adm-input" value="${esc(item.publishDate)}" data-item-field="publishDate" data-id="${esc(item.id)}" />
                  </div>
                  <div class="adm-field">
                    <label>标签（点击快捷切换或回车新增）</label>
                    <div class="adm-chips">
                      ${PRESET_TAGS.map((tag) => {
                        const active = item.tech.includes(tag);
                        return `<button type="button" class="adm-chip ${active ? 'is-active' : ''}" data-action="toggle-item-tag" data-id="${esc(item.id)}" data-tag="${esc(tag)}">${esc(tag)}</button>`;
                      }).join('')}
                      ${item.tech
                        .filter((t) => !PRESET_TAGS.includes(t))
                        .map(
                          (t) =>
                            `<button type="button" class="adm-chip is-active" data-action="toggle-item-tag" data-id="${esc(item.id)}" data-tag="${esc(t)}">${esc(t)} ×</button>`,
                        )
                        .join('')}
                    </div>
                    <input type="text" class="adm-input" style="margin-top:0.35rem;" placeholder="输入自定义标签后按 Enter" data-action="custom-item-tag" data-id="${esc(item.id)}" />
                  </div>

                  <details class="adm-details">
                    <summary>EXIF 参数与拍摄笔记</summary>
                    <div class="adm-details-body">
                      <div class="adm-row-2">
                        <div class="adm-field">
                          <label>机身</label>
                          <input type="text" class="adm-input" value="${esc(item.exif.camera || '')}" data-item-exif="camera" data-id="${esc(item.id)}" />
                        </div>
                        <div class="adm-field">
                          <label>镜头</label>
                          <input type="text" class="adm-input" value="${esc(item.exif.lens || '')}" data-item-exif="lens" data-id="${esc(item.id)}" />
                        </div>
                      </div>
                      <div class="adm-row-2">
                        <div class="adm-field">
                          <label>胶卷</label>
                          <input type="text" class="adm-input" placeholder="如 Kodak Gold 200" value="${esc(item.exif.filmStock || '')}" data-item-exif="filmStock" data-id="${esc(item.id)}" />
                        </div>
                        <div class="adm-field">
                          <label>画幅</label>
                          <input type="text" class="adm-input" placeholder="如 135 / 120" value="${esc(item.exif.format || '')}" data-item-exif="format" data-id="${esc(item.id)}" />
                        </div>
                      </div>
                      <div class="adm-row-3">
                        <div class="adm-field">
                          <label>焦段</label>
                          <input type="text" class="adm-input" value="${esc(item.exif.focalLength || '')}" data-item-exif="focalLength" data-id="${esc(item.id)}" />
                        </div>
                        <div class="adm-field">
                          <label>光圈</label>
                          <input type="text" class="adm-input" value="${esc(item.exif.aperture || '')}" data-item-exif="aperture" data-id="${esc(item.id)}" />
                        </div>
                        <div class="adm-field">
                          <label>快门 / ISO</label>
                          <div style="display:flex;gap:0.35rem;">
                            <input type="text" class="adm-input" placeholder="1/250s" value="${esc(item.exif.shutter || '')}" data-item-exif="shutter" data-id="${esc(item.id)}" />
                            <input type="text" class="adm-input" style="width:72px;" placeholder="ISO" value="${esc(item.exif.iso || '')}" data-item-exif="iso" data-id="${esc(item.id)}" />
                          </div>
                        </div>
                      </div>
                      <div class="adm-field">
                        <label>拍摄笔记（Markdown，可选）</label>
                        <textarea class="adm-textarea" placeholder="记录当时的光线、故事或器材感受..." data-item-field="body" data-id="${esc(item.id)}">${esc(item.body)}</textarea>
                      </div>
                    </div>
                  </details>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderSeriesUploadMode(): string {
    const s = state.seriesMeta;
    return `
      <div class="adm-series-layout">
        <div class="adm-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:1rem;">组图系列信息</strong>
            <button type="button" class="adm-btn adm-btn--sm" data-action="series-pull-cover-exif">从封面提取 EXIF</button>
          </div>
          <div class="adm-field">
            <label>组图标题 *</label>
            <input type="text" class="adm-input" placeholder="例如：海口夏夜漫步" value="${esc(s.title)}" data-series-field="title" />
          </div>
          <div class="adm-field">
            <label>画面导语</label>
            <input type="text" class="adm-input" placeholder="写给这一组照片的总述" value="${esc(s.description)}" data-series-field="description" />
          </div>
          <div class="adm-row-2">
            <div class="adm-field">
              <label>拍摄地点</label>
              <input type="text" class="adm-input" placeholder="海南 · 海口" value="${esc(s.location)}" data-series-field="location" />
            </div>
            <div class="adm-field">
              <label>排序权重</label>
              <input type="number" class="adm-input" placeholder="选填" value="${esc(s.order)}" data-series-field="order" />
            </div>
          </div>
          <div class="adm-field">
            <label>拍摄 / 发布日期</label>
            <input type="datetime-local" class="adm-input" value="${esc(s.publishDate)}" data-series-field="publishDate" />
          </div>
          <div class="adm-field">
            <label>标签</label>
            <div class="adm-chips">
              ${PRESET_TAGS.map((tag) => {
                const active = s.tech.includes(tag);
                return `<button type="button" class="adm-chip ${active ? 'is-active' : ''}" data-action="toggle-series-tag" data-tag="${esc(tag)}">${esc(tag)}</button>`;
              }).join('')}
              ${s.tech
                .filter((t) => !PRESET_TAGS.includes(t))
                .map(
                  (t) =>
                    `<button type="button" class="adm-chip is-active" data-action="toggle-series-tag" data-tag="${esc(t)}">${esc(t)} ×</button>`,
                )
                .join('')}
            </div>
            <input type="text" class="adm-input" style="margin-top:0.35rem;" placeholder="输入自定义标签后按 Enter" data-action="custom-series-tag" />
          </div>
          <details class="adm-details" open>
            <summary>封面 EXIF 与拍摄笔记</summary>
            <div class="adm-details-body">
              <div class="adm-row-2">
                <div class="adm-field">
                  <label>机身</label>
                  <input type="text" class="adm-input" value="${esc(s.exif.camera || '')}" data-series-exif="camera" />
                </div>
                <div class="adm-field">
                  <label>镜头</label>
                  <input type="text" class="adm-input" value="${esc(s.exif.lens || '')}" data-series-exif="lens" />
                </div>
              </div>
              <div class="adm-row-2">
                <div class="adm-field">
                  <label>胶卷</label>
                  <input type="text" class="adm-input" placeholder="如 Kodak Gold 200" value="${esc(s.exif.filmStock || '')}" data-series-exif="filmStock" />
                </div>
                <div class="adm-field">
                  <label>画幅</label>
                  <input type="text" class="adm-input" placeholder="如 135 / 120" value="${esc(s.exif.format || '')}" data-series-exif="format" />
                </div>
              </div>
              <div class="adm-row-3">
                <div class="adm-field">
                  <label>焦段</label>
                  <input type="text" class="adm-input" value="${esc(s.exif.focalLength || '')}" data-series-exif="focalLength" />
                </div>
                <div class="adm-field">
                  <label>光圈</label>
                  <input type="text" class="adm-input" value="${esc(s.exif.aperture || '')}" data-series-exif="aperture" />
                </div>
                <div class="adm-field">
                  <label>快门 / ISO</label>
                  <div style="display:flex;gap:0.35rem;">
                    <input type="text" class="adm-input" placeholder="1/250s" value="${esc(s.exif.shutter || '')}" data-series-exif="shutter" />
                    <input type="text" class="adm-input" style="width:72px;" placeholder="ISO" value="${esc(s.exif.iso || '')}" data-series-exif="iso" />
                  </div>
                </div>
              </div>
              <div class="adm-field">
                <label>拍摄笔记（Markdown，可选）</label>
                <textarea class="adm-textarea" placeholder="写下这组照片的故事..." data-series-field="body">${esc(s.body)}</textarea>
              </div>
            </div>
          </details>
        </div>

        <div class="adm-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>组图顺序（共 ${state.items.length} 张 · 第 1 张为封面）</strong>
          </div>
          <div class="adm-series-photos">
            ${state.items
              .map((item, idx) => {
                const isCover = idx === 0;
                const p = item.processed;
                return `
                  <div class="adm-series-item ${isCover ? 'is-cover' : ''}">
                    <div style="position:relative;">
                      ${p ? `<img src="${esc(p.previewUrl)}" alt="" />` : ''}
                      <span class="adm-pill" style="position:absolute;top:0.4rem;left:0.4rem;">
                        ${isCover ? '封面' : `#${idx + 1}`}
                      </span>
                    </div>
                      <div class="adm-series-actions">
                        <div style="display:flex;gap:0.25rem;">
                          <button type="button" class="adm-btn adm-btn--sm" data-action="series-move" data-id="${esc(item.id)}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="前移">←</button>
                          <button type="button" class="adm-btn adm-btn--sm" data-action="series-move" data-id="${esc(item.id)}" data-dir="1" ${idx === state.items.length - 1 ? 'disabled' : ''} title="后移">→</button>
                        </div>
                        <div style="display:flex;gap:0.25rem;">
                          ${
                            !isCover
                              ? `<button type="button" class="adm-btn adm-btn--sm" data-action="series-set-cover" data-id="${esc(item.id)}">设为封面</button>`
                              : ''
                          }
                          <button type="button" class="adm-btn adm-btn--sm adm-btn--danger" data-action="remove-item" data-id="${esc(item.id)}">×</button>
                        </div>
                      </div>
                      <details class="adm-details adm-photo-meta-details">
                        <summary>${esc([item.roll || item.exif.filmStock, item.exif.camera].filter(Boolean).join(' · ') || '单张参数 / 来源底片')}</summary>
                        <div class="adm-details-body">
                          <div class="adm-field">
                            <label>单张注脚</label>
                            <input type="text" class="adm-input" placeholder="例如：海口黄昏 01" value="${esc(item.description)}" data-item-field="description" data-id="${esc(item.id)}" />
                          </div>
                          <div class="adm-field">
                            <label>来源底片 / 卷名</label>
                            <input type="text" class="adm-input" placeholder="例如：#038 Lucky SHD 400" value="${esc(item.roll)}" data-item-field="roll" data-id="${esc(item.id)}" />
                          </div>
                          <div class="adm-row-2">
                            <div class="adm-field">
                              <label>机身</label>
                              <input type="text" class="adm-input" value="${esc(item.exif.camera || '')}" data-item-exif="camera" data-id="${esc(item.id)}" />
                            </div>
                            <div class="adm-field">
                              <label>胶卷</label>
                              <input type="text" class="adm-input" value="${esc(item.exif.filmStock || '')}" data-item-exif="filmStock" data-id="${esc(item.id)}" />
                            </div>
                          </div>
                          <div class="adm-row-2">
                            <div class="adm-field">
                              <label>镜头</label>
                              <input type="text" class="adm-input" value="${esc(item.exif.lens || '')}" data-item-exif="lens" data-id="${esc(item.id)}" />
                            </div>
                            <div class="adm-field">
                              <label>画幅</label>
                              <input type="text" class="adm-input" value="${esc(item.exif.format || '')}" data-item-exif="format" data-id="${esc(item.id)}" />
                            </div>
                          </div>
                          <div class="adm-row-2">
                            <div class="adm-field">
                              <label>光圈 / 快门</label>
                              <div style="display:flex;gap:0.25rem;">
                                <input type="text" class="adm-input" placeholder="f/2.8" value="${esc(item.exif.aperture || '')}" data-item-exif="aperture" data-id="${esc(item.id)}" />
                                <input type="text" class="adm-input" placeholder="1/250s" value="${esc(item.exif.shutter || '')}" data-item-exif="shutter" data-id="${esc(item.id)}" />
                              </div>
                            </div>
                            <div class="adm-field">
                              <label>地点</label>
                              <input type="text" class="adm-input" value="${esc(item.location)}" data-item-field="location" data-id="${esc(item.id)}" />
                            </div>
                          </div>
                        </div>
                      </details>
                    </div>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  function renderManageTab(): string {
    const hasChanges = state.dirtyPaths.size > 0 || state.deletedPaths.size > 0;
    const orphanCount = state.orphanImagesToDelete.size;

    return `
      <div class="adm-toolbar" style="margin-top:0;">
        <div class="adm-toolbar-group">
          <button type="button" class="adm-btn adm-btn--sm" data-action="refresh-works" ${state.manageLoading ? 'disabled' : ''}>
            ${state.manageLoading ? '读取中...' : '刷新作品列表'}
          </button>
          <span style="font-size:0.82rem;color:var(--color-muted);">共 ${state.works.length} 篇已发布作品</span>
        </div>
        ${
          hasChanges
            ? `
          <div class="adm-toolbar-group">
            <span style="font-size:0.8rem;color:var(--color-accent);font-weight:600;">
              待提交：改 ${state.dirtyPaths.size} 篇 / 删 ${state.deletedPaths.size} 篇${orphanCount > 0 ? ` / 清理 ${orphanCount} 张无用图` : ''}
            </span>
            <button type="button" class="adm-btn adm-btn--sm" data-action="discard-manage">放弃修改</button>
            <button type="button" class="adm-btn adm-btn--sm adm-btn--primary" data-action="save-manage" ${state.manageSaving ? 'disabled' : ''}>
              ${state.manageSaving ? '提交中...' : '保存全部更改（单次 Commit）'}
            </button>
          </div>
        `
            : ''
        }
      </div>

      ${
        state.manageResult
          ? `<div class="adm-alert adm-alert--success" style="margin-top:1rem;display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;">
              <span>已提交更改并推送至 GitHub <code>main</code>，Netlify 正在自动更新站点。</span>
              <a href="${esc(state.manageResult.commitUrl)}" target="_blank" rel="noopener noreferrer" class="adm-btn adm-btn--sm">查看提交 ↗</a>
            </div>`
          : ''
      }
      ${
        state.manageError
          ? `<div class="adm-alert adm-alert--error" style="margin-top:1rem;">${esc(state.manageError)}</div>`
          : ''
      }

      ${
        state.deletedPaths.size > 0 && state.orphanImagesToDelete.size > 0
          ? `<div class="adm-alert adm-alert--warn" style="margin-top:1rem;display:flex;justify-content:space-between;align-items:center;gap:0.75rem;flex-wrap:wrap;">
              <span>已自动检测到 ${state.orphanImagesToDelete.size} 张不再被任何作品引用的原图，本次提交将一并清理以节省仓库空间。</span>
              <button type="button" class="adm-btn adm-btn--sm" data-action="clear-orphan-deletes">保留原图文件</button>
            </div>`
          : ''
      }

      ${
        state.manageLoading && !state.manageLoaded
          ? `<p style="margin-top:2rem;color:var(--color-muted);">正在从 GitHub 仓库读取作品清单...</p>`
          : `
        <div class="adm-grid">
          ${state.works
            .map((w, idx) => {
              const isDeleted = state.deletedPaths.has(w.path);
              const isDirty = state.dirtyPaths.has(w.path) && !isDeleted;
              const thumbRepo = w.data.thumbnail ? relativeToRepoPath(w.data.thumbnail) : null;
              const pendingThumb = w.data.thumbnail
                ? state.pendingEditUploads.get(w.data.thumbnail)
                : undefined;
              const previewSrc = pendingThumb
                ? pendingThumb.previewUrl
                : thumbRepo
                  ? `/api/media?path=${encodeURIComponent(thumbRepo)}`
                  : '';
              const photoCount = (w.data.thumbnail ? 1 : 0) + (w.data.gallery?.length ?? 0);

              return `
                <article class="adm-card ${isDeleted ? 'is-deleted' : ''} ${isDirty ? 'is-selected' : ''}">
                  <div class="adm-card-media">
                    ${previewSrc ? `<img src="${esc(previewSrc)}" alt="${esc(w.data.title)}" loading="lazy" />` : ''}
                    <div class="adm-card-top">
                      <span class="adm-pill">
                        ${w.data.order !== undefined ? `#${w.data.order}` : '未设排序'}${photoCount > 1 ? ` · ${photoCount} 张` : ''}
                      </span>
                      ${
                        isDeleted
                          ? '<span class="adm-pill adm-pill--err">待删除</span>'
                          : isDirty
                            ? '<span class="adm-pill adm-pill--ok">已编辑</span>'
                            : ''
                      }
                    </div>
                  </div>
                  <div class="adm-card-body">
                    <div>
                      <strong style="font-size:1.05rem;font-family:var(--font-display);">${esc(w.data.title)}</strong>
                      <p style="margin:0.35rem 0 0;font-size:0.82rem;color:var(--color-muted);">${esc(w.data.description || '（无导语）')}</p>
                    </div>
                    <div class="adm-chips">
                      ${w.data.tech.map((t) => `<span class="adm-chip">${esc(t)}</span>`).join('')}
                    </div>
                    <div style="font-size:0.74rem;font-family:var(--font-mono);color:var(--color-muted);">
                      ${esc(w.data.publishDate.slice(0, 10))}${w.data.location ? ` · ${esc(w.data.location)}` : ''}${w.data.exif?.camera ? ` · ${esc(w.data.exif.camera)}` : ''}
                    </div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-top:auto;padding-top:0.5rem;border-top:var(--hairline);">
                      <div style="display:flex;gap:0.3rem;">
                        <button type="button" class="adm-btn adm-btn--sm" data-action="move-work" data-path="${esc(w.path)}" data-dir="-1" ${idx === 0 || isDeleted ? 'disabled' : ''}>↑</button>
                        <button type="button" class="adm-btn adm-btn--sm" data-action="move-work" data-path="${esc(w.path)}" data-dir="1" ${idx === state.works.length - 1 || isDeleted ? 'disabled' : ''}>↓</button>
                      </div>
                      <div style="display:flex;gap:0.4rem;">
                        <button type="button" class="adm-btn adm-btn--sm" data-action="open-edit" data-path="${esc(w.path)}" ${isDeleted ? 'disabled' : ''}>编辑</button>
                        <button type="button" class="adm-btn adm-btn--sm ${isDeleted ? '' : 'adm-btn--danger'}" data-action="toggle-delete-work" data-path="${esc(w.path)}">
                          ${isDeleted ? '撤销删除' : '删除'}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `
      }
      ${state.editModal ? renderEditModal(state.editModal) : ''}
    `;
  }

  function renderEditModal(modal: EditModalState): string {
    return `
      <div class="adm-modal-backdrop" id="adm-edit-backdrop">
        <div class="adm-modal" role="dialog" aria-modal="true" aria-label="编辑作品">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:1.15rem;font-family:var(--font-display);">编辑作品信息</strong>
            <button type="button" class="adm-btn adm-btn--sm" data-action="close-edit">关闭</button>
          </div>

          <div class="adm-row-2">
            <div class="adm-field">
              <label>作品标题 *</label>
              <input type="text" class="adm-input" value="${esc(modal.title)}" data-modal-field="title" />
            </div>
            <div class="adm-field">
              <label>拍摄地点</label>
              <input type="text" class="adm-input" value="${esc(modal.location)}" data-modal-field="location" />
            </div>
          </div>

          <div class="adm-field">
            <label>画面导语</label>
            <input type="text" class="adm-input" value="${esc(modal.description)}" data-modal-field="description" />
          </div>

          <div class="adm-row-2">
            <div class="adm-field">
              <label>拍摄 / 发布日期</label>
              <input type="datetime-local" class="adm-input" value="${esc(modal.publishDate)}" data-modal-field="publishDate" />
            </div>
            <div class="adm-field">
              <label>排序权重</label>
              <input type="number" class="adm-input" value="${esc(modal.order)}" data-modal-field="order" />
            </div>
          </div>

          <div class="adm-field">
            <label>标签</label>
            <div class="adm-chips">
              ${PRESET_TAGS.map((tag) => {
                const active = modal.tech.includes(tag);
                return `<button type="button" class="adm-chip ${active ? 'is-active' : ''}" data-action="toggle-modal-tag" data-tag="${esc(tag)}">${esc(tag)}</button>`;
              }).join('')}
              ${modal.tech
                .filter((t) => !PRESET_TAGS.includes(t))
                .map(
                  (t) =>
                    `<button type="button" class="adm-chip is-active" data-action="toggle-modal-tag" data-tag="${esc(t)}">${esc(t)} ×</button>`,
                )
                .join('')}
            </div>
            <input type="text" class="adm-input" style="margin-top:0.35rem;" placeholder="输入自定义标签后按 Enter" data-action="custom-modal-tag" />
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;">
              <label style="font-size:0.74rem;font-weight:600;color:var(--color-muted);">封面与组图（第 1 张为封面，可调整顺序或追加）</label>
              <label class="adm-btn adm-btn--sm" style="cursor:pointer;">
                + 追加照片到组图
                <input type="file" accept="image/*" multiple hidden data-action="modal-add-photos" />
              </label>
            </div>
            <div class="adm-series-photos">
              ${modal.images
                .map((rel, idx) => {
                  const pending =
                    modal.newUploads.find((u) => u.relativePath === rel) ||
                    state.pendingEditUploads.get(rel);
                  const repoPath = relativeToRepoPath(rel);
                  const src = pending
                    ? pending.previewUrl
                    : repoPath
                      ? `/api/media?path=${encodeURIComponent(repoPath)}`
                      : '';
                  return `
                    <div class="adm-series-item ${idx === 0 ? 'is-cover' : ''}">
                      <div style="position:relative;">
                        ${src ? `<img src="${esc(src)}" alt="" />` : ''}
                        <span class="adm-pill" style="position:absolute;top:0.35rem;left:0.35rem;">${idx === 0 ? '封面' : `#${idx + 1}`}</span>
                      </div>
                      <div class="adm-series-actions">
                        <div style="display:flex;gap:0.25rem;">
                          <button type="button" class="adm-btn adm-btn--sm" data-action="modal-img-move" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>←</button>
                          <button type="button" class="adm-btn adm-btn--sm" data-action="modal-img-move" data-idx="${idx}" data-dir="1" ${idx === modal.images.length - 1 ? 'disabled' : ''}>→</button>
                        </div>
                        <button type="button" class="adm-btn adm-btn--sm adm-btn--danger" data-action="modal-img-remove" data-idx="${idx}">×</button>
                      </div>
                      ${(() => {
                        const pm = modal.photoMeta[idx] || {};
                        const mex = pm.exif || {};
                        const badgeText =
                          [pm.roll || mex.filmStock, mex.camera].filter(Boolean).join(' · ') ||
                          '单张参数';
                        return `
                          <details class="adm-details adm-photo-meta-details">
                            <summary>${esc(badgeText)}</summary>
                            <div class="adm-details-body">
                              <div class="adm-field">
                                <label>单张注脚</label>
                                <input type="text" class="adm-input" value="${esc(pm.caption || '')}" data-modal-meta-field="caption" data-idx="${idx}" />
                              </div>
                              <div class="adm-field">
                                <label>来源底片</label>
                                <input type="text" class="adm-input" value="${esc(pm.roll || '')}" data-modal-meta-field="roll" data-idx="${idx}" />
                              </div>
                              <div class="adm-row-2">
                                <div class="adm-field">
                                  <label>机身</label>
                                  <input type="text" class="adm-input" value="${esc(mex.camera || '')}" data-modal-meta-exif="camera" data-idx="${idx}" />
                                </div>
                                <div class="adm-field">
                                  <label>胶卷</label>
                                  <input type="text" class="adm-input" value="${esc(mex.filmStock || '')}" data-modal-meta-exif="filmStock" data-idx="${idx}" />
                                </div>
                              </div>
                              <div class="adm-row-2">
                                <div class="adm-field">
                                  <label>镜头</label>
                                  <input type="text" class="adm-input" value="${esc(mex.lens || '')}" data-modal-meta-exif="lens" data-idx="${idx}" />
                                </div>
                                <div class="adm-field">
                                  <label>画幅</label>
                                  <input type="text" class="adm-input" value="${esc(mex.format || '')}" data-modal-meta-exif="format" data-idx="${idx}" />
                                </div>
                              </div>
                              <div class="adm-row-2">
                                <div class="adm-field">
                                  <label>地点</label>
                                  <input type="text" class="adm-input" value="${esc(pm.location || '')}" data-modal-meta-field="location" data-idx="${idx}" />
                                </div>
                                <div class="adm-field">
                                  <label>拍摄日期</label>
                                  <input type="text" class="adm-input" placeholder="YYYY-MM-DD" value="${esc(pm.date || '')}" data-modal-meta-field="date" data-idx="${idx}" />
                                </div>
                              </div>
                            </div>
                          </details>
                        `;
                      })()}
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>

          <details class="adm-details">
            <summary>EXIF 参数与拍摄笔记</summary>
            <div class="adm-details-body">
              <div class="adm-row-2">
                <div class="adm-field">
                  <label>机身</label>
                  <input type="text" class="adm-input" value="${esc(modal.exif.camera || '')}" data-modal-exif="camera" />
                </div>
                <div class="adm-field">
                  <label>镜头</label>
                  <input type="text" class="adm-input" value="${esc(modal.exif.lens || '')}" data-modal-exif="lens" />
                </div>
              </div>
              <div class="adm-row-2">
                <div class="adm-field">
                  <label>胶卷</label>
                  <input type="text" class="adm-input" placeholder="如 Kodak Gold 200" value="${esc(modal.exif.filmStock || '')}" data-modal-exif="filmStock" />
                </div>
                <div class="adm-field">
                  <label>画幅</label>
                  <input type="text" class="adm-input" placeholder="如 135 / 120" value="${esc(modal.exif.format || '')}" data-modal-exif="format" />
                </div>
              </div>
              <div class="adm-row-3">
                <div class="adm-field">
                  <label>焦段</label>
                  <input type="text" class="adm-input" value="${esc(modal.exif.focalLength || '')}" data-modal-exif="focalLength" />
                </div>
                <div class="adm-field">
                  <label>光圈</label>
                  <input type="text" class="adm-input" value="${esc(modal.exif.aperture || '')}" data-modal-exif="aperture" />
                </div>
                <div class="adm-field">
                  <label>快门 / ISO</label>
                  <div style="display:flex;gap:0.35rem;">
                    <input type="text" class="adm-input" value="${esc(modal.exif.shutter || '')}" data-modal-exif="shutter" />
                    <input type="text" class="adm-input" style="width:72px;" value="${esc(modal.exif.iso ?? '')}" data-modal-exif="iso" />
                  </div>
                </div>
              </div>
              <div class="adm-field">
                <label>拍摄笔记（Markdown）</label>
                <textarea class="adm-textarea" data-modal-field="body">${esc(modal.body)}</textarea>
              </div>
            </div>
          </details>

          <div style="display:flex;justify-content:flex-end;gap:0.65rem;padding-top:0.5rem;border-top:var(--hairline);">
            <button type="button" class="adm-btn" data-action="close-edit">取消</button>
            <button type="button" class="adm-btn adm-btn--primary" data-action="apply-edit">确认修改（加入待提交队列）</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderAppearanceTab(): string {
    const dirty = isAppearanceDirty();
    const templates = state.appearanceTemplates;

    return `
      <section class="adm-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;">
          <div>
            <h2 style="margin:0;font-size:1.3rem;">全站前端风格模板</h2>
            <p style="margin:0.35rem 0 0;font-size:0.84rem;color:var(--color-muted);">
              设置所有新访客默认看到的前端模板；访客端可 0ms 即时热切换体验，修改全站默认后将通过 GitHub 自动部署（约 1 分钟全网生效）。
            </p>
          </div>
          <button type="button" class="adm-btn adm-btn--sm" data-action="reload-appearance" ${state.appearanceLoading ? 'disabled' : ''}>
            ${state.appearanceLoading ? '同步中...' : '刷新远端配置'}
          </button>
        </div>

        ${state.appearanceError ? `<div class="adm-alert adm-alert--error">${esc(state.appearanceError)}</div>` : ''}
        ${
          state.appearanceResult
            ? `
          <div class="adm-alert adm-alert--success">
            全站默认模板配置已提交至 GitHub（<a href="${esc(state.appearanceResult.commitUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;">Commit ${esc(state.appearanceResult.commitSha.slice(0, 7))}</a>），Netlify 将在约 1 分钟内自动完成构建部署。
          </div>
        `
            : ''
        }

        <div class="adm-tpl-grid">
          ${templates
            .map((tpl) => {
              const isSelected = state.appearanceDraft.defaultTemplate === tpl.id;
              const isLiveDefault = state.appearanceConfig.defaultTemplate === tpl.id;
              return `
                <article class="adm-tpl-card ${isSelected ? 'is-selected' : ''}">
                  <div class="adm-tpl-swatches" aria-hidden="true">
                    ${tpl.swatches.map((c) => `<span class="adm-tpl-swatch" style="background:${esc(c)}"></span>`).join('')}
                  </div>
                  <div class="adm-tpl-head">
                    <div>
                      <strong>${esc(tpl.name)}</strong>
                      <span class="adm-tpl-en">${esc(tpl.englishName)}</span>
                    </div>
                    ${
                      isLiveDefault
                        ? '<span class="adm-tpl-badge is-live">当前全站默认</span>'
                        : isSelected
                          ? '<span class="adm-tpl-badge">待保存</span>'
                          : ''
                    }
                  </div>
                  <p class="adm-tpl-desc">${esc(tpl.description)}</p>
                  <div class="adm-tpl-meta">${esc(tpl.layoutBadge)} · v${esc(tpl.version)}</div>
                  <div class="adm-tpl-actions">
                    <button
                      type="button"
                      class="adm-btn adm-btn--sm ${isSelected ? 'adm-btn--primary' : ''}"
                      data-action="select-template"
                      data-template-id="${esc(tpl.id)}"
                    >
                      ${isSelected ? '已选为默认' : '设为全站默认'}
                    </button>
                    <a
                      href="/?style=${encodeURIComponent(tpl.id)}"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="adm-btn adm-btn--sm"
                    >
                      热预览 ↗
                    </a>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>

        <label class="adm-switch-row">
          <input
            type="checkbox"
            data-action="toggle-visitor-switch"
            ${state.appearanceDraft.allowVisitorSwitch ? 'checked' : ''}
          />
          <span>
            <strong>允许访客在站点顶栏热切换前端风格</strong>
            <small>开启后顶栏会显示风格切换器，访客可 0ms 切换不同模板并记住于浏览器本地；关闭后将隐藏顶栏入口，统一按全站默认展示。</small>
          </span>
        </label>

        <div class="adm-publish-bar" style="margin-top:0.25rem;">
          <span style="font-size:0.82rem;color:var(--color-muted);">
            已注册 ${templates.length} 套模板 · 后续在 <code>src/config/templates.ts</code> 注册新模板后会自动出现在此处与站点顶栏。
          </span>
          <button
            type="button"
            class="adm-btn adm-btn--primary"
            data-action="save-appearance"
            ${!dirty || state.appearanceSaving ? 'disabled' : ''}
          >
            ${state.appearanceSaving ? '提交保存中...' : '保存并部署全站默认模板'}
          </button>
        </div>
      </section>
    `;
  }

  function render(): void {
    const content = state.loadingAuth
      ? '<p style="padding:3rem 0;text-align:center;color:var(--color-muted);">正在验证管理员会话...</p>'
      : !state.auth?.authenticated
        ? renderLogin()
        : state.activeTab === 'upload'
          ? renderUploadTab()
          : state.activeTab === 'manage'
            ? renderManageTab()
            : renderAppearanceTab();

    root!.innerHTML = `
      ${renderHeader()}
      <main class="adm-main">
        ${content}
      </main>
    `;
    bindDynamicDropzone();
  }

  function bindDynamicDropzone(): void {
    const dz = document.getElementById('adm-dropzone');
    const fileInput = document.getElementById('adm-file-input') as HTMLInputElement | null;
    if (!dz || !fileInput) return;

    dz.addEventListener('click', () => fileInput.click());
    dz.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('is-dragover');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('is-dragover');
      if (e.dataTransfer?.files?.length) {
        void addFilesToQueue(e.dataTransfer.files);
      }
    });
    fileInput.addEventListener('change', () => {
      if (fileInput.files?.length) {
        void addFilesToQueue(fileInput.files);
        fileInput.value = '';
      }
    });
  }

  // ===== 全局事件代理（防止输入丢焦） =====
  root.addEventListener('input', (e) => {
    const target = e.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;

    if (target.dataset.bind === 'commit-message') {
      state.commitMessage = target.value;
      return;
    }

    const itemId = target.dataset.id;
    if (itemId) {
      const item = state.items.find((i) => i.id === itemId);
      if (!item) return;
      const field = target.dataset.itemField as
        | 'title'
        | 'description'
        | 'roll'
        | 'location'
        | 'order'
        | 'publishDate'
        | 'body'
        | undefined;
      if (field) {
        item[field] = target.value;
        return;
      }
      const exifKey = target.dataset.itemExif as keyof ExtractedExif | undefined;
      if (exifKey) {
        item.exif[exifKey] = target.value;
        return;
      }
    }

    const sField = target.dataset.seriesField as
      'title' | 'description' | 'location' | 'order' | 'publishDate' | 'body' | undefined;
    if (sField) {
      state.seriesMeta[sField] = target.value;
      return;
    }
    const sExif = target.dataset.seriesExif as keyof ExtractedExif | undefined;
    if (sExif) {
      state.seriesMeta.exif[sExif] = target.value;
      return;
    }

    if (state.editModal) {
      const mField = target.dataset.modalField as
        'title' | 'description' | 'location' | 'order' | 'publishDate' | 'body' | undefined;
      if (mField) {
        state.editModal[mField] = target.value;
        return;
      }
      const mExif = target.dataset.modalExif as keyof WorkExif | undefined;
      if (mExif) {
        state.editModal.exif[mExif] = target.value;
        return;
      }
      const metaIdx = target.dataset.idx !== undefined ? Number(target.dataset.idx) : -1;
      if (metaIdx >= 0 && metaIdx < state.editModal.images.length) {
        const metaItem =
          state.editModal.photoMeta[metaIdx] ||
          (state.editModal.photoMeta[metaIdx] = { src: state.editModal.images[metaIdx] });
        const pmField = target.dataset.modalMetaField as
          | 'caption'
          | 'roll'
          | 'location'
          | 'date'
          | undefined;
        if (pmField) {
          metaItem[pmField] = target.value;
          return;
        }
        const pmExif = target.dataset.modalMetaExif as keyof WorkExif | undefined;
        if (pmExif) {
          metaItem.exif ??= {};
          metaItem.exif[pmExif] = target.value;
        }
      }
    }
  });

  root.addEventListener('change', (e) => {
    const target = e.target;
    if (target instanceof HTMLSelectElement && target.dataset.action === 'change-preset') {
      void reprocessQueueWithPreset(target.value as CompressionPreset);
      return;
    }
    if (target instanceof HTMLInputElement && target.dataset.action === 'toggle-select') {
      const item = state.items.find((i) => i.id === target.dataset.id);
      if (item) {
        item.selected = target.checked;
        render();
      }
      return;
    }
    if (target instanceof HTMLInputElement && target.dataset.action === 'toggle-visitor-switch') {
      state.appearanceDraft.allowVisitorSwitch = target.checked;
      state.appearanceResult = null;
      render();
      return;
    }
    if (target instanceof HTMLInputElement && target.dataset.action === 'modal-add-photos') {
      if (target.files?.length && state.editModal) {
        const files = Array.from(target.files).filter((f) => f.type.startsWith('image/'));
        void (async () => {
          for (const f of files) {
            const processed = await processPhotoFile(f, state.preset);
            const rel = `../../assets/uploads/${processed.filename}`;
            const repoPath = `src/assets/uploads/${processed.filename}`;
            const pending: PendingUploadForEdit = {
              id: uid(),
              relativePath: rel,
              repoPath,
              previewUrl: processed.previewUrl,
              processed,
            };
            state.editModal?.newUploads.push(pending);
            state.editModal?.images.push(rel);
            state.editModal?.photoMeta.push({
              src: rel,
              date: processed.exif.shootDate
                ? localDateTimeToIso(processed.exif.shootDate).slice(0, 10)
                : undefined,
              exif: buildExifForPublish(processed.exif),
            });
          }
          render();
        })();
      }
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const target = e.target;
    if (!(target instanceof HTMLInputElement)) return;

    if (target.dataset.action === 'custom-item-tag') {
      e.preventDefault();
      const val = target.value.trim();
      const item = state.items.find((i) => i.id === target.dataset.id);
      if (val && item && !item.tech.includes(val)) {
        item.tech.push(val);
        render();
      }
    } else if (target.dataset.action === 'custom-series-tag') {
      e.preventDefault();
      const val = target.value.trim();
      if (val && !state.seriesMeta.tech.includes(val)) {
        state.seriesMeta.tech.push(val);
        render();
      }
    } else if (target.dataset.action === 'custom-modal-tag' && state.editModal) {
      e.preventDefault();
      const val = target.value.trim();
      if (val && !state.editModal.tech.includes(val)) {
        state.editModal.tech.push(val);
        render();
      }
    }
  });

  root.addEventListener('submit', (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || form.id !== 'adm-login-form') return;
    e.preventDefault();
    if (state.loggingIn) return;

    const fd = new FormData(form);
    const username = String(fd.get('username') || '').trim();
    const password = String(fd.get('password') || '');
    state.loginUsername = username || 'MirrorsAriah';
    state.loggingIn = true;
    state.loginError = '';
    render();

    void (async () => {
      try {
        const res = await apiJson<{ authenticated: boolean; user: string; method: 'password' }>(
          '/api/auth',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
          },
        );
        if (state.auth) {
          state.auth.authenticated = res.authenticated;
          state.auth.user = res.user;
          state.auth.method = res.method;
        }
      } catch (err) {
        state.loginError = err instanceof Error ? err.message : '登录失败';
      } finally {
        state.loggingIn = false;
        render();
      }
    })();
  });

  root.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-action]') : null;
    if (!el) return;
    const action = el.dataset.action;

    switch (action) {
      case 'toggle-theme': {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        localStorage.setItem('theme', next);
        render();
        break;
      }
      case 'logout': {
        void apiJson('/api/auth', { method: 'DELETE' }).finally(() => {
          if (state.auth) {
            state.auth.authenticated = false;
            state.auth.user = null;
            state.auth.method = null;
          }
          render();
        });
        break;
      }
      case 'switch-tab': {
        const tab = el.dataset.tab as 'upload' | 'manage' | 'appearance';
        state.activeTab = tab;
        render();
        if (tab === 'manage' && !state.manageLoaded && !state.manageLoading) {
          void loadWorks();
        }
        if (tab === 'appearance' && !state.appearanceLoaded && !state.appearanceLoading) {
          void loadAppearance();
        }
        break;
      }
      case 'reload-appearance': {
        void loadAppearance();
        break;
      }
      case 'select-template': {
        const tplId = el.dataset.templateId as SiteTemplateId | undefined;
        if (tplId) {
          state.appearanceDraft.defaultTemplate = tplId;
          state.appearanceResult = null;
          render();
        }
        break;
      }
      case 'save-appearance': {
        void saveAppearance();
        break;
      }
      case 'set-upload-mode': {
        const mode = el.dataset.mode as 'single' | 'series';
        state.uploadMode = mode;
        if (mode === 'series') {
          syncSeriesFromCover(false);
        }
        render();
        break;
      }
      case 'clear-queue': {
        for (const item of state.items) revokeDraftPreview(item);
        state.items = [];
        render();
        break;
      }
      case 'remove-item': {
        const idx = state.items.findIndex((i) => i.id === el.dataset.id);
        if (idx >= 0) {
          revokeDraftPreview(state.items[idx]);
          state.items.splice(idx, 1);
          render();
        }
        break;
      }
      case 'select-all': {
        const allSelected = state.items.every((i) => i.selected);
        for (const i of state.items) i.selected = !allSelected;
        render();
        break;
      }
      case 'batch-add-tag': {
        const tag = el.dataset.tag || '';
        if (!tag) break;
        const targets = state.items.some((i) => i.selected)
          ? state.items.filter((i) => i.selected)
          : state.items;
        for (const item of targets) {
          if (!item.tech.includes(tag)) item.tech.push(tag);
        }
        render();
        break;
      }
      case 'batch-set-location': {
        const input = document.getElementById('adm-batch-location') as HTMLInputElement | null;
        const val = input?.value.trim() || '';
        if (!val) break;
        const targets = state.items.some((i) => i.selected)
          ? state.items.filter((i) => i.selected)
          : state.items;
        for (const item of targets) item.location = val;
        render();
        break;
      }
      case 'toggle-item-tag': {
        const item = state.items.find((i) => i.id === el.dataset.id);
        const tag = el.dataset.tag || '';
        if (!item || !tag) break;
        const idx = item.tech.indexOf(tag);
        if (idx >= 0) item.tech.splice(idx, 1);
        else item.tech.push(tag);
        render();
        break;
      }
      case 'toggle-series-tag': {
        const tag = el.dataset.tag || '';
        if (!tag) break;
        const idx = state.seriesMeta.tech.indexOf(tag);
        if (idx >= 0) state.seriesMeta.tech.splice(idx, 1);
        else state.seriesMeta.tech.push(tag);
        render();
        break;
      }
      case 'series-pull-cover-exif': {
        syncSeriesFromCover(true);
        render();
        break;
      }
      case 'series-move': {
        const idx = state.items.findIndex((i) => i.id === el.dataset.id);
        const dir = Number(el.dataset.dir || 0);
        const nextIdx = idx + dir;
        if (idx >= 0 && nextIdx >= 0 && nextIdx < state.items.length) {
          const [moved] = state.items.splice(idx, 1);
          state.items.splice(nextIdx, 0, moved);
          render();
        }
        break;
      }
      case 'series-set-cover': {
        const idx = state.items.findIndex((i) => i.id === el.dataset.id);
        if (idx > 0) {
          const [moved] = state.items.splice(idx, 1);
          state.items.unshift(moved);
          render();
        }
        break;
      }
      case 'publish-upload': {
        void handlePublishUploads();
        break;
      }
      case 'refresh-works': {
        void loadWorks();
        break;
      }
      case 'discard-manage': {
        void loadWorks();
        break;
      }
      case 'save-manage': {
        void handleSaveManageChanges();
        break;
      }
      case 'clear-orphan-deletes': {
        state.orphanImagesToDelete.clear();
        render();
        break;
      }
      case 'toggle-delete-work': {
        const path = el.dataset.path || '';
        if (!path) break;
        if (state.deletedPaths.has(path)) state.deletedPaths.delete(path);
        else state.deletedPaths.add(path);
        recomputeOrphanImages();
        render();
        break;
      }
      case 'move-work': {
        const path = el.dataset.path || '';
        const dir = Number(el.dataset.dir || 0);
        const idx = state.works.findIndex((w) => w.path === path);
        const nextIdx = idx + dir;
        if (idx < 0 || nextIdx < 0 || nextIdx >= state.works.length) break;
        const [moved] = state.works.splice(idx, 1);
        state.works.splice(nextIdx, 0, moved);
        // 重新分配顺序并标记有变更的项
        state.works.forEach((w, i) => {
          const newOrder = i + 1;
          if (w.data.order !== newOrder) {
            w.data.order = newOrder;
            state.dirtyPaths.add(w.path);
          }
        });
        render();
        break;
      }
      case 'open-edit': {
        const work = state.works.find((w) => w.path === el.dataset.path);
        if (!work) break;
        const imgs = [work.data.thumbnail, ...(work.data.gallery ?? [])].filter((v): v is string =>
          Boolean(v),
        );
        const existingMeta = Array.isArray(work.data.photoMeta) ? work.data.photoMeta : [];
        const alignedMeta: WorkPhotoMeta[] = imgs.map((rel, i) => {
          const found =
            existingMeta.find((m) => m.src && m.src.trim() === rel) ?? existingMeta[i] ?? undefined;
          return found
            ? {
                ...found,
                src: rel,
                exif: found.exif ? { ...found.exif } : undefined,
              }
            : { src: rel };
        });
        state.editModal = {
          workPath: work.path,
          title: work.data.title,
          description: work.data.description,
          location: work.data.location || '',
          publishDate: isoToLocalDateTimeInput(work.data.publishDate),
          order: work.data.order !== undefined ? String(work.data.order) : '',
          tech: [...work.data.tech],
          body: work.body,
          exif: { ...(work.data.exif ?? {}) },
          images: imgs,
          photoMeta: alignedMeta,
          newUploads: [],
          saving: false,
        };
        render();
        break;
      }
      case 'close-edit': {
        if (state.editModal) {
          for (const u of state.editModal.newUploads) {
            if (!state.pendingEditUploads.has(u.relativePath)) {
              URL.revokeObjectURL(u.previewUrl);
            }
          }
          state.editModal = null;
          render();
        }
        break;
      }
      case 'toggle-modal-tag': {
        if (!state.editModal) break;
        const tag = el.dataset.tag || '';
        if (!tag) break;
        const idx = state.editModal.tech.indexOf(tag);
        if (idx >= 0) state.editModal.tech.splice(idx, 1);
        else state.editModal.tech.push(tag);
        render();
        break;
      }
      case 'modal-img-move': {
        if (!state.editModal) break;
        const idx = Number(el.dataset.idx);
        const dir = Number(el.dataset.dir);
        const nextIdx = idx + dir;
        if (nextIdx >= 0 && nextIdx < state.editModal.images.length) {
          const [moved] = state.editModal.images.splice(idx, 1);
          state.editModal.images.splice(nextIdx, 0, moved);
          if (state.editModal.photoMeta.length > idx) {
            const [movedMeta] = state.editModal.photoMeta.splice(idx, 1);
            state.editModal.photoMeta.splice(nextIdx, 0, movedMeta);
          }
          render();
        }
        break;
      }
      case 'modal-img-remove': {
        if (!state.editModal) break;
        const idx = Number(el.dataset.idx);
        if (idx >= 0 && idx < state.editModal.images.length) {
          state.editModal.images.splice(idx, 1);
          state.editModal.photoMeta.splice(idx, 1);
          render();
        }
        break;
      }
      case 'apply-edit': {
        const modal = state.editModal;
        if (!modal) break;
        if (!modal.title.trim()) {
          window.alert('作品标题不能为空');
          break;
        }
        const work = state.works.find((w) => w.path === modal.workPath);
        if (!work) break;

        for (const u of modal.newUploads) {
          if (modal.images.includes(u.relativePath)) {
            state.pendingEditUploads.set(u.relativePath, u);
          } else {
            URL.revokeObjectURL(u.previewUrl);
          }
        }

        const [cover, ...rest] = modal.images;
        const orderNum = modal.order.trim() ? Number(modal.order.trim()) : undefined;
        const cleanedMeta: WorkPhotoMeta[] = modal.images.map((rel, idx) => {
          const raw = modal.photoMeta[idx] || {};
          const out: WorkPhotoMeta = { src: rel };
          if (raw.caption?.trim()) out.caption = raw.caption.trim();
          if (raw.roll?.trim()) out.roll = raw.roll.trim();
          if (raw.location?.trim()) out.location = raw.location.trim();
          if (raw.date?.trim()) out.date = raw.date.trim();
          const ex = buildExifForPublish(raw.exif);
          if (ex) out.exif = ex;
          return out;
        });
        const hasAnyMeta = cleanedMeta.some(
          (m) => Boolean(m.caption || m.roll || m.location || m.date || m.exif),
        );
        work.data = {
          ...work.data,
          title: modal.title.trim(),
          description: modal.description.trim(),
          location: modal.location.trim() || undefined,
          publishDate: localDateTimeToIso(modal.publishDate),
          order: orderNum !== undefined && Number.isFinite(orderNum) ? orderNum : undefined,
          tech: [...modal.tech],
          thumbnail: cover,
          gallery: rest,
          exif: buildExifForPublish(modal.exif),
          photoMeta: hasAnyMeta ? cleanedMeta : undefined,
        };
        work.body = modal.body.trim();

        state.dirtyPaths.add(work.path);
        recomputeOrphanImages();
        state.editModal = null;
        render();
        break;
      }
      default:
        break;
    }
  });

  // 支持 Ctrl+V 粘贴图片
  document.addEventListener('paste', (e) => {
    if (!state.auth?.authenticated || state.activeTab !== 'upload') return;
    const files = e.clipboardData?.files;
    if (files?.length) {
      void addFilesToQueue(files);
    }
  });

  void loadAuth();
}
