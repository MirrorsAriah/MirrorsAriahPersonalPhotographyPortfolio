import { parseWorkMarkdown, type WorkData } from './frontmatter';
import { fromRelativeAssetPath } from './validate';

interface RepoConfig {
  token: string;
  repo: string;
  branch: string;
}

export interface RepoWorkItem {
  path: string;
  filename: string;
  slug: string;
  data: WorkData;
  body: string;
  referencedImages: string[];
}

export interface AtomicCommitInput {
  message: string;
  blobs?: Array<{ path: string; sha: string }>;
  textFiles?: Array<{ path: string; content: string }>;
  deletePaths?: string[];
}

export interface AtomicCommitResult {
  commitSha: string;
  commitUrl: string;
  filesChanged: number;
}

function getRepoConfig(): RepoConfig {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    throw new Error('服务器未配置 GITHUB_TOKEN 环境变量');
  }
  const repo =
    process.env.GITHUB_REPO?.trim() || 'MirrorsAriah/MirrorsAriahPersonalPhotographyPortfolio';
  const branch = process.env.GITHUB_BRANCH?.trim() || 'main';
  return { token, repo, branch };
}

function encodeRepoPath(filePath: string): string {
  return filePath.split('/').map(encodeURIComponent).join('/');
}

async function githubRequest(
  path: string,
  init: RequestInit = {},
  accept = 'application/vnd.github+json',
): Promise<Response> {
  const { token } = getRepoConfig();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Accept', accept);
  headers.set('X-GitHub-Api-Version', '2022-11-28');
  headers.set('User-Agent', 'Dreamland-Photography-Admin');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`https://api.github.com${path}`, { ...init, headers });
}

async function githubJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await githubRequest(path, init);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub API 请求失败 (${res.status}): ${errText.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export async function createGitBlob(base64Content: string): Promise<string> {
  const { repo } = getRepoConfig();
  const data = await githubJson<{ sha: string }>(`/repos/${repo}/git/blobs`, {
    method: 'POST',
    body: JSON.stringify({
      content: base64Content,
      encoding: 'base64',
    }),
  });
  return data.sha;
}

export async function commitAtomicChanges(input: AtomicCommitInput): Promise<AtomicCommitResult> {
  const { repo, branch } = getRepoConfig();
  const encodedBranch = encodeURIComponent(branch);

  const ref = await githubJson<{ object: { sha: string } }>(
    `/repos/${repo}/git/ref/heads/${encodedBranch}`,
  );
  const headSha = ref.object.sha;

  const commit = await githubJson<{ tree: { sha: string } }>(
    `/repos/${repo}/git/commits/${headSha}`,
  );
  const baseTreeSha = commit.tree.sha;

  type TreeEntry = {
    path: string;
    mode: '100644';
    type: 'blob';
    sha?: string | null;
    content?: string;
  };

  const tree: TreeEntry[] = [];
  for (const blob of input.blobs ?? []) {
    tree.push({ path: blob.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (const file of input.textFiles ?? []) {
    tree.push({ path: file.path, mode: '100644', type: 'blob', content: file.content });
  }
  for (const del of input.deletePaths ?? []) {
    tree.push({ path: del, mode: '100644', type: 'blob', sha: null });
  }

  if (tree.length === 0) {
    throw new Error('没有需要提交的文件变更');
  }

  const newTree = await githubJson<{ sha: string }>(`/repos/${repo}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: baseTreeSha,
      tree,
    }),
  });

  const newCommit = await githubJson<{ sha: string; html_url: string }>(
    `/repos/${repo}/git/commits`,
    {
      method: 'POST',
      body: JSON.stringify({
        message: input.message,
        tree: newTree.sha,
        parents: [headSha],
      }),
    },
  );

  await githubJson(`/repos/${repo}/git/refs/heads/${encodedBranch}`, {
    method: 'PATCH',
    body: JSON.stringify({
      sha: newCommit.sha,
      force: false,
    }),
  });

  return {
    commitSha: newCommit.sha,
    commitUrl: newCommit.html_url,
    filesChanged: tree.length,
  };
}

export async function listWorksFromRepo(): Promise<RepoWorkItem[]> {
  const { repo, branch } = getRepoConfig();
  const res = await githubRequest(
    `/repos/${repo}/contents/src/content/works?ref=${encodeURIComponent(branch)}`,
  );
  if (res.status === 404) {
    return [];
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`读取作品目录失败 (${res.status}): ${errText.slice(0, 200)}`);
  }

  const entries = (await res.json()) as Array<{
    name: string;
    path: string;
    type: string;
  }>;

  const mdFiles = entries.filter(
    (item) => item.type === 'file' && /\.md$/i.test(item.name) && !item.name.startsWith('_'),
  );

  const items = await Promise.all(
    mdFiles.map(async (item): Promise<RepoWorkItem> => {
      const rawRes = await githubRequest(
        `/repos/${repo}/contents/${encodeRepoPath(item.path)}?ref=${encodeURIComponent(branch)}`,
        {},
        'application/vnd.github.raw+json',
      );
      if (!rawRes.ok) {
        throw new Error(`读取作品 ${item.name} 失败 (${rawRes.status})`);
      }
      const raw = await rawRes.text();
      const parsed = parseWorkMarkdown(raw);
      const refs = new Set<string>();
      if (parsed.data.thumbnail) {
        const repoPath = fromRelativeAssetPath(parsed.data.thumbnail);
        if (repoPath) refs.add(repoPath);
      }
      for (const g of parsed.data.gallery) {
        const repoPath = fromRelativeAssetPath(g);
        if (repoPath) refs.add(repoPath);
      }

      return {
        path: item.path,
        filename: item.name,
        slug: item.name.replace(/\.md$/i, ''),
        data: parsed.data,
        body: parsed.body,
        referencedImages: [...refs],
      };
    }),
  );

  return items.sort((a, b) => {
    const orderA = a.data.order ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.data.order ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    return new Date(b.data.publishDate).getTime() - new Date(a.data.publishDate).getTime();
  });
}

export async function fetchRepoFileBytes(filePath: string): Promise<{
  buffer: ArrayBuffer;
  contentType: string;
}> {
  const { repo, branch } = getRepoConfig();
  const res = await githubRequest(
    `/repos/${repo}/contents/${encodeRepoPath(filePath)}?ref=${encodeURIComponent(branch)}`,
    {},
    'application/vnd.github.raw+json',
  );
  if (!res.ok) {
    throw new Error(`读取图片失败 (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const ext = filePath.split('.').pop()?.toLowerCase();
  const contentTypeMap: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    avif: 'image/avif',
  };
  const contentType = (ext && contentTypeMap[ext]) || 'application/octet-stream';
  return { buffer, contentType };
}

export async function fetchRepoTextFile(filePath: string): Promise<string | null> {
  const { repo, branch } = getRepoConfig();
  const res = await githubRequest(
    `/repos/${repo}/contents/${encodeRepoPath(filePath)}?ref=${encodeURIComponent(branch)}`,
    {},
    'application/vnd.github.raw+json',
  );
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`读取仓库文件 ${filePath} 失败 (${res.status}): ${errText.slice(0, 200)}`);
  }
  return await res.text();
}
