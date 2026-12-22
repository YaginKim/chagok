// Every item of the original (about 3,000), packed into a few big pictures by
// scripts/pack-items.py. Loaded only for the decorate mode and for rooms decorated with it.
import type { ItemDef } from './core/types';

let loading: Promise<void> | null = null;

/** Add the packed items to the item data. Items with a picture of their own keep it. */
export function loadPack(defs: Record<string, ItemDef>, base: string): Promise<void> {
  loading ??= (async () => {
    const r = await fetch(`${base}pack/pack.json`);
    if (!r.ok) throw new Error(String(r.status));
    const { items } = (await r.json()) as { items: Record<string, ItemDef> };
    for (const [id, d] of Object.entries(items)) {
      const own = defs[id];
      if (own) { own.ko = d.ko; own.group = d.group; } else defs[id] = d;
    }
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

const PAGE = 2048;

/** An item's picture as an element, as large as fits, in whole or quarter steps. */
export function itemPicture(def: ItemDef, base: string, maxW = 84, maxH = 72): HTMLElement {
  if (!def.at) {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.onload = () => { img.style.width = `${img.naturalWidth * step(img.naturalWidth, img.naturalHeight, maxW, maxH)}px`; };
    img.src = `${base}sprites/${def.id}.png`;
    return img;
  }
  const [page, x, y, w, h] = def.at;
  const s = step(w, h, maxW, maxH);
  const el = document.createElement('span');
  el.className = 'cut';
  el.style.cssText = `width:${w * s}px;height:${h * s}px;background:url(${base}pack/atlas-${page}.png) ${-x * s}px ${-y * s}px/${PAGE * s}px auto no-repeat`;
  return el;
}

function step(w: number, h: number, maxW: number, maxH: number) {
  const fit = Math.min(maxW / w, maxH / h);
  return fit >= 1 ? Math.min(3, Math.floor(fit)) : Math.max(0.125, Math.floor(fit * 8) / 8);
}
