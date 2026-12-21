// Teacher-only page: which music, ambience and effects each scene uses, and uploads.
// The password only keeps students out of this page; saving for everyone needs a GitHub token.
import type { Scene, Sfx, Sound, SoundConfig, Track } from './audio/sound';
import { SCENE_NAMES, SFX_NAMES, clearLocal, getToken, hasLocal, publishConfig, saveLocal, setToken, uploadTrack } from './audio/config';

const PASSWORD = '2123';
const SESSION_KEY = 'chagok.admin';
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export class Admin {
  private draft!: SoundConfig;
  private stopPreview: (() => void) | null = null;
  private previewing: string | null = null;

  constructor(private sound: Sound, private builtIn: Track[], private toast: (t: string, k?: 'good' | 'info' | 'warn') => void) {
    $('#btn-admin').onclick = () => this.open();
    $('#admin-close').onclick = () => this.close();
    // number pad for tablets (the field also takes the keyboard)
    document.querySelectorAll<HTMLButtonElement>('#admin-login [data-pin]').forEach((b) => {
      b.onclick = () => {
        const input = $<HTMLInputElement>('#admin-pass');
        const k = b.dataset.pin!;
        input.value = k === 'back' ? input.value.slice(0, -1) : (input.value + k).slice(0, 8);
        $('#admin-err').textContent = '';
      };
    });
    $('#admin-login').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $<HTMLInputElement>('#admin-pass');
      if (input.value === PASSWORD) {
        sessionStorage.setItem(SESSION_KEY, '1');
        input.value = '';
        this.showMain();
      } else {
        $('#admin-err').textContent = '비밀번호가 맞지 않아요.';
        input.select();
      }
    });
  }

  open() {
    $('#settings').classList.remove('open');
    $('#admin').classList.add('open');
    if (sessionStorage.getItem(SESSION_KEY) === '1') this.showMain();
    else {
      $('#admin-login').hidden = false;
      $('#admin-main').hidden = true;
      $('#admin-err').textContent = '';
      setTimeout(() => $<HTMLInputElement>('#admin-pass').focus(), 30);
    }
  }

  close() {
    this.stop();
    $('#admin').classList.remove('open');
  }

  private showMain() {
    $('#admin-login').hidden = true;
    $('#admin-main').hidden = false;
    this.draft = JSON.parse(JSON.stringify(this.sound.config));
    this.render();
  }

  private options(kind: Track['kind'], selected: string | null | undefined, none: string) {
    const opts = [`<option value="">${none}</option>`];
    const ups = this.draft.uploads.filter((t) => t.kind === kind);
    if (ups.length) opts.push(`<optgroup label="올린 음원">${ups.map((t) => `<option value="${esc(t.id)}"${t.id === selected ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`);
    const built = this.builtIn.filter((t) => t.kind === kind);
    opts.push(`<optgroup label="원작 소리">${built.map((t) => `<option value="${esc(t.id)}"${t.id === selected ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`);
    return opts.join('');
  }

  private render() {
    const scenes = (Object.keys(SCENE_NAMES) as Scene[]).map((s) => `
      <div class="ad-row"><b>${SCENE_NAMES[s]}</b>
        <label>배경음악 <select data-scene="${s}" data-kind="bgm">${this.options('bgm', this.draft.scenes[s].bgm[0], '음악 없음')}</select></label>
        <button class="ad-play" data-play-from="${s}:bgm">▶</button>
        <label>환경음 <select data-scene="${s}" data-kind="amb">${this.options('amb', this.draft.scenes[s].amb, '환경음 없음')}</select></label>
        <button class="ad-play" data-play-from="${s}:amb">▶</button>
      </div>`).join('');
    const sfx = (Object.keys(SFX_NAMES) as Sfx[]).map((k) => `
      <div class="ad-row small"><b>${SFX_NAMES[k]}</b>
        <select data-sfx="${k}">${this.options('sfx', this.draft.sfx[k], '기본 효과음')}</select>
        <button class="ad-play" data-play-sfx="${k}">▶</button>
      </div>`).join('');
    $('#admin-body').innerHTML = `
      <section><h4>장면마다 나오는 소리</h4>${scenes}
        <p class="hint">▶를 누르면 지금 고른 소리를 들어 볼 수 있어요. 다시 누르면 멈춰요.</p></section>
      <section><h4>효과음</h4><div class="ad-grid">${sfx}</div></section>
      <section><h4>음원 올리기</h4>
        <div class="ad-row"><input type="file" id="ad-file" accept="audio/*" />
          <input id="ad-name" placeholder="음원 이름" />
          <select id="ad-kind"><option value="bgm">배경음악</option><option value="amb">환경음</option><option value="sfx">효과음</option></select>
          <button id="ad-upload">올리기</button></div>
        <p class="hint">올린 음원은 GitHub 저장소(공개)에 저장돼요. 써도 된다고 허락받은 음악만 올려 주세요. 20MB보다 작은 mp3·m4a·ogg·wav 파일을 쓸 수 있어요.</p></section>
      <section><h4>GitHub 토큰 (모두에게 저장할 때 필요)</h4>
        <div class="ad-row"><input id="ad-token" type="password" placeholder="github_pat_..." value="${getToken() ? '••••••••' : ''}" />
          <button id="ad-token-save">토큰 저장</button></div>
        <p class="hint">GitHub → Settings → Developer settings → Fine-grained tokens에서 <b>chagok</b> 저장소만 고르고 <b>Contents: Read and write</b> 권한으로 만들어 주세요.
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">토큰 만들기 ↗</a> 토큰은 이 기기에만 저장돼요.</p></section>`;
    $('#admin-local').textContent = hasLocal() ? '이 기기에만 적용된 설정이 있어요. [모두에게 저장]을 눌러야 학생 화면에도 바뀌어요.' : '';
    this.bind();
  }

  private bind() {
    const body = $('#admin-body');
    body.querySelectorAll<HTMLSelectElement>('select[data-scene]').forEach((sel) => {
      sel.onchange = () => {
        const s = sel.dataset.scene as Scene;
        if (sel.dataset.kind === 'bgm') this.draft.scenes[s].bgm = sel.value ? [sel.value] : [];
        else this.draft.scenes[s].amb = sel.value || null;
      };
    });
    body.querySelectorAll<HTMLSelectElement>('select[data-sfx]').forEach((sel) => {
      sel.onchange = () => { this.draft.sfx[sel.dataset.sfx as Sfx] = sel.value || null; };
    });
    body.querySelectorAll<HTMLButtonElement>('[data-play-from]').forEach((b) => {
      b.onclick = () => {
        const [s, kind] = b.dataset.playFrom!.split(':') as [Scene, 'bgm' | 'amb'];
        const id = kind === 'bgm' ? this.draft.scenes[s].bgm[0] : this.draft.scenes[s].amb;
        this.togglePreview(id ?? null, b);
      };
    });
    body.querySelectorAll<HTMLButtonElement>('[data-play-sfx]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.playSfx as Sfx;
        const saved = this.sound.config.sfx[k];
        this.sound.config.sfx[k] = this.draft.sfx[k] ?? null;
        this.sound.unlock();
        this.sound.sfx(k);
        this.sound.config.sfx[k] = saved;
      };
    });
    $('#ad-upload').onclick = () => this.upload();
    $('#ad-token-save').onclick = () => {
      const v = $<HTMLInputElement>('#ad-token').value;
      if (v && !v.startsWith('••')) { setToken(v); this.toast('토큰을 이 기기에 저장했어요.', 'good'); }
    };
    $('#admin-apply').onclick = () => {
      saveLocal(this.draft);
      this.sound.setCatalog(this.builtIn, JSON.parse(JSON.stringify(this.draft)));
      this.toast('이 기기에 적용했어요.', 'good');
      this.render();
    };
    $('#admin-publish').onclick = () => this.publish();
    $('#admin-reset').onclick = () => {
      if (!confirm('이 기기에만 적용한 소리 설정을 지우고, 모두에게 저장된 설정으로 돌아갈까요?')) return;
      clearLocal();
      location.reload();
    };
  }

  private togglePreview(id: string | null, btn: HTMLButtonElement) {
    const was = this.previewing;
    this.stop();
    if (!id || was === id) return;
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
    document.querySelectorAll('#admin .ad-play.on').forEach((b) => { b.textContent = '▶'; b.classList.remove('on'); });
  }

  private async upload() {
    const file = $<HTMLInputElement>('#ad-file').files?.[0];
    if (!file) return this.toast('올릴 음원 파일을 골라 주세요.', 'warn');
    if (file.size > 20 * 1024 * 1024) return this.toast('20MB보다 작은 파일만 올릴 수 있어요.', 'warn');
    const name = $<HTMLInputElement>('#ad-name').value.trim() || file.name.replace(/\.[^.]+$/, '');
    const kind = $<HTMLSelectElement>('#ad-kind').value as Track['kind'];
    this.status('올리는 중…');
    try {
      const t = await uploadTrack(file, name, kind);
      this.draft.uploads.push(t);
      this.sound.tracks.set(t.id, t);
      this.status('');
      this.toast(`"${name}"을(를) 올렸어요. 장면에 고른 뒤 [모두에게 저장]을 눌러 주세요.`, 'good');
      this.render();
    } catch (e) {
      this.status('');
      this.toast((e as Error).message, 'warn');
    }
  }

  private async publish() {
    this.status('저장하는 중…');
    try {
      await publishConfig(this.draft);
      clearLocal();
      this.sound.setCatalog(this.builtIn, JSON.parse(JSON.stringify(this.draft)));
      this.status('');
      this.toast('모두에게 저장했어요. 학생 화면은 몇 분 안에, 게임을 다시 열면 바뀌어요.', 'good');
      this.render();
    } catch (e) {
      this.status('');
      this.toast((e as Error).message, 'warn');
    }
  }

  private status(t: string) {
    $('#admin-status').textContent = t;
  }
}
