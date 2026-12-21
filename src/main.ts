import './style.css';
import { Application } from 'pixi.js';
import { Game, type SaveData } from './game';
import { Renderer } from './render';
import { Input } from './input';
import { UI } from './ui';
import { Hud } from './hud';
import { bedroom } from './rooms/bedroom';
import { WorldScene } from './world/worldScene';
import { buildings, type BuildingSpec } from './world/town';
import { loadGlobal, rewardFor, saveGlobal } from './world/state';
import { wareName } from './world/shops';
import * as store from './save';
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

  // ---------- the bedroom ----------
  const game = new Game(bedroom, defs);
  const saveKey = `room:${bedroom.id}`;
  const saved = await store.load<SaveData>(saveKey);
  if (saved?.version === 1) game.load(saved);
  const r = new Renderer(game);
  await r.init(app, defs, ART);
  const input = new Input(game, r, app.canvas);

  // ---------- the town ----------
  const town = new WorldScene(app);
  await town.init(ART);

  let scene: 'world' | 'room' = 'world';
  const pad = (a: string) => {
    if (scene === 'world') town.action(a);
    else input.action(a as Parameters<Input['action']>[0]);
  };
  const ui = new UI(game, input, r, () => {
    game.reset();
    store.clear(saveKey);
    r.fit();
  }, pad);
  const hud = new Hud(global, (t, k) => ui.toast(t, k));

  const home = buildings.find((b) => b.key === 'home')!;

  const goWorld = (from?: BuildingSpec) => {
    if (game.held) game.cancel();
    scene = 'world';
    input.enabled = false;
    r.visible = false;
    hud.setScene('world', '차곡차곡 마을');
    town.show(from ? town.doorOf(from) : undefined);
    hud.setNear(town.near);
  };

  const goRoom = () => {
    scene = 'room';
    town.hide();
    r.visible = true;
    input.enabled = true;
    hud.setScene('room', `${game.room.place} · ${game.room.title}`);
    r.fit();
    ui.render();
  };

  const enter = (b: BuildingSpec) => {
    if (b.kind === 'room') return goRoom();
    if (b.kind === 'shop' && b.shop) return hud.openShop(b.shop);
    ui.toast(`${b.name}은 아직 공사 중이에요. 곧 문을 열어요!`, 'info');
  };

  town.onNear = (b) => hud.setNear(b);
  town.onEnter = enter;
  let lastSave = 0;
  town.onMove = (x, y) => {
    global.player = { x, y };
    if (performance.now() - lastSave > 1000) { lastSave = performance.now(); saveGlobal(global); }
  };
  hud.onEnterNear = () => { if (town.near) enter(town.near); };
  hud.onExit = () => goWorld(home);
  hud.onTakeFromBag = (def) => {
    if (!hud.removeFromBag(def)) return;
    game.takeFromBag(def, wareName(def));
  };

  game.on('save', (d) => store.save(saveKey, d));
  game.on('bag', ({ def }) => hud.addToBag(def));
  game.on('clear', ({ stars }) => {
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

  goWorld();
  town.show(global.player);
  if (import.meta.env.DEV) Object.assign(window, { __game: game, __render: r, __town: town, __global: global });
  loading.remove();
}

boot();
