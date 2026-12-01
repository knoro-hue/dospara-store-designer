// GitHub の非公開データ用リポジトリに物件・お手本を保存する（ブラウザから直接 GitHub API を呼ぶ）
const CFG_KEY = 'dospara-store-designer:github';
const API = 'https://api.github.com';

export function loadConfig() {
  try { return { branch: 'main', ...(JSON.parse(localStorage.getItem(CFG_KEY) || '{}')) }; } catch (e) { return { branch: 'main' }; }
}
export function saveConfig(cfg) {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) { /* 保存できない環境 */ }
}
export function clearConfig() {
  try { localStorage.removeItem(CFG_KEY); } catch (e) { /* 無視 */ }
}
export const isReady = cfg => !!(cfg.owner && cfg.repo && cfg.token);

// UTF-8 ⇔ base64
export function toB64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function fromB64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

export class GitHubError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function api(cfg, path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cfg.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
    cache: 'no-store',
  });
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = {
      401: 'トークンが無効です（期限切れ・入力ミスの可能性）',
      403: '権限がありません（トークンの対象リポジトリと Contents の読み書き権限を確認）',
      404: 'リポジトリまたはファイルが見つかりません',
      409: '他の人が先に更新しました。読み直してから保存してください',
      422: '他の人が先に更新しました。読み直してから保存してください',
    }[res.status] || `GitHub エラー（${res.status}）`;
    throw new GitHubError(res.status, `${msg}${body.message ? '：' + body.message : ''}`);
  }
  return body;
}

const enc = p => p.split('/').map(encodeURIComponent).join('/');
const repoPath = cfg => `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;

/** 接続確認：リポジトリ情報（private かどうか・権限） */
export async function checkRepo(cfg) {
  const r = await api(cfg, repoPath(cfg));
  return { private: r.private, canPush: !!(r.permissions && r.permissions.push), defaultBranch: r.default_branch, url: r.html_url };
}

/** ファイル取得。無ければ null */
export async function getFile(cfg, path) {
  try {
    const r = await api(cfg, `${repoPath(cfg)}/contents/${enc(path)}?ref=${encodeURIComponent(cfg.branch)}`);
    if (Array.isArray(r)) throw new GitHubError(400, `${path} はフォルダです`);
    let content = r.content;
    if (!content && r.git_url) {
      // 1MB 超は blob API から取る
      const blob = await api(cfg, `${repoPath(cfg)}/git/blobs/${r.sha}`);
      content = blob.content;
    }
    return { sha: r.sha, b64: content || '' };
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
export async function getJSON(cfg, path) {
  const f = await getFile(cfg, path);
  return f ? { sha: f.sha, data: JSON.parse(fromB64(f.b64)) } : null;
}

/** ファイル作成・更新（sha を渡すと競合検知） */
export async function putFile(cfg, path, b64, sha, message) {
  const body = { message, content: b64, branch: cfg.branch };
  if (sha) body.sha = sha;
  const r = await api(cfg, `${repoPath(cfg)}/contents/${enc(path)}`, { method: 'PUT', body: JSON.stringify(body) });
  return r.content.sha;
}
export const putJSON = (cfg, path, data, sha, message) => putFile(cfg, path, toB64(JSON.stringify(data, null, 2) + '\n'), sha, message);

export async function deleteFile(cfg, path, sha, message) {
  await api(cfg, `${repoPath(cfg)}/contents/${enc(path)}`, { method: 'DELETE', body: JSON.stringify({ message, sha, branch: cfg.branch }) });
}

/** フォルダの一覧（無ければ空） */
export async function listDir(cfg, dir) {
  try {
    const r = await api(cfg, `${repoPath(cfg)}/contents/${enc(dir)}?ref=${encodeURIComponent(cfg.branch)}`);
    return Array.isArray(r) ? r : [];
  } catch (e) {
    if (e.status === 404) return [];
    throw e;
  }
}

/** ファイルの更新履歴ページ */
export const historyUrl = (cfg, path) => `https://github.com/${cfg.owner}/${cfg.repo}/commits/${cfg.branch}/${path}`;
