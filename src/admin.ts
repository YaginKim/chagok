// Teacher-only page (full screen): which music, ambience and effects each scene uses,
// uploads, and the GitHub connection that saves the choice for everyone.
// The password only keeps students out; saving for everyone needs a GitHub token.
//
// Class names here avoid the "ad-" prefix: ad blockers hide elements named like ads.
import type { Scene, Sfx, Sound, SoundConfig, Track } from './audio/sound';
import { SCENE_NAMES, SFX_NAMES, clearLocal, hasLocal, publishConfig, saveLocal, uploadTrack } from './audio/config';
import { checkToken, getToken, setToken } from './github';

const PASSWORD = '2123';
const SESSION_KEY = 'chagok.admin';
/** the teacher typed the password in this browser tab */
export const isAdmin = () => sessionStorage.getItem(SESSION_KEY) === '1';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

type Tab = 'scenes' | 'effects' | 'upload' | 'decorate' | 'github';
const TABS: [Tab, string][] = [['scenes', '🎵 장면별 소리'], ['effects', '🔔 효과음'], ['upload', '📁 음원 올리기'], ['decorate', '🎨 방·상점 꾸미기'], ['github', '🔑 GitHub 연결']];

export class Admin {
  private draft!: SoundConfig;
  private tab: Tab = 'scenes';
  private stopPreview: (() => void) | null = null;
  private previewing: string | null = null;

  constructor(private sound: Sound, private builtIn: Track[], private toast: (t: string, k?: 'good' | 'info' | 'warn') => void, private onLogin: () => void) {
    $('#btn-admin').onclick = () => this.open();
    $('#mgr-close').onclick = () => this.close();
    document.querySelectorAll<HTMLButtonElement>('#mgr-login [data-pin]').forEach((b) => {
      b.onclick = () => {
        const input = $<HTMLInputElement>('#mgr-pass');
        const k = b.dataset.pin!;
        input.value = k === 'back' ? input.value.slice(0, -1) : (input.value + k).slice(0, 8);
        $('#mgr-err').textContent = '';
      };
    });
    $('#mgr-login').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $<HTMLInputElement>('#mgr-pass');
      if (input.value === PASSWORD) {
        sessionStorage.setItem(SESSION_KEY, '1');
        input.value = '';
        this.onLogin();
        this.showMain();
      } else {
        $('#mgr-err').textContent = '비밀번호가 맞지 않아요.';
        input.value = '';
      }
    });
    $('#mgr-apply').onclick = () => {
      saveLocal(this.draft);
      this.sound.setCatalog(this.builtIn, clone(this.draft));
      this.toast('이 기기에 적용했어요. 학생 화면에도 바꾸려면 [모두에게 저장]을 눌러 주세요.', 'good');
      this.paintFooter();
    };
    $('#mgr-publish').onclick = () => this.publish();
    $('#mgr-revert').onclick = () => {
      if (!confirm('이 기기에만 적용한 소리 설정을 지우고, 모두에게 저장된 설정으로 돌아갈까요?')) return;
      clearLocal();
      location.reload();
    };
  }

  open() {
    $('#settings').classList.remove('open');
    $('#manager').classList.add('open');
    if (isAdmin()) this.showMain();
    else {
      $('#mgr-login').hidden = false;
      $('#mgr-main').hidden = true;
      $('#mgr-err').textContent = '';
      $<HTMLInputElement>('#mgr-pass').value = '';
    }
  }

  close() {
    this.stop();
    $('#manager').classList.remove('open');
  }

  private showMain() {
    $('#mgr-login').hidden = true;
    $('#mgr-main').hidden = false;
    this.draft = clone(this.sound.config);
    this.render();
  }

  // ---------- drawing ----------

  private render() {
    this.stop();
    $('#mgr-tabs').innerHTML = TABS.map(([id, name]) => `<button data-tab="${id}" class="${id === this.tab ? 'on' : ''}">${name}</button>`).join('');
    $('#mgr-tabs').querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
      b.onclick = () => { this.tab = b.dataset.tab as Tab; this.render(); };
    });
    const body = $('#mgr-body');
    body.innerHTML = this.tab === 'scenes' ? this.scenesHtml() : this.tab === 'effects' ? this.effectsHtml() : this.tab === 'upload' ? this.uploadHtml() : this.tab === 'decorate' ? this.decorateHtml() : this.githubHtml();
    this.bind(body);
    this.paintFooter();
  }

  private options(kind: Track['kind'], selected: string | null | undefined, none: string) {
    const opt = (t: Track) => `<option value="${esc(t.id)}"${t.id === selected ? ' selected' : ''}>${esc(t.name)}</option>`;
    const ups = this.draft.uploads.filter((t) => t.kind === kind);
    const built = this.builtIn.filter((t) => t.kind === kind);
    return `<option value="">${none}</option>`
      + (ups.length ? `<optgroup label="올린 음원">${ups.map(opt).join('')}</optgroup>` : '')
      + (built.length ? `<optgroup label="원작 소리 (${built.length}개)">${built.map(opt).join('')}</optgroup>` : '');
  }

  private pick(label: string, kind: Track['kind'], selected: string | null | undefined, none: string, data: string) {
    return `<div class="mgr-pick"><span class="mgr-label">${label}</span>
      <select ${data}>${this.options(kind, selected, none)}</select>
      <button class="mgr-play" aria-label="들어 보기">▶</button></div>`;
  }

  private scenesHtml() {
    const cards = (Object.keys(SCENE_NAMES) as Scene[]).map((s) => `
      <div class="mgr-card"><h3>${SCENE_NAMES[s]}</h3>
        ${this.pick('배경음악', 'bgm', this.draft.scenes[s].bgm[0], '음악 없음', `data-scene="${s}" data-kind="bgm"`)}
        ${this.pick('환경음', 'amb', this.draft.scenes[s].amb, '환경음 없음', `data-scene="${s}" data-kind="amb"`)}
      </div>`).join('');
    return `<p class="mgr-help">장면마다 나오는 배경음악과 환경음을 골라요. ▶를 누르면 들어 볼 수 있고, 다시 누르면 멈춰요.</p><div class="mgr-cards">${cards}</div>`;
  }

  private effectsHtml() {
    const rows = (Object.keys(SFX_NAMES) as Sfx[]).map((k) => this.pick(SFX_NAMES[k], 'sfx', this.draft.sfx[k], '기본 효과음', `data-sfx="${k}"`)).join('');
    return `<p class="mgr-help">상황마다 나는 효과음을 골라요. 고르면 바로 소리가 나요. "기본 효과음"은 게임이 만든 짧은 소리예요.</p><div class="mgr-card mgr-two">${rows}</div>`;
  }

  private uploadHtml() {
    const kindName = (k: Track['kind']) => (k === 'bgm' ? '배경음악' : k === 'amb' ? '환경음' : '효과음');
    const list = this.draft.uploads.map((t) => `<li>${esc(t.name)} <small>(${kindName(t.kind)})</small></li>`).join('');
    return `<p class="mgr-help">가지고 있는 음원을 올려서 장면이나 효과음에 쓸 수 있어요. 올리려면 먼저 [🔑 GitHub 연결]에서 토큰을 넣어야 해요.</p>
      <div class="mgr-card">
        <label class="mgr-field"><span class="mgr-label">파일</span><input type="file" id="mgr-file" accept="audio/*" /></label>
        <label class="mgr-field"><span class="mgr-label">음원 이름</span><input id="mgr-name" placeholder="예: 신나는 정리 음악" /></label>
        <label class="mgr-field"><span class="mgr-label">쓰는 곳</span><select id="mgr-kind"><option value="bgm">배경음악</option><option value="amb">환경음</option><option value="sfx">효과음</option></select></label>
        <div class="mgr-actions"><button id="mgr-upload" class="mgr-btn primary">올리기</button></div>
        <p class="mgr-note">올린 음원은 공개 GitHub 저장소에 저장돼요. 써도 된다고 허락받은 음악만 올려 주세요. 20MB보다 작은 mp3·m4a·ogg·wav 파일을 쓸 수 있어요.</p>
      </div>
      <div class="mgr-card"><h3>올린 음원 (${this.draft.uploads.length}개)</h3>${list ? `<ul class="mgr-list">${list}</ul>` : '<p class="mgr-note">아직 올린 음원이 없어요.</p>'}</div>`;
  }

  private decorateHtml() {
    return `<p class="mgr-help">방과 상점의 기본 배치는 그 안에 들어가서 바꿔요.</p>
      <div class="mgr-card"><ol class="mgr-list">
        <li>[게임으로 돌아가기]를 누르고, 바꾸고 싶은 방이나 상점에 들어가요.</li>
        <li>오른쪽 위의 <b>🎨 꾸미기</b> 버튼을 눌러요.</li>
        <li>가구를 옮기거나, 오른쪽 목록에서 새 물건을 골라 놓아요.</li>
        <li><b>모두에게 저장</b>을 누르면 학생 화면도 바뀌어요. 먼저 [🔑 GitHub 연결]에서 토큰을 넣어 두어야 해요.</li>
      </ol>
      <p class="mgr-note">기본 배치를 바꿔 저장하면, 그 방을 정리하던 학생은 새 배치로 처음부터 시작해요. 산 물건은 보관함으로 돌아가요.</p></div>`;
  }

  private githubHtml() {
    const has = !!getToken();
    return `<p class="mgr-help">[모두에게 저장]과 [음원 올리기]는 GitHub 저장소(chagok)에 저장해요. 그래서 이 기기에 GitHub 토큰을 한 번 넣어야 해요.</p>
      <div class="mgr-card">
        <p class="mgr-state ${has ? 'ok' : ''}">${has ? '✅ 이 기기에 토큰이 저장돼 있어요.' : '⚠️ 이 기기에는 아직 토큰이 없어요.'}</p>
        <label class="mgr-field"><span class="mgr-label">GitHub 토큰</span><input id="mgr-token" type="password" placeholder="github_pat_로 시작하는 토큰을 붙여 넣으세요" autocomplete="off" /></label>
        <div class="mgr-actions">
          <button id="mgr-token-save" class="mgr-btn primary">토큰 저장</button>
          <button id="mgr-token-test" class="mgr-btn">연결 확인</button>
          ${has ? '<button id="mgr-token-clear" class="mgr-btn">토큰 지우기</button>' : ''}
        </div>
      </div>
      <div class="mgr-card"><h3>토큰 만드는 법</h3>
        <ol class="mgr-list">
          <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub 토큰 만들기 페이지 열기 ↗</a></li>
          <li>Repository access → <b>Only select repositories</b> → <b>chagok</b></li>
          <li>Permissions → Repository permissions → <b>Contents: Read and write</b></li>
          <li>Generate token을 누르고 나온 토큰을 복사해서 위 칸에 붙여 넣기</li>
        </ol>
        <p class="mgr-note">토큰은 이 기기의 브라우저에만 저장돼요. 다른 사람에게 보여 주지 마세요.</p></div>`;
  }

  private paintFooter() {
    $('#mgr-local').textContent = hasLocal() ? '이 기기에만 적용된 설정이 있어요. 학생 화면에도 바꾸려면 [모두에게 저장]을 눌러 주세요.' : '';
  }

  // ---------- events ----------

  private bind(body: HTMLElement) {
    body.querySelectorAll<HTMLSelectElement>('select[data-scene]').forEach((sel) => {
      sel.onchange = () => {
        const s = sel.dataset.scene as Scene;
        if (sel.dataset.kind === 'bgm') this.draft.scenes[s].bgm = sel.value ? [sel.value] : [];
        else this.draft.scenes[s].amb = sel.value || null;
        this.stop();
      };
    });
    body.querySelectorAll<HTMLSelectElement>('select[data-sfx]').forEach((sel) => {
      sel.onchange = () => { this.draft.sfx[sel.dataset.sfx as Sfx] = sel.value || null; this.playSfx(sel.dataset.sfx as Sfx); };
    });
    body.querySelectorAll<HTMLButtonElement>('.mgr-play').forEach((b) => {
      b.onclick = () => {
        const sel = b.parentElement!.querySelector('select')!;
        if (sel.dataset.sfx) return this.playSfx(sel.dataset.sfx as Sfx);
        this.togglePreview(sel.value || null, b);
      };
    });
    const up = body.querySelector<HTMLButtonElement>('#mgr-upload');
    if (up) up.onclick = () => this.upload();
    const save = body.querySelector<HTMLButtonElement>('#mgr-token-save');
    if (save) save.onclick = () => {
      const v = $<HTMLInputElement>('#mgr-token').value.trim();
      if (!v) return this.toast('토큰을 붙여 넣어 주세요.', 'warn');
      setToken(v);
      this.toast('토큰을 이 기기에 저장했어요. [연결 확인]을 눌러 보세요.', 'good');
      this.render();
    };
    const test = body.querySelector<HTMLButtonElement>('#mgr-token-test');
    if (test) test.onclick = async () => {
      const typed = $<HTMLInputElement>('#mgr-token').value.trim();
      if (typed) setToken(typed);
      this.status('확인하는 중…');
      try {
        await checkToken();
        this.status('');
        this.toast('GitHub에 잘 연결됐어요. 이제 [모두에게 저장]을 쓸 수 있어요.', 'good');
        this.render();
      } catch (e) {
        this.status('');
        this.toast((e as Error).message, 'warn');
      }
    };
    const clear = body.querySelector<HTMLButtonElement>('#mgr-token-clear');
    if (clear) clear.onclick = () => { setToken(''); this.toast('이 기기에서 토큰을 지웠어요.', 'info'); this.render(); };
  }

  private playSfx(k: Sfx) {
    const saved = this.sound.config.sfx[k];
    this.sound.config.sfx[k] = this.draft.sfx[k] ?? null;
    this.sound.unlock();
    this.sound.sfx(k, true);
    this.sound.config.sfx[k] = saved;
  }

  private togglePreview(id: string | null, btn: HTMLButtonElement) {
    const was = this.previewing;
    this.stop();
    if (!id) return this.toast('먼저 들어 볼 소리를 골라 주세요.', 'info');
    if (was === id) return;
    this.sound.unlock();
    this.stopPreview = this.sound.preview(id);
    this.previewing = id;
    btn.textContent = '■';
    btn.classList.add('on');
  }

  private stop() {
    this.stopPreview?.();
    this.stopPreview = null;
    this.previewing = null;
    document.querySelectorAll('#manager .mgr-play.on').forEach((b) => { b.textContent = '▶'; b.classList.remove('on'); });
  }

  private async upload() {
    const file = $<HTMLInputElement>('#mgr-file').files?.[0];
    if (!file) return this.toast('올릴 음원 파일을 골라 주세요.', 'warn');
    if (file.size > 20 * 1024 * 1024) return this.toast('20MB보다 작은 파일만 올릴 수 있어요.', 'warn');
    const name = $<HTMLInputElement>('#mgr-name').value.trim() || file.name.replace(/\.[^.]+$/, '');
    const kind = $<HTMLSelectElement>('#mgr-kind').value as Track['kind'];
    this.status('올리는 중…');
    try {
      const t = await uploadTrack(file, name, kind);
      this.draft.uploads.push(t);
      this.sound.tracks.set(t.id, t);
      this.status('');
      this.toast(`"${name}"을(를) 올렸어요. [장면별 소리]나 [효과음]에서 고른 뒤 [모두에게 저장]을 눌러 주세요.`, 'good');
      this.render();
    } catch (e) {
      this.status('');
      this.toast((e as Error).message, 'warn');
    }
  }

  private async publish() {
    if (!getToken()) {
      this.tab = 'github';
      this.render();
      return this.toast('먼저 GitHub 토큰을 넣어 주세요.', 'warn');
    }
    this.status('저장하는 중…');
    try {
      await publishConfig(this.draft);
      clearLocal();
      this.sound.setCatalog(this.builtIn, clone(this.draft));
      this.status('');
      this.toast('모두에게 저장했어요. 학생들은 게임을 다시 열면 바뀐 소리를 들어요.', 'good');
      this.paintFooter();
    } catch (e) {
      this.status('');
      this.toast((e as Error).message, 'warn');
    }
  }

  private status(t: string) {
    $('#mgr-status').textContent = t;
  }
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}
