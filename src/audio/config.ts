// Where the sound settings come from and where the admin page saves them.
//   built-in sounds: licensed/audio/audio.json, shipped with the classroom build
//   the shared choice: config/sound.json in the GitHub repository, read by every player
//   uploaded music: audio/uploads/ in the same repository
import type { Scene, Sfx, SoundConfig, Track } from './sound';

const REPO = { owner: 'YaginKim', repo: 'chagok', branch: 'main' };
export const CONFIG_PATH = 'config/sound.json';
const RAW = `https://raw.githubusercontent.com/${REPO.owner}/${REPO.repo}/${REPO.branch}/`;
const LOCAL_KEY = 'chagok.soundConfig';
const TOKEN_KEY = 'chagok.ghToken';

export const SCENE_NAMES: Record<Scene, string> = { title: '첫 화면', town: '마을', room: '방 (정리할 때)' };
export const SFX_NAMES: Record<Sfx, string> = {
  pick: '물건 집기', place: '물건 놓기', bad: '놓을 수 없을 때', good: '정리 성공', clean: '먼지 닦기', clear: '방 정리 완료',
  box: '상자 열기', buy: '물건 사기', door: '문 드나들기', pop: '안내 창', click: '버튼', turn: '돌리기',
};

const clock = (s?: number) => (s == null ? '' : s >= 10 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${s.toFixed(1)}초`);

export async function loadBuiltIn(base: string): Promise<Track[]> {
  try {
    const list = (await (await fetch(`${base}audio/audio.json`)).json()) as { id: string; kind: 'bgm' | 'amb' | 'sfx'; file: string; seconds: number }[];
    const n = { bgm: 0, amb: 0, sfx: 0 };
    const label = { bgm: '원작 음악', amb: '원작 환경음', sfx: '원작 효과음' };
    return list
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind < b.kind ? -1 : 1))
      .map((t) => ({ id: `${t.kind}:${t.id}`, kind: t.kind, src: `${base}audio/${t.file}`, seconds: t.seconds, name: `${label[t.kind]} ${String(++n[t.kind]).padStart(2, '0')} (${clock(t.seconds)})` }));
  } catch {
    return [];
  }
}

export function defaultConfig(builtIn: Track[]): SoundConfig {
  const bgm = builtIn.filter((t) => t.kind === 'bgm').map((t) => t.id);
  const amb = builtIn.filter((t) => t.kind === 'amb' && (t.seconds ?? 0) >= 20).map((t) => t.id);
  return {
    version: 1,
    scenes: {
      title: { bgm: bgm.slice(0, 1), amb: null },
      town: { bgm: bgm.slice(1, 2), amb: amb[0] ?? null },
      room: { bgm: bgm.slice(2, 3), amb: null },
    },
    sfx: {},
    uploads: [],
  };
}

/** This device's unsaved admin changes win, then the shared file, then the defaults. */
export async function loadConfig(builtIn: Track[]): Promise<SoundConfig> {
  const fallback = defaultConfig(builtIn);
  const merge = (c: Partial<SoundConfig> | null): SoundConfig => c ? {
    version: 1,
    scenes: { ...fallback.scenes, ...(c.scenes ?? {}) },
    sfx: { ...(c.sfx ?? {}) },
    uploads: c.uploads ?? [],
  } : fallback;
  const local = localStorage.getItem(LOCAL_KEY);
  if (local) { try { return merge(JSON.parse(local)); } catch { /* ignore */ } }
  try {
    const r = await fetch(`${RAW}${CONFIG_PATH}?t=${Date.now()}`, { cache: 'no-store' });
    if (r.ok) return merge(await r.json());
  } catch { /* offline or no shared file yet */ }
  return fallback;
}

export const saveLocal = (c: SoundConfig) => localStorage.setItem(LOCAL_KEY, JSON.stringify(c));
export const clearLocal = () => localStorage.removeItem(LOCAL_KEY);
export const hasLocal = () => !!localStorage.getItem(LOCAL_KEY);
export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (t: string) => (t ? localStorage.setItem(TOKEN_KEY, t.trim()) : localStorage.removeItem(TOKEN_KEY));

// ---------- GitHub (same way as the job-experience game's admin page) ----------

function explain(status: number, message?: string) {
  if (status === 401) return 'GitHub 토큰이 올바르지 않거나 만료됐어요. 토큰을 다시 넣어 주세요.';
  if (status === 403 || status === 404) return '이 저장소에 쓸 권한이 없어요. 토큰을 만들 때 chagok 저장소를 고르고 Contents를 "Read and write"로 했는지 확인해 주세요.';
  if (status === 409) return '다른 곳에서 먼저 저장해서 충돌이 났어요. 다시 저장해 주세요.';
  return `GitHub 오류(${status}): ${message ?? '알 수 없는 오류'}`;
}

async function api(path: string, init: { method?: string; body?: unknown } = {}) {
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

async function putFile(path: string, base64: string, message: string) {
  const cur = await api(`/contents/${path}?ref=${REPO.branch}`);
  const sha = cur.status === 200 ? cur.body.sha : undefined;
  const r = await api(`/contents/${path}`, { method: 'PUT', body: { message, content: base64, branch: REPO.branch, ...(sha ? { sha } : {}) } });
  if (r.status === 404) throw new Error(explain(404));
}

function utf8ToBase64(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

/** Upload one music file; returns the track to add to the config. */
export async function uploadTrack(file: File, name: string, kind: 'bgm' | 'amb' | 'sfx'): Promise<Track> {
  const ext = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
  const path = `audio/uploads/${Date.now()}.${ext}`;
  await putFile(path, await blobToBase64(file), `관리자 페이지: 음원 올리기 (${name})`);
  return { id: `up:${path}`, name, src: `${RAW}${path}`, kind };
}

export async function publishConfig(c: SoundConfig) {
  await putFile(CONFIG_PATH, utf8ToBase64(JSON.stringify(c, null, 2) + '\n'), '관리자 페이지: 소리 설정 저장');
}

/** Check that the token can write to the repository (admin page "연결 확인"). */
export async function checkToken() {
  const r = await api('');
  if (r.status === 404) throw new Error(explain(404));
  if (!r.body?.permissions?.push) throw new Error('토큰으로 저장소를 볼 수는 있지만 쓸 권한이 없어요. Contents를 "Read and write"로 바꿔 주세요.');
}
