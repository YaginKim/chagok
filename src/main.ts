import './style.css';
import { Game, type SaveData } from './game';
import { Renderer } from './render';
import { Input } from './input';
import { UI } from './ui';
import { bedroom } from './rooms/bedroom';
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

  const game = new Game(bedroom, defs);
  const saveKey = `room:${bedroom.id}`;
  const saved = await store.load<SaveData>(saveKey);
  if (saved?.version === 1) game.load(saved);

  const r = new Renderer(game);
  await r.init(document.getElementById('stage')!, defs, ART);
  const input = new Input(game, r, r.app.canvas);
  new UI(game, input, r, () => {
    game.reset();
    store.clear(saveKey);
    r.fit();
  });
  game.on('save', (d) => store.save(saveKey, d));
  if (import.meta.env.DEV) Object.assign(window, { __game: game, __render: r });
  loading.remove();
}

boot();
