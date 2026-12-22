// Decorate mode: the admin moves anything in a room or shop, adds any of the original's
// items, and saves the result as the setup every player starts from.
import type { Game } from './game';
import type { Renderer } from './render';
import type { ItemDef, ThingSpec } from './core/types';
import type { RoomLayout } from './rooms';
import { getToken } from './github';
import { publishLayout, saveLocalLayout } from './rooms/layouts';
import { itemPicture } from './pack';
import { wareName } from './world/shops';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const PAGE = 90;
const HERE = '이 방 물건';
const ALL = '전체';
const ORDER = ['가구', '의자', '책상·탁자', '선반·걸이', '조명', '러그·침구', '식물', '벽 장식', '책', '문구·소품', '인형·피규어', '전자제품', '음악', '욕실', '음식', '생활용품', '옷·신발', '잡화'];

interface Entry { spec: ThingSpec; def: ItemDef; group: string }

interface Deps {
  game: Game;
  r: Renderer;
  defs: Record<string, ItemDef>;
  art: string;
  toast: (t: string, k?: 'good' | 'info' | 'warn') => void;
  ask: (title: string, text: string, yes: string, run: () => void) => void;
  /** open the room again: in decorate mode from the code's own setup, or for playing */
  reopen: (mode: 'original' | 'play') => Promise<void>;
}

export class Decorator {
  private entries: Entry[] = [];
  private group = HERE;
  private shown: Entry[] = [];
  private drawn = 0;
  /** started from the code's own setup, so saving it unchanged removes the saved one */
  private fromOriginal = false;

  constructor(private d: Deps) {
    $('#decor-search').addEventListener('input', () => this.fill());
    $('#decor-list').addEventListener('scroll', () => this.more());
    $('#decor-fold').onclick = () => { document.body.classList.toggle('decor-folded'); this.fit(); };
    $('#decor-original').onclick = () => d.ask('처음 배치를 불러올까요?', '지금 꾸민 것이 사라지고, 게임이 처음에 갖고 있던 배치가 나와요. 저장하기 전에는 학생 화면이 바뀌지 않아요.', '불러오기', async () => {
      await d.reopen('original');
      this.fromOriginal = true;
    });
    $('#decor-quit').onclick = () => {
      if (!d.game.edited) return void d.reopen('play');
      d.ask('꾸미기를 그만둘까요?', '저장하지 않은 배치가 사라져요.', '그만두기', () => void d.reopen('play'));
    };
    $('#decor-local').onclick = () => this.saveLocal();
    $('#decor-publish').onclick = () => {
      if (!this.ready()) return;
      if (!getToken()) return d.toast('먼저 [설정 → 관리자 → GitHub 연결]에서 토큰을 넣어 주세요.', 'warn');
      d.ask('모두에게 저장할까요?', `학생 화면의 ${d.game.room.title} 기본 배치가 바뀌어요.\n이곳을 정리하던 학생은 새 배치로 처음부터 시작하고, 산 물건은 보관함으로 돌아가요.`, '모두에게 저장', () => void this.publish());
    };
    d.game.on('change', () => document.body.classList.toggle('holding', d.game.editing && !!d.game.held));
  }

  open() {
    const { game, defs } = this.d;
    document.body.classList.add('editing');
    document.body.classList.remove('decor-folded');
    this.fromOriginal = false;
    const here = game.room.specs
      .filter((s) => !s.shell && !s.box && !s.merchant)
      .filter((s, i, all) => all.findIndex((o) => o.def === s.def) === i)
      .map((spec) => ({ spec, def: defs[spec.def], group: HERE }));
    const backs = new Set(Object.values(defs).map((d) => d.turn).filter(Boolean));
    const every = Object.values(defs)
      .filter((d) => d.ko && d.group && !backs.has(d.id) && !d.clean)
      .map((def) => ({ spec: { def: def.id, name: wareName(def.id) !== '물건' ? wareName(def.id) : def.ko!, tags: ['꾸미기'] }, def, group: def.group! }))
      .sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || a.spec.name.localeCompare(b.spec.name, 'ko'));
    this.entries = [...here, ...every];
    $<HTMLInputElement>('#decor-search').value = '';
    this.pickGroup(HERE);
    this.fit();
  }

  close() {
    document.body.classList.remove('editing', 'holding', 'decor-folded');
    this.fit();
  }

  private fit() {
    const wide = matchMedia('(min-width: 901px)').matches;
    this.d.r.insetRight = document.body.classList.contains('editing') && !document.body.classList.contains('decor-folded') && wide ? 330 : 0;
    this.d.r.fit();
  }

  // ---------- the list ----------

  private pickGroup(g: string) {
    this.group = g;
    const box = $('#decor-groups');
    box.innerHTML = '';
    for (const name of [HERE, ALL, ...ORDER]) {
      const b = document.createElement('button');
      b.textContent = name;
      b.classList.toggle('on', name === g);
      b.onclick = () => this.pickGroup(name);
      box.appendChild(b);
    }
    this.fill();
  }

  private fill() {
    const words = $<HTMLInputElement>('#decor-search').value.trim().split(/\s+/).filter(Boolean);
    // a search looks through everything unless a kind is chosen
    const g = words.length && this.group === HERE ? ALL : this.group;
    this.shown = this.entries.filter((e) => (g === ALL ? e.group !== HERE : e.group === g) && words.every((w) => e.spec.name.includes(w)));
    this.drawn = 0;
    const list = $('#decor-list');
    list.innerHTML = this.shown.length ? '' : '<p>찾는 물건이 없어요.</p>';
    list.scrollTop = 0;
    this.more(true);
  }

  private more(first = false) {
    const list = $('#decor-list');
    if (!first && list.scrollTop + list.clientHeight < list.scrollHeight - 300) return;
    for (const e of this.shown.slice(this.drawn, this.drawn + PAGE)) {
      const b = document.createElement('button');
      const pic = document.createElement('span');
      pic.className = 'pic';
      pic.appendChild(itemPicture(e.def, this.d.art));
      const name = document.createElement('span');
      name.textContent = e.spec.name;
      b.append(pic, name);
      b.onclick = () => this.d.game.editTake({ ...e.spec });
      list.appendChild(b);
    }
    this.drawn = Math.min(this.shown.length, this.drawn + PAGE);
  }

  // ---------- saving ----------

  /** A room that could not be finished must not reach the students. */
  private ready() {
    const p = this.d.game.editProblems();
    if (p.length) this.d.toast(`아직 저장할 수 없어요: ${p.join(', ')}`, 'warn');
    return p.length === 0;
  }

  private layout(): RoomLayout | null {
    if (this.fromOriginal && !this.d.game.edited) return null;
    return { savedAt: Date.now(), ...this.d.game.editLayout() };
  }

  private async saveLocal() {
    if (!this.ready()) return;
    saveLocalLayout(this.d.game.room.id, this.layout());
    await this.d.reopen('play');
    this.d.toast('이 기기에 적용했어요. 학생 화면도 바꾸려면 [모두에게 저장]을 눌러 주세요.', 'good');
  }

  private async publish() {
    const btn = $<HTMLButtonElement>('#decor-publish');
    btn.disabled = true;
    btn.textContent = '저장하는 중…';
    try {
      await publishLayout(this.d.game.room.id, this.layout(), this.d.game.room.title);
      await this.d.reopen('play');
      this.d.toast('모두에게 저장했어요. 학생들은 게임을 다시 열면 새 배치를 봐요.', 'good');
    } catch (e) {
      this.d.toast((e as Error).message, 'warn');
    } finally {
      btn.disabled = false;
      btn.textContent = '모두에게 저장';
    }
  }
}
