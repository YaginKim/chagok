import './style.css';
import { Application } from 'pixi.js';
import { Game, type SaveData } from './game';
import { Renderer } from './render';
import { Input } from './input';
import { UI } from './ui';
import { Hud } from './hud';
import { getRoom, hasRoom, setLayouts } from './rooms';
import { allLayouts, loadShared } from './rooms/layouts';
import { loadPack } from './pack';
import { Merchant } from './merchant';
import { Decorator } from './decor';
import { WorldScene } from './world/worldScene';
import { buildings, type BuildingSpec } from './world/town';
import { loadGlobal, rewardFor, saveGlobal } from './world/state';
import { wareName } from './world/shops';
import * as store from './save';
import { Sound } from './audio/sound';
import { loadBuiltIn, loadConfig } from './audio/config';
import { Admin, isAdmin } from './admin';
import { setupTitle } from './title';
import type { ItemDef } from './core/types';

// Licensed classroom-only art lives in public/licensed/ (never committed).
const ART = 'licensed/';

async function boot() {
  const loading = document.getElementById('loading')!;
  let defs: Record<string, ItemDef>;
  try {
    const res = await fetch(`${ART}items.json`);
    if (!res.ok) throw new Error(String(res.status));
    defs = await res.json();
  } catch {
    loading.textContent = '그림 데이터를 찾을 수 없어요. public/licensed 폴더를 확인해 주세요.';
    return;
  }

  const stage = document.getElementById('stage')!;
  const app = new Application();
  await app.init({ resizeTo: stage, background: '#2b2433', antialias: false, autoDensity: true, resolution: Math.min(window.devicePixelRatio, 2), roundPixels: true });
  stage.appendChild(app.canvas);

  const global = await loadGlobal();

  // ---------- rooms (one at a time; the game switches between them) ----------
  await loadShared();
  /** The setups saved by the admin; ones that use packed items need the item pack first. */
  const useLayouts = async () => {
    const all = allLayouts();
    if (Object.values(all).some((l) => l.specs?.some((s) => !defs[s.def]))) await loadPack(defs, ART).catch(() => {});
    setLayouts(all, defs);
  };
  await useLayouts();
  const game = new Game(getRoom('home-bedroom'), defs);
  const keyOf = (id: string) => `room:${id}`;
  /** Take up this room's saved progress. False when it starts over (nothing saved, or the setup changed). */
  const restore = async () => {
    const saved = await store.load<SaveData>(keyOf(game.room.id));
    if (saved?.version !== 1) return false;
    const back = game.load(saved);
    if (!back) return true;
    // the default setup changed: what the player had bought and placed goes back to the bag
    global.inventory.push(...back);
    saveGlobal(global);
    store.save(keyOf(game.room.id), game.saveData());
    if (back.length) returned = back.length;
    return false;
  };
  let returned = 0;
  await restore();
  const r = new Renderer(game);
  await r.init(app, defs, ART);
  const input = new Input(game, r, app.canvas);

  // ---------- the town ----------
  const town = new WorldScene(app);
  await town.init(ART);

  let scene: 'world' | 'room' = 'world';
  const pad = (a: string) => {
    // with a popup open, A presses the focused button and nothing else moves
    if (hud.modalOpen) return hud.pad(a);
    if (scene === 'world') town.action(a);
    else input.action(a as Parameters<Input['action']>[0]);
  };
  const ui = new UI(game, input, r, () => {
    game.reset();
    store.clear(keyOf(game.room.id));
    r.fit();
  }, pad, (...q) => hud.ask(...q));
  const hud = new Hud(global, (t, k) => ui.toast(t, k));
  const merchant = new Merchant(game, r, hud, global, (t, k) => ui.toast(t, k), (n) => sound.sfx(n));

  // ---------- sound ----------
  const sound = new Sound();
  const builtIn = await loadBuiltIn(ART);
  sound.setCatalog(builtIn, await loadConfig(builtIn));
  hud.sfx = (n) => sound.sfx(n);
  game.on('sfx', ({ name }) => sound.sfx(name));
  const paintAdmin = () => document.body.classList.toggle('is-admin', isAdmin());
  paintAdmin();
  new Admin(sound, builtIn, (t, k) => ui.toast(t, k), paintAdmin);
  bindSoundSettings(sound);
  bindFullscreen();

  const home = buildings.find((b) => b.key === 'home')!;
  /** the building the player is inside, for walking back out of its door */
  let inside: BuildingSpec = home;

  const goWorld = (from?: BuildingSpec) => {
    if (game.held) game.cancel();
    if (from) sound.sfx('door');
    sound.play('town');
    scene = 'world';
    input.enabled = false;
    r.visible = false;
    hud.setScene('world', '차곡차곡 마을');
    town.show(from ? town.doorOf(from) : undefined);
    hud.setNear(town.near);
  };

  const goRoom = (b: BuildingSpec, door = true) => {
    inside = b;
    if (door) sound.sfx('door');
    sound.play('room');
    scene = 'room';
    town.hide();
    r.visible = true;
    input.enabled = true;
    hud.setScene('room', `${game.room.place} · ${game.room.title}`);
    r.fit();
    ui.render();
    ui.enterRoom();
    hud.updateMoney();
    if (returned) ui.toast(`이곳의 기본 배치가 새로워졌어요. 놓아 둔 산 물건 ${returned}개는 보관함에 넣어 두었어요.`, 'info');
    returned = 0;
  };

  let switching = false;
  const openRoom = async (b: BuildingSpec, id: string) => {
    if (switching || !hasRoom(id)) return;
    if (game.room.id !== id) {
      switching = true;
      try {
        game.setRoom(getRoom(id));
        merchant.enter(await restore());
        await r.useRoom();
      } finally { switching = false; }
    }
    goRoom(b);
  };

  // ---------- decorate mode (admin) ----------
  const editRoom = async (original = false) => {
    if (switching) return;
    switching = true;
    try {
      await loadPack(defs, ART);
      if (game.held) game.cancel();
      game.setRoom(getRoom(game.room.id, original), true);
      await r.useRoom();
      decor.open();
      ui.render();
    } catch {
      ui.toast('물건 그림을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', 'warn');
    } finally { switching = false; }
  };
  const decor = new Decorator({
    game, r, defs, art: ART, toast: (t, k) => ui.toast(t, k), ask: (...q) => hud.ask(...q),
    reopen: async (mode) => {
      if (mode === 'original') return editRoom(true);
      switching = true;
      try {
        await useLayouts();
        game.setRoom(getRoom(game.room.id));
        merchant.enter(await restore());
        await r.useRoom();
        decor.close();
        goRoom(inside, false);
      } finally { switching = false; }
    },
  });
  document.getElementById('btn-decorate')!.onclick = () => { if (isAdmin()) void editRoom(); };

  const enter = (b: BuildingSpec) => {
    if (b.kind === 'room' && b.room) return void openRoom(b, b.room);
    if (b.kind === 'rooms') return hud.openRooms(b);
    if (b.kind === 'shop' && b.shop) return void openRoom(b, `shop-${b.shop}`);
    hud.showSoon(b.name);
  };

  town.onNear = (b) => hud.setNear(b);
  town.onEnter = enter;
  let lastSave = 0;
  town.onMove = (x, y) => {
    global.player = { x, y };
    if (performance.now() - lastSave > 1000) { lastSave = performance.now(); saveGlobal(global); }
  };
  hud.onEnterNear = () => { if (town.near) enter(town.near); };
  hud.onExit = () => goWorld(inside);
  hud.onPickRoom = (b, id) => void openRoom(b, id);
  hud.onTakeFromBag = (def) => {
    if (!hud.removeFromBag(def)) return;
    game.takeFromBag(def, wareName(def));
  };

  game.on('save', (d) => store.save(keyOf(d.room), d));
  game.on('bag', ({ def }) => hud.addToBag(def));
  game.on('clear', ({ stars }) => {
    if (game.room.shop) return merchant.onDone();
    const el = document.getElementById('clear-reward')!;
    if (!global.rewarded[game.room.id]) {
      const coins = rewardFor(stars);
      global.rewarded[game.room.id] = true;
      hud.addMoney(coins);
      el.textContent = `보상 ${coins}원을 받았어요! 마을 상점에서 써 보세요.`;
    } else {
      el.textContent = '';
    }
  });

  sound.play('title');
  sound.unlock();
  // where the browser blocks music until a touch, offer a button that only turns sound on
  const soundBtn = document.getElementById('btn-sound-on') as HTMLButtonElement;
  soundBtn.onclick = (e) => { e.stopPropagation(); sound.unlock(); window.setTimeout(() => { soundBtn.hidden = !sound.musicBlocked; }, 400); };
  window.setTimeout(() => { soundBtn.hidden = !sound.musicBlocked; }, 900);
  setupTitle(() => { sound.unlock(); window.setTimeout(() => { soundBtn.hidden = !sound.musicBlocked; }, 400); }, () => {
    goWorld();
    town.show(global.player);
  });
  if (import.meta.env.DEV) Object.assign(window, { __game: game, __render: r, __town: town, __global: global, __sound: sound, __hud: hud });
  loading.remove();
}

/** Everyone can turn each kind of sound on or off and set how loud it is. */
function bindSoundSettings(sound: Sound) {
  for (const k of ['bgm', 'amb', 'sfx'] as const) {
    const on = document.getElementById(`opt-${k}`) as HTMLInputElement;
    const vol = document.getElementById(`vol-${k}`) as HTMLInputElement;
    on.checked = sound.prefs[k].on;
    vol.value = String(sound.prefs[k].vol);
    on.onchange = () => { sound.prefs[k].on = on.checked; sound.savePrefs(); };
    vol.oninput = () => { sound.prefs[k].vol = Number(vol.value); sound.prefs[k].on = true; on.checked = true; sound.savePrefs(); };
    vol.onchange = () => { if (k === 'sfx') sound.sfx('click'); };
  }
}

/** Bottom-right button: full screen or window, whichever the player likes. */
function bindFullscreen() {
  const btn = document.getElementById('btn-fullscreen') as HTMLButtonElement;
  type FsDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
  type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };
  const doc = document as FsDoc;
  const isFull = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
  const paint = () => {
    btn.textContent = isFull() ? '작게보기' : '전체화면';
  };
  btn.onclick = async () => {
    try {
      if (isFull()) await (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
      else {
        const el = document.documentElement as FsEl;
        await (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.());
      }
    } catch { /* the browser refused (for example inside a frame without permission) */ }
  };
  document.addEventListener('fullscreenchange', paint);
  document.addEventListener('webkitfullscreenchange', paint);
  paint();
}

boot();
