// Where the sound settings come from and where the admin page saves them.
//   built-in sounds: licensed/audio/audio.json, shipped with the classroom build
//   the shared choice: config/sound.json in the GitHub repository, read by every player
//   uploaded music: audio/uploads/ in the same repository
import { RAW, blobToBase64, putFile, utf8ToBase64 } from '../github';
import type { Scene, Sfx, SoundConfig, Track } from './sound';

export const CONFIG_PATH = 'config/sound.json';
const LOCAL_KEY = 'chagok.soundConfig';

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
