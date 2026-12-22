// Saving the admin's choices for everyone: files in the public GitHub repository, which every
// player reads. Writing needs a token kept only in the admin's own browser
// (same way as the job-experience game's admin page).

const REPO = { owner: 'YaginKim', repo: 'chagok', branch: 'main' };
export const RAW = `https://raw.githubusercontent.com/${REPO.owner}/${REPO.repo}/${REPO.branch}/`;
const TOKEN_KEY = 'chagok.ghToken';

export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (t: string) => (t ? localStorage.setItem(TOKEN_KEY, t.trim()) : localStorage.removeItem(TOKEN_KEY));

export function explain(status: number, message?: string) {
  if (status === 401) return 'GitHub 토큰이 올바르지 않거나 만료됐어요. 토큰을 다시 넣어 주세요.';
  if (status === 403 || status === 404) return '이 저장소에 쓸 권한이 없어요. 토큰을 만들 때 chagok 저장소를 고르고 Contents를 "Read and write"로 했는지 확인해 주세요.';
  if (status === 409) return '다른 곳에서 먼저 저장해서 충돌이 났어요. 다시 저장해 주세요.';
  return `GitHub 오류(${status}): ${message ?? '알 수 없는 오류'}`;
}

export async function api(path: string, init: { method?: string; body?: unknown } = {}) {
  const token = getToken();
  if (!token) throw new Error('GitHub 토큰이 없어요. 아래에 토큰을 먼저 넣어 주세요.');
  let res: Response;
  try {
    res = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.repo}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new Error('인터넷 연결을 확인해 주세요. GitHub에 연결하지 못했어요.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok && res.status !== 404) throw new Error(explain(res.status, body?.message));
  return { status: res.status, body };
}

export async function putFile(path: string, base64: string, message: string) {
  const cur = await api(`/contents/${path}?ref=${REPO.branch}`);
  const sha = cur.status === 200 ? cur.body.sha : undefined;
  const r = await api(`/contents/${path}`, { method: 'PUT', body: { message, content: base64, branch: REPO.branch, ...(sha ? { sha } : {}) } });
  if (r.status === 404) throw new Error(explain(404));
}

export function utf8ToBase64(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

/** Change a JSON file in the repository, starting from what is there now. */
export async function updateJson<T>(path: string, change: (cur: T | null) => T, message: string): Promise<T> {
  const cur = await api(`/contents/${path}?ref=${REPO.branch}`);
  let old: T | null = null;
  if (cur.status === 200 && cur.body.content) {
    const bytes = Uint8Array.from(atob(String(cur.body.content).replace(/\s/g, '')), (c) => c.charCodeAt(0));
    old = JSON.parse(new TextDecoder().decode(bytes)) as T;
  }
  const next = change(old);
  const sha = cur.status === 200 ? cur.body.sha : undefined;
  const r = await api(`/contents/${path}`, { method: 'PUT', body: { message, content: utf8ToBase64(JSON.stringify(next) + '\n'), branch: REPO.branch, ...(sha ? { sha } : {}) } });
  if (r.status === 404) throw new Error(explain(404));
  return next;
}

/** Check that the token can write to the repository (admin page "연결 확인"). */
export async function checkToken() {
  const r = await api('');
  if (r.status === 404) throw new Error(explain(404));
  if (!r.body?.permissions?.push) throw new Error('토큰으로 저장소를 볼 수는 있지만 쓸 권한이 없어요. Contents를 "Read and write"로 바꿔 주세요.');
}
