// Screen parts shared by the town and rooms: money, shop, bag, the "들어가기" prompt.
import { shops, wareName, type Shop } from './world/shops';
import { DISCOUNT, priceAt } from './world/quests';
import { saveGlobal, type GlobalState } from './world/state';
import type { BuildingSpec, RoomChoice } from './world/town';
import { eul, eun } from './josa';
import type { Sfx } from './audio/sound';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const ART = 'licensed/sprites/';

/** Show pixel art as big as fits the card, in whole or half steps. */
function fitImage(img: HTMLImageElement, src: string, maxW = 104, maxH = 80) {
  img.onload = () => {
    const fit = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    const s = fit >= 1 ? Math.min(3, Math.floor(fit)) : Math.max(0.25, Math.floor(fit * 4) / 4);
    img.style.width = `${img.naturalWidth * s}px`;
  };
  img.src = src;
}

export interface Talk {
  portrait: string;
  name: string;
  line: string;
  quest: { title: string; text: string };
  items?: { def: string; name: string }[];
  buttons: { label: string; main?: boolean; run: () => void }[];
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
    $('#talk').onclick = (e) => { if (e.target === $('#talk')) this.closeTalk(); };
    $('#ask-no').onclick = () => this.closeAsk();
    window.addEventListener('keydown', (e) => {
      const top = this.top;
      if (!top) return;
      // nothing behind the popup may react
      e.stopImmediatePropagation();
      if (this.soonOpen && ['Escape', 'Space', 'Enter', 'KeyE'].includes(e.code)) {
        // the key that closes the popup must not reopen it
        e.preventDefault();
        return this.closeSoon();
      }
      if (e.code === 'Escape') return this.closeTop();
      const dir = { ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right', KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right' }[e.code];
      if (dir) { e.preventDefault(); this.moveFocus(dir); }
      else if (e.code === 'Tab' && !top.contains(document.activeElement)) { e.preventDefault(); this.buttons(top)[0]?.focus(); }
    }, true);
    // a pressed button must not keep the keyboard: the arrow keys belong to the game
    document.addEventListener('click', (e) => {
      if (e.detail > 0 && !this.modalOpen) (document.activeElement as HTMLElement | null)?.closest('button')?.blur();
    });
    this.updateMoney();
  }

  // ---------- popups: keys and pad ----------

  /** The popup in front, if any. While one is open the town and the room stand still. */
  private get top(): HTMLElement | null {
    return ['#ask', '#soon', '#talk', '#rooms', '#shop', '#bag'].map((q) => $(q)).find((el) => el.classList.contains('open')) ?? null;
  }

  get modalOpen() { return !!this.top; }

  closeTop() {
    const id = this.top?.id;
    if (id === 'ask') this.closeAsk();
    else if (id === 'soon') this.closeSoon();
    else if (id === 'talk') this.closeTalk();
    else if (id === 'rooms') this.closeRooms();
    else if (id === 'shop') this.closeShop();
    else if (id === 'bag') this.closeBag();
    (document.activeElement as HTMLElement | null)?.blur();
  }

  private buttons(el: HTMLElement) {
    return [...el.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter((b) => b.offsetParent);
  }

  /** Arrow keys and the pad go to the nearest button that way. */
  moveFocus(dir: string) {
    const top = this.top;
    if (!top) return;
    const all = this.buttons(top);
    const cur = document.activeElement as HTMLButtonElement;
    if (!all.includes(cur)) return all[0]?.focus();
    const mid = (el: Element) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const [cx, cy] = mid(cur);
    let best: HTMLButtonElement | null = null, low = Infinity;
    for (const b of all) {
      const [x, y] = mid(b);
      const along = dir === 'up' ? cy - y : dir === 'down' ? y - cy : dir === 'left' ? cx - x : x - cx;
      const across = Math.abs(dir === 'up' || dir === 'down' ? x - cx : y - cy);
      if (b === cur || along < 4) continue;
      const score = along + across * 2.5;
      if (score < low) { low = score; best = b; }
    }
    best?.focus();
  }

  /** The pad while a popup is open. */
  pad(a: string) {
    if (a === 'b') return this.closeTop();
    if (['up', 'down', 'left', 'right'].includes(a)) return this.moveFocus(a);
    if (a !== 'a' && a !== 'interact') return;
    const top = this.top!;
    const cur = document.activeElement as HTMLElement | null;
    if (cur && top.contains(cur)) cur.click();
    else this.buttons(top)[0]?.focus();
  }

  // ---------- a question with yes and no ----------

  ask(title: string, text: string, yes: string, run: () => void) {
    $('#ask-title').textContent = title;
    $('#ask-text').textContent = text;
    const btn = $<HTMLButtonElement>('#ask-yes');
    btn.textContent = yes;
    btn.onclick = () => { this.closeAsk(); run(); };
    $('#ask').classList.add('open');
    this.sfx('pop');
    $<HTMLButtonElement>('#ask-no').focus();
  }

  closeAsk() {
    $('#ask').classList.remove('open');
  }

  // ---------- talking to a merchant ----------

  openTalk(t: Talk) {
    $<HTMLImageElement>('#talk-face').src = t.portrait;
    $('#talk-name').textContent = t.name;
    $('#talk-line').textContent = t.line;
    $('#talk-quest-title').textContent = t.quest.title;
    $('#talk-quest-text').textContent = t.quest.text;
    const items = $('#talk-items');
    items.innerHTML = '';
    for (const i of t.items ?? []) {
      const el = document.createElement('div');
      el.innerHTML = '<span class="pic"><img alt="" /></span><span class="name"></span>';
      fitImage(el.querySelector('img')!, `${ART}${i.def}.png`, 60, 48);
      el.querySelector('.name')!.textContent = i.name;
      items.appendChild(el);
    }
    const box = $('#talk-buttons');
    box.innerHTML = '';
    for (const b of t.buttons) {
      const btn = document.createElement('button');
      btn.textContent = b.label;
      if (b.main) btn.className = 'main';
      btn.onclick = () => { this.closeTalk(); b.run(); };
      box.appendChild(btn);
    }
    $('#talk').classList.add('open');
    this.sfx('pop');
    box.querySelector('button')?.focus();
  }

  closeTalk() {
    $('#talk').classList.remove('open');
  }

  setScene(s: 'world' | 'room', title: string) {
    this.scene = s;
    document.body.classList.toggle('scene-world', s === 'world');
    document.body.classList.toggle('scene-room', s === 'room');
    $('#room-name').textContent = title;
    this.closeShop();
    this.closeBag();
    this.closeRooms();
    this.closeTalk();
    this.closeAsk();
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
      btn.onclick = () => {
        const price = this.priceOf(shop, w.price);
        if (this.g.money < price) return this.sfx('bad'), this.toast(`돈이 ${price - this.g.money}원 모자라요. 방을 정리하거나 부탁을 들어주면 돈을 받아요!`, 'warn');
        this.g.money -= price;
        const left = this.g.discounts[shop.id] ?? 0;
        if (left > 0) this.g.discounts[shop.id] = left - 1;
        this.sfx('buy');
        this.addToBag(w.def);
        this.toast(`${eul(w.name)} 샀어요! 보관함에 들어갔어요.`, 'good');
        this.refreshShopButtons(shop);
        navigator.vibrate?.(15);
      };
      list.appendChild(card);
    }
    this.refreshShopButtons(shop);
    $('#shop').classList.add('open');
    this.sfx('click');
    this.closeBag();
    list.querySelector<HTMLButtonElement>('.buy')?.focus({ preventScroll: true });
  }

  private priceOf(shop: Shop, price: number) {
    return priceAt(price, (this.g.discounts[shop.id] ?? 0) > 0);
  }

  private refreshShopButtons(shop: Shop) {
    this.updateMoney();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('#shop-list .buy')];
    const left = this.g.discounts[shop.id] ?? 0;
    $('#shop-sale').textContent = left > 0 ? `🏷️ 고마운 손님 할인! 앞으로 ${left}개는 ${DISCOUNT * 100}% 싸게 살 수 있어요.` : '';
    buttons.forEach((b, i) => {
      const full = shop.wares[i].price, price = this.priceOf(shop, full);
      b.innerHTML = price < full ? `<s>${full}</s> ${price}원` : `${full}원`;
      b.classList.toggle('poor', this.g.money < price);
    });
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
    (list.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? $<HTMLButtonElement>('#bag-close')).focus({ preventScroll: true });
  }

  closeBag() {
    $('#bag').classList.remove('open');
  }
}
