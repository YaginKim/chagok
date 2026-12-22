// What the merchants ask for and what they give back. Cleaning and decorating take turns,
// and so do the three rewards; each shop starts at a different reward.
import type { RuleSpec, ThingSpec } from '../core/types';
import { shops, wareName, type Shop } from './shops';

export type QuestKind = 'clean' | 'decorate';
export type RewardKind = 'bundle' | 'gold' | 'discount';
export interface Quest { kind: QuestKind; reward: RewardKind }
export interface ShopProgress { done: number; active: Quest | null }

export const GOLD = 200;
export const BUNDLE = 10;
export const DISCOUNT = 0.3;
/** a discount reward lasts this many purchases */
export const DISCOUNT_BUYS = 5;

const DECOR_TAG = '부탁 장식';
const REWARDS: RewardKind[] = ['bundle', 'gold', 'discount'];
const FIRST: Record<Shop['id'], number> = { furniture: 0, books: 1, grocery: 2 };

const DECOR: Record<Shop['id'], string[]> = {
  furniture: ['30793', '30480', '10639', '11340', '11466', '11916'],
  books: ['10139', '10065', '60136', '10078', '60739', '30498'],
  grocery: ['243', '30968', '30969', '11436', '10956', '10774'],
};

export function nextQuest(shop: Shop['id'], done: number): Quest {
  return { kind: done % 2 ? 'decorate' : 'clean', reward: REWARDS[(done + FIRST[shop]) % REWARDS.length] };
}

export function questRules(q: Quest): RuleSpec[] {
  if (q.kind === 'decorate') {
    return [{ id: 'q-decor', kind: 'unpack', item: DECOR_TAG, title: '상자 속 장식을 가게에 놓기', feedback: '장식이 놓이니 가게가 한결 예뻐졌어요.' }];
  }
  return [
    { id: 'q-dust', kind: 'clean', title: '먼지 닦기', feedback: '바닥이 반짝반짝해졌어요.' },
    { id: 'q-trash', kind: 'bin', item: '쓰레기', title: '쓰레기는 쓰레기통에', feedback: '깨끗한 가게에는 손님이 더 많이 와요.' },
  ];
}

export function questThings(shop: Shop['id'], q: Quest): { spec: ThingSpec; contents?: ThingSpec[] }[] {
  if (q.kind === 'decorate') {
    return [{
      spec: { def: '10719', name: '장식 상자', tags: ['상자'], fixed: true, box: true, quest: true },
      contents: DECOR[shop].map((def) => ({ def, name: wareName(def), tags: [DECOR_TAG], quest: true })),
    }];
  }
  const dust = (def: string) => ({ spec: { def, name: '먼지', tags: ['먼지'], fixed: true, quest: true } });
  const trash = (def: string) => ({ spec: { def, name: '구겨진 종이', tags: ['쓰레기'], quest: true } });
  return [...['12218', '12219', '12221', '12218'].map(dust), ...['1186', '1187', '66', '1186'].map(trash)];
}

/** Ten things this shop sells, none of them its most expensive ones. */
export function bundleOf(shop: Shop['id'], random: () => number = Math.random): string[] {
  const wares = [...shops[shop].wares].sort((a, b) => a.price - b.price).slice(0, Math.max(BUNDLE + 4, Math.ceil(shops[shop].wares.length * 0.75)));
  for (let i = wares.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [wares[i], wares[j]] = [wares[j], wares[i]];
  }
  return wares.slice(0, BUNDLE).map((w) => w.def);
}

export const priceAt = (price: number, discounted: boolean) => (discounted ? Math.max(5, Math.round((price * (1 - DISCOUNT)) / 5) * 5) : price);

export const REWARD_TEXT: Record<RewardKind, string> = {
  bundle: `🎁 물건 꾸러미 (${BUNDLE}개)`,
  gold: `🪙 ${GOLD}원`,
  discount: `🏷️ 이 상점 ${DISCOUNT * 100}% 할인 (물건 ${DISCOUNT_BUYS}개)`,
};

export const QUEST_TEXT: Record<QuestKind, { title: string; ask: string; doing: string }> = {
  clean: {
    title: '가게 청소하기',
    ask: '손님이 많이 다녀가서 가게가 지저분해졌어요. 먼지를 닦고 쓰레기를 쓰레기통에 버려 줄 수 있나요?',
    doing: '먼지는 길게 눌러서 닦고, 쓰레기는 집어서 쓰레기통에 넣으면 돼요.',
  },
  decorate: {
    title: '가게 꾸미기',
    ask: '새 장식이 들어왔어요. 상자를 열어서 가게를 예쁘게 꾸며 줄 수 있나요?',
    doing: '상자를 누르면 장식이 하나씩 나와요. 어울리는 곳에 모두 놓아 주세요.',
  },
};
