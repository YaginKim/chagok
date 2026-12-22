import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from './game';
import type { Hud } from './hud';
import { Merchant } from './merchant';
import { Renderer } from './render';
import type { GlobalState } from './world/state';

// render.ts reads the page address when it loads
vi.hoisted(() => { (globalThis as { location?: unknown }).location ??= { search: '' }; });

// The button over the merchant's head belongs to the inside of the shop only.
describe('talk button', () => {
  const bubble = { hidden: true, textContent: '', style: {} as Record<string, string>, onclick: () => {} };
  const openTalk = vi.fn();
  let r: Renderer;

  beforeEach(() => {
    openTalk.mockClear();
    bubble.hidden = true;
    vi.stubGlobal('document', { getElementById: () => bubble });
    const merchant = { spec: { name: '주인', merchant: true }, def: { id: 'x' } };
    const game = { on: () => {}, room: { id: 'shop-grocery', shop: 'grocery' }, editing: false, held: null, world: { things: [merchant] }, allDone: () => false };
    // the real show/hide switch, without a canvas
    r = Object.create(Renderer.prototype) as Renderer;
    Object.assign(r, { world: { visible: true }, pageBox: () => ({ x: 0, y: 0, w: 10, h: 10 }) });
    new Merchant(game as unknown as Game, r, { modalOpen: false, openTalk } as unknown as Hud, { quests: {} } as unknown as GlobalState, () => {}, () => {});
    r.onFrame();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows inside the shop and opens the talk', () => {
    expect(bubble.hidden).toBe(false);
    bubble.onclick();
    expect(openTalk).toHaveBeenCalledOnce();
  });

  it('goes away when the player walks out of the shop', () => {
    r.visible = false;
    expect(bubble.hidden).toBe(true);
  });

  it('gives no requests outside the shop', () => {
    r.visible = false;
    bubble.onclick();
    expect(openTalk).not.toHaveBeenCalled();
  });

  it('comes back when the player walks in again', () => {
    r.visible = false;
    r.visible = true;
    r.onFrame();
    expect(bubble.hidden).toBe(false);
  });
});
