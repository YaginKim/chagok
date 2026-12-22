import type { Game } from './game';
import type { Input } from './input';
import type { Renderer } from './render';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

/** HTML overlay: top bar, rule checklist, toasts, held item, virtual pad, clear screen. */
export class UI {
  private toastTimer: number | undefined;

  constructor(private game: Game, input: Input, r: Renderer, onReset: () => void, private pad: (a: string) => void, ask: (title: string, text: string, yes: string, run: () => void) => void) {
    $('#room-name').textContent = `${game.room.place} · ${game.room.title}`;
    $('#btn-hint').onclick = () => game.hint();
    $('#btn-store').onclick = () => game.storeHeld();
    $('#btn-remove').onclick = () => game.editRemove();
    $('#btn-undo').onclick = () => game.undo();
    $('#btn-rules').onclick = () => $('#rules').classList.toggle('collapsed');
    $('#btn-settings').onclick = () => $('#settings').classList.toggle('open');
    $('#btn-zoom-in').onclick = () => r.zoomBy(1);
    $('#btn-zoom-out').onclick = () => r.zoomBy(-1);
    $('#btn-fit').onclick = () => r.fit();
    $('#btn-reset').onclick = () => {
      ask('처음부터 다시 할까요?', '이 방을 처음 상태로 되돌려요. 지금까지 정리한 것이 사라져요.', '처음부터', () => {
        $('#settings').classList.remove('open');
        onReset();
      });
    };
    const padToggle = $<HTMLInputElement>('#opt-pad');
    const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    const saved = localStorage.getItem('chagok.pad');
    padToggle.checked = saved != null ? saved === '1' : touch;
    const applyPad = () => {
      document.body.classList.toggle('pad-on', padToggle.checked);
      localStorage.setItem('chagok.pad', padToggle.checked ? '1' : '0');
    };
    padToggle.onchange = applyPad;
    applyPad();
    this.bindPad();

    $('#btn-again').onclick = () => { $('#clear').classList.remove('open'); onReset(); };
    $('#btn-keep').onclick = () => $('#clear').classList.remove('open');

    game.on('change', () => this.render());
    game.on('toast', (t) => this.toast(t.text, t.kind));
    game.on('good', (g) => r.flashGood(g.uid));
    game.on('hint', (h) => r.flashHint(h.uids));
    game.on('clear', (c) => { if (!game.room.shop) this.showClear(c.stars); });
    r.onHeldMoved = (box) => this.dodge(box);
    input.onCleanProgress = (p, x, y) => this.cleanRing(p, x, y);
    this.render();
  }

  /** On tablets and phones the list would cover part of the room, so it starts closed there. */
  enterRoom() {
    if (window.innerWidth > 1100 && window.innerHeight > 600) return;
    $('#rules').classList.add('collapsed');
    if (this.game.rules.some((r) => !r.ok)) this.toast('할 일은 오른쪽 위 ☰ 목록에서 볼 수 있어요.', 'info');
  }

  /** Clear the held-item card out of the way while the held thing is over that part of the room. */
  private dodge(box: { x: number; y: number; w: number; h: number } | null) {
    const el = $('#held');
    const near = 28;
    const c = el.getBoundingClientRect();
    const over = !!box && box.x < c.right + near && box.x + box.w > c.left - near && box.y < c.bottom + near && box.y + box.h > c.top - near;
    el.classList.toggle('away', over);
  }

  private bindPad() {
    const hold = new Map<string, number>();
    document.querySelectorAll<HTMLButtonElement>('#pad [data-a]').forEach((b) => {
      const a = b.dataset.a as string;
      const fire = () => { this.pad(a); navigator.vibrate?.(8); };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.classList.add('down');
        fire();
        if (['up', 'down', 'left', 'right'].includes(a)) {
          // keep moving while the arrow is held
          hold.set(a, window.setTimeout(function rep() { fire(); hold.set(a, window.setTimeout(rep, 110)); }, 350));
        }
      });
      const up = () => {
        b.classList.remove('down');
        window.clearTimeout(hold.get(a));
        if (a === 'interact') this.pad('interactUp');
        if (a === 'run') this.pad('runUp');
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointerleave', up);
      b.addEventListener('pointercancel', up);
    });
  }

  render() {
    const g = this.game;
    const left = g.rules.filter((r) => !r.ok).length;
    // a shop asks for nothing until its merchant does
    document.body.classList.toggle('no-rules', g.rules.length === 0);
    document.body.classList.toggle('in-shop', !!g.room.shop);
    $('#rules h3').textContent = g.room.shop ? '주인의 부탁' : '정리 목록';
    $('#rules-left').textContent = g.editing ? '기본 배치를 꾸미는 중' : !g.rules.length ? '주인에게 말을 걸어 보세요' : left ? `남은 정리 ${left}개` : '정리 완료!';
    $('#moves').textContent = ` · 이동 ${g.moves}`;
    const list = $('#rule-list');
    list.innerHTML = '';
    for (const r of g.rules) {
      const li = document.createElement('li');
      li.className = r.ok ? 'ok' : '';
      li.innerHTML = `<span class="check">${r.ok ? '✓' : ''}</span><span class="t"></span><span class="n">${r.done}/${r.total}</span>`;
      li.querySelector('.t')!.textContent = r.rule.title;
      list.appendChild(li);
    }
    const held = $('#held');
    if (g.held) {
      held.classList.add('show');
      $('#held-name').textContent = g.held.thing.spec.name;
      $('#btn-store').style.display = g.held.thing.spec.bought ? '' : 'none';
      $('#btn-remove').style.display = g.editing ? '' : 'none';
      $('#held-help').textContent = g.mode === 'keys'
        ? '방향키로 옮기고 A로 놓기 · 회전 · 높이로 선반 고르기 · B로 취소'
        : g.isTrash(g.held.thing) ? '쓰레기통을 누르면 버려져요 · 오른쪽 클릭으로 취소'
        : '놓을 곳을 누르세요 · R 또는 회전 버튼 · 오른쪽 클릭으로 취소';
    } else {
      held.classList.remove('show');
    }
    $('#pad').classList.toggle('holding', !!g.held);
  }

  toast(text: string, kind: 'good' | 'info' | 'warn' = 'info') {
    const el = $('#toast');
    el.textContent = text;
    el.className = `show ${kind}`;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (el.className = ''), kind === 'good' ? 3200 : 2200);
  }

  private cleanRing(p: number | null, x: number, y: number) {
    const el = $('#clean-ring');
    if (p == null) { el.classList.remove('show'); return; }
    el.classList.add('show');
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--p', `${Math.round(p * 100)}%`);
  }

  private showClear(stars: number) {
    const g = this.game;
    $('#clear-stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    $('#clear-detail').textContent = `이동 ${g.moves}번 · 힌트 ${g.hints}번`;
    window.setTimeout(() => $('#clear').classList.add('open'), 700);
  }
}
