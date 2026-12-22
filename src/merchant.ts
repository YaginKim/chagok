// Talking to a shop's merchant: buying, taking on a request, getting the reward.
import type { Game } from './game';
import type { Hud } from './hud';
import type { Renderer } from './render';
import type { Sfx } from './audio/sound';
import { saveGlobal, type GlobalState } from './world/state';
import { shops, wareName, type Shop } from './world/shops';
import { DISCOUNT_BUYS, GOLD, QUEST_TEXT, REWARD_TEXT, bundleOf, nextQuest, questRules, questThings, type ShopProgress } from './world/quests';

const bubble = () => document.getElementById('talk-bubble') as HTMLButtonElement;

export class Merchant {
  constructor(private game: Game, private r: Renderer, private hud: Hud, private g: GlobalState, private toast: (t: string, k?: 'good' | 'info' | 'warn') => void, private sfx: (n: Sfx) => void) {
    game.on('talk', () => this.talk());
    bubble().onclick = () => this.talk();
    r.onFrame = () => this.placeBubble();
  }

  private progress(shop: Shop['id']): ShopProgress {
    return (this.g.quests[shop] ??= { done: 0, active: null });
  }

  /** Walked into a shop: carry on with its request. fits: the shop is as it was when it was saved. */
  enter(fits: boolean) {
    const shop = this.game.room.shop;
    const q = shop && this.progress(shop).active;
    if (!shop || !q) return;
    if (fits) this.game.setRules(questRules(q));
    else this.game.beginQuest(questRules(q), questThings(shop, q));
  }

  private get finished() {
    return !!this.game.room.shop && !!this.progress(this.game.room.shop).active && this.game.allDone();
  }

  /** Everything the merchant asked for is done. */
  onDone() {
    this.toast('부탁을 모두 끝냈어요! 주인에게 말을 걸어 보상을 받으세요.', 'good');
  }

  talk() {
    const shop = this.game.room.shop;
    if (!shop || !this.r.visible || this.game.editing) return;
    if (this.game.held) return this.toast('들고 있는 물건을 먼저 내려놓아 주세요.', 'info');
    const who = this.game.world.things.find((t) => t.spec.merchant);
    const name = who?.spec.name ?? '주인';
    const p = this.progress(shop);
    const portrait = who ? `licensed/sprites/${who.def.id}.png` : '';
    const buy = { label: '물건 사기', run: () => this.hud.openShop(shop) };
    const bye = { label: '나중에 올게요', run: () => {} };

    if (this.finished) {
      this.hud.openTalk({ portrait, name, line: '우아, 가게가 몰라보게 좋아졌어요. 정말 고마워요! 약속한 보상이에요.', quest: { title: '부탁 완료!', text: REWARD_TEXT[p.active!.reward] }, buttons: [{ label: '보상 받기', main: true, run: () => this.reward(shop, portrait, name) }] });
      return;
    }
    if (p.active) {
      const t = QUEST_TEXT[p.active.kind];
      this.hud.openTalk({ portrait, name, line: t.doing, quest: { title: `부탁: ${t.title}`, text: `보상 ${REWARD_TEXT[p.active.reward]}` }, buttons: [{ label: '계속 할게요', main: true, run: () => {} }, buy] });
      return;
    }
    const q = nextQuest(shop, p.done);
    const t = QUEST_TEXT[q.kind];
    this.hud.openTalk({
      portrait, name, line: `${shops[shop].greeting} 그리고… ${t.ask}`,
      quest: { title: `부탁: ${t.title}`, text: `보상 ${REWARD_TEXT[q.reward]}` },
      buttons: [{ ...buy, main: true }, {
        label: '부탁 들어주기', main: true, run: () => {
          if (!this.game.beginQuest(questRules(q), questThings(shop, q))) return this.toast('가게가 꽉 차서 자리가 없어요. 물건을 조금 옮겨 주세요.', 'warn');
          p.active = q;
          saveGlobal(this.g);
          this.sfx('pop');
          this.toast(t.doing, 'info');
        },
      }, bye],
    });
  }

  private reward(shop: Shop['id'], portrait: string, name: string) {
    const p = this.progress(shop);
    if (!p.active) return;
    const { reward } = p.active;
    p.active = null;
    p.done++;
    this.game.endQuest();
    let line = '', got: string[] = [];
    if (reward === 'gold') {
      this.g.money += GOLD;
      line = `${GOLD}원이에요. 마을 상점에서 마음에 드는 물건을 사 보세요!`;
    } else if (reward === 'discount') {
      this.g.discounts[shop] = (this.g.discounts[shop] ?? 0) + DISCOUNT_BUYS;
      line = `앞으로 우리 가게 물건 ${DISCOUNT_BUYS}개를 싸게 드릴게요!`;
    } else {
      got = bundleOf(shop);
      this.g.inventory.push(...got);
      line = '우리 가게 물건을 골고루 담았어요. 보관함에 넣어 둘게요!';
    }
    this.hud.updateMoney();
    saveGlobal(this.g);
    this.sfx('clear');
    this.hud.openTalk({
      portrait, name, line, quest: { title: '받은 보상', text: REWARD_TEXT[reward] }, items: got.map((def) => ({ def, name: wareName(def) })),
      buttons: [{ label: '고맙습니다!', main: true, run: () => {} }, { label: '물건 사기', run: () => this.hud.openShop(shop) }],
    });
  }

  /** The button over the merchant's head, so nobody has to guess whom to press. */
  private placeBubble() {
    const el = bubble();
    const shop = this.game.room.shop;
    const who = shop && this.r.visible && !this.game.editing && !this.game.held && !this.hud.modalOpen ? this.game.world.things.find((t) => t.spec.merchant) : undefined;
    el.hidden = !who;
    if (!who || !shop) return;
    const text = this.finished ? '🎁 보상 받기' : this.progress(shop).active ? '💬 말 걸기' : '❗ 말 걸기';
    if (el.textContent !== text) el.textContent = text;
    const b = this.r.pageBox(who);
    el.style.transform = `translate(${Math.round(b.x + b.w / 2)}px, ${Math.round(b.y - 6)}px) translate(-50%, -100%)`;
  }
}
