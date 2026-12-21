// Screen parts shared by the town and rooms: money, shop, bag, the "들어가기" prompt.
import { shops, wareName, type Shop } from './world/shops';
import { saveGlobal, type GlobalState } from './world/state';
import type { BuildingSpec, RoomChoice } from './world/town';
import { eul, eun } from './josa';
import type { Sfx } from './audio/sound';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const ART = 'licensed/sprites/';

/** Show pixel art as big as fits the card, in whole or half steps. */
function fitImage(img: HTMLImageElement, src: string) {
  img.onload = () => {
    const fit = Math.min(104 / img.naturalWidth, 80 / img.naturalHeight);
    const s = fit >= 1 ? Math.min(3, Math.floor(fit)) : Math.max(0.25, Math.floor(fit * 4) / 4);
    img.style.width = `${img.naturalWidth * s}px`;
  };
  img.src = src;
}

export class Hud {
  scene: 'world' | 'room' = 'world';
  /** room mode: what to do when an item in the bag is chosen */
  onTakeFromBag: (def: string) => void = () => {};
  onEnterNear: () => void = () => {};
  onExit: () => void = () => {};
  /** a built room was picked in a building with several rooms */
  onPickRoom: (b: BuildingSpec, room: string) => void = () => {};
  sfx: (name: Sfx) => void = () => {};

  constructor(private g: GlobalState, private toast: (text: string, kind?: 'good' | 'info' | 'warn') => void) {
    $('#btn-bag').onclick = () => this.toggleBag();
    $('#btn-exit').onclick = () => this.onExit();
    $('#bag-close').onclick = () => this.closeBag();
    $('#shop-close').onclick = () => this.closeShop();
    $('#near-prompt').onclick = () => this.onEnterNear();
    $('#soon-ok').onclick = () => this.closeSoon();
    $('#soon').onclick = (e) => { if (e.target === $('#soon')) this.closeSoon(); };
    $('#rooms-close').onclick = () => this.closeRooms();
    $('#rooms').onclick = (e) => { if (e.target === $('#rooms')) this.closeRooms(); };
    window.addEventListener('keydown', (e) => {
      if (this.soonOpen && ['Escape', 'Space', 'Enter', 'KeyE'].includes(e.code)) {
        // the key that closes the popup must not reopen it
        e.preventDefault();
        e.stopImmediatePropagation();
        this.closeSoon();
        return;
      }
      if (this.roomsOpen) {
        // the town must not walk behind the picker; the focused button still gets Enter/Space
        e.stopImmediatePropagation();
        if (e.code === 'Escape') this.closeRooms();
        const step = { ArrowUp: -2, ArrowLeft: -1, ArrowDown: 2, ArrowRight: 1, KeyW: -2, KeyA: -1, KeyS: 2, KeyD: 1 }[e.code];
        if (step) {
          e.preventDefault();
          const all = [...document.querySelectorAll<HTMLButtonElement>('#rooms-list button, #rooms-close')];
          const i = all.indexOf(document.activeElement as HTMLButtonElement);
          all[Math.max(0, Math.min(all.length - 1, i < 0 ? 0 : i + step))].focus();
        }
        return;
      }
      if (e.code === 'Escape') { this.closeShop(); this.closeBag(); }
    }, true);
    this.updateMoney();
  }

  setScene(s: 'world' | 'room', title: string) {
    this.scene = s;
    document.body.classList.toggle('scene-world', s === 'world');
    document.body.classList.toggle('scene-room', s === 'room');
    $('#room-name').textContent = title;
    this.closeShop();
    this.closeBag();
    this.closeRooms();
    this.setNear(null);
  }

  updateMoney() {
    const m = `${this.g.money.toLocaleString('ko-KR')}원`;
    $('#money').textContent = m;
    $('#shop-money').textContent = `가진 돈 ${m}`;
    $('#bag-count').textContent = String(this.g.inventory.length);
  }

  addMoney(n: number) {
    this.g.money += n;
    this.updateMoney();
    saveGlobal(this.g);
  }

  addToBag(def: string) {
    this.g.inventory.push(def);
    this.updateMoney();
    saveGlobal(this.g);
  }

  removeFromBag(def: string): boolean {
    const i = this.g.inventory.indexOf(def);
    if (i < 0) return false;
    this.g.inventory.splice(i, 1);
    this.updateMoney();
    saveGlobal(this.g);
    return true;
  }

  setNear(b: BuildingSpec | null) {
    const el = $('#near-prompt');
    if (!b || this.scene !== 'world') { el.classList.remove('show'); return; }
    el.textContent = `A · ${b.name} 들어가기`;
    el.classList.add('show');
  }

  // ---------- places that are not built yet ----------

  get soonOpen() { return $('#soon').classList.contains('open'); }

  showSoon(name: string) {
    $('#soon-place').textContent = eun(name);
    $('#soon').classList.add('open');
    this.sfx('pop');
    ($('#soon-ok') as HTMLButtonElement).focus();
  }

  closeSoon() {
    $('#soon').classList.remove('open');
    if (this.roomsOpen) document.querySelector<HTMLButtonElement>('#rooms-list button')?.focus();
  }

  // ---------- buildings with several rooms (school, restaurants) ----------

  get roomsOpen() { return $('#rooms').classList.contains('open'); }
  /** any popup that takes the pad and keys away from the town */
  get modalOpen() { return this.soonOpen || this.roomsOpen; }

  openRooms(b: BuildingSpec) {
    $('#rooms-title').textContent = b.name;
    const list = $('#rooms-list');
    list.innerHTML = '';
    for (const c of b.rooms ?? []) list.appendChild(this.roomButton(b, c));
    $('#rooms').classList.add('open');
    this.sfx('door');
    list.querySelector<HTMLButtonElement>('button')?.focus();
  }

  private roomButton(b: BuildingSpec, c: RoomChoice) {
    const btn = document.createElement('button');
    const done = c.room && this.g.rewarded[c.room];
    btn.className = c.room ? 'open' : 'soon';
    btn.innerHTML = `<span></span><small></small>`;
    btn.querySelector('span')!.textContent = c.name;
    btn.querySelector('small')!.textContent = !c.room ? '준비 중' : done ? '정리 완료 ✓' : '정리하러 가기';
    btn.onclick = () => {
      if (!c.room) return this.showSoon(c.name);
      this.closeRooms();
      this.onPickRoom(b, c.room);
    };
    return btn;
  }

  closeRooms() {
    $('#rooms').classList.remove('open');
  }

  // ---------- shop ----------

  get shopOpen() { return $('#shop').classList.contains('open'); }

  openShop(id: Shop['id']) {
    const shop = shops[id];
    $('#shop-title').textContent = shop.title;
    $('#shop-greeting').textContent = shop.greeting;
    const list = $('#shop-list');
    list.innerHTML = '';
    for (const w of shop.wares) {
      const card = document.createElement('div');
      card.className = 'ware';
      card.innerHTML = `<div class="pic"><img alt="" /></div><div class="name"></div><button class="buy"></button>`;
      fitImage(card.querySelector('img')!, `${ART}${w.def}.png`);
      card.querySelector('.name')!.textContent = w.name;
      const btn = card.querySelector('button')!;
      btn.textContent = `${w.price}원`;
      btn.onclick = () => {
        if (this.g.money < w.price) return this.sfx('bad'), this.toast(`돈이 ${w.price - this.g.money}원 모자라요. 방을 정리하면 돈을 받아요!`, 'warn');
        this.g.money -= w.price;
        this.sfx('buy');
        this.addToBag(w.def);
        this.toast(`${eul(w.name)} 샀어요! 보관함에 들어갔어요.`, 'good');
        this.refreshShopButtons(shop);
        navigator.vibrate?.(15);
      };
      (btn as HTMLButtonElement & { price?: number }).price = w.price;
      list.appendChild(card);
    }
    this.refreshShopButtons(shop);
    $('#shop').classList.add('open');
    this.sfx('door');
    this.closeBag();
  }

  private refreshShopButtons(shop: Shop) {
    this.updateMoney();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('#shop-list .buy')];
    buttons.forEach((b, i) => b.classList.toggle('poor', this.g.money < shop.wares[i].price));
  }

  closeShop() {
    $('#shop').classList.remove('open');
  }

  // ---------- bag ----------

  toggleBag() {
    if ($('#bag').classList.contains('open')) this.closeBag();
    else this.openBag();
  }

  openBag() {
    this.closeShop();
    const list = $('#bag-list');
    list.innerHTML = '';
    const counts = new Map<string, number>();
    for (const d of this.g.inventory) counts.set(d, (counts.get(d) ?? 0) + 1);
    $('#bag-help').textContent = counts.size === 0
      ? '보관함이 비어 있어요. 마을의 상점에서 물건을 사 보세요.'
      : this.scene === 'room' ? '꺼낼 물건을 누른 뒤, 방에서 놓을 곳을 누르세요.' : '방에 들어가면 꺼내서 꾸밀 수 있어요.';
    for (const [def, n] of counts) {
      const card = document.createElement('button');
      card.className = 'ware bag-item';
      card.innerHTML = `<div class="pic"><img alt="" /></div><div class="name"></div>`;
      fitImage(card.querySelector('img')!, `${ART}${def}.png`);
      card.querySelector('.name')!.textContent = n > 1 ? `${wareName(def)} ×${n}` : wareName(def);
      card.disabled = this.scene !== 'room';
      card.onclick = () => {
        if (this.scene !== 'room') return;
        this.closeBag();
        this.onTakeFromBag(def);
      };
      list.appendChild(card);
    }
    $('#bag').classList.add('open');
    this.sfx('click');
  }

  closeBag() {
    $('#bag').classList.remove('open');
  }
}
