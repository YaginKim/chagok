import type { ThingSpec } from '../core/types';
import type { Shop } from '../world/shops';
import { S, bigShell, type RoomDef, type StartRow } from './room';

// The insides of the three shops: 40×40 cells, decorated by default, each with its merchant.
// Goods stand on shelves and in the showroom for looks; buying happens by talking to the merchant.
type Row = [ThingSpec, number, number, number, boolean?];

function shopRoom(shop: Shop['id'], title: string, rows: Row[]): RoomDef {
  const shell = bigShell(shop);
  const specs = [...shell.specs];
  const start: StartRow[] = [...shell.start];
  for (const [spec, x, y, z, flip] of rows) {
    let si = specs.indexOf(spec);
    if (si < 0) si = specs.push(spec) - 1;
    start.push([si, x, y, z, flip]);
  }
  return { id: `shop-${shop}`, title, place: '마을 상점', shop, specs, start, holes: [], rules: [], par: 0, layout: '1' };
}

const D = (def: string, name: string) => S(def, name, ['꾸미기']);
const merchant = (def: string, name: string) => S(def, name, ['상인'], { fixed: true, merchant: true });
const bin = () => S('903', '쓰레기통', ['쓰레기통']);
const till = D('31033', '계산기');
const counter = D('10693', '계산대');
const lowCase = D('60622', '진열장');
const plant = D('10966', '해바라기 화분');

const chair = D('477', '원목 의자');
const furniture = shopRoom('furniture', '가구점', [
  [merchant('31694', '가구점 주인'), 3, 18, 0],
  [counter, 10, 18, 0],
  [till, 11, 19, 4],
  // along the right wall
  [D('10195', '원목 4단 서랍장'), 0, 3, 0],
  [D('60011', '원목 4단 책장'), 0, 10, 0],
  [D('11047', '캣타워'), 1, 28, 0],
  [D('10796', '원목 플로어 스탠드'), 1, 35, 0],
  // along the left wall
  [D('10734', '원목 사이드 테이블'), 6, 0, 0],
  [D('10916', '원목 3단 벽 수납장'), 6, 0, 4],
  [D('31053', '파란 보석 스탠드'), 16, 1, 0],
  [D('10765', '2인용 패브릭 소파'), 21, 1, 0],
  [D('11242', '카키 직조 러그'), 21, 7, 0],
  [plant, 32, 1, 0],
  [bin(), 37, 1, 0],
  // showroom
  [D('10541', '옻칠 찻상'), 19, 18, 0],
  [D('10540', '가죽 소파 의자'), 30, 13, 0],
  [D('11229', '단풍나무 책상'), 20, 29, 0],
  [chair, 20, 34, 0],
  [D('10712', '원목 둥근 찻상'), 31, 24, 0],
  [D('10547', '빨간 원목 스툴'), 32, 31, 0],
  [D('11465', '시바견 러그'), 7, 32, 0],
]);

const crimson = D('10207', '진홍색 책');
const green = D('10211', '산초록 책');
const vol = [D('11299', '탐정단 1권'), D('11300', '탐정단 2권'), D('11303', '탐정단 3권'), D('11304', '탐정단 4권'), D('11305', '탐정단 5권')];
const tallCase = D('60011', '원목 4단 책장');
const wideCase = D('11054', '원목 3단 책장');
const readChair = D('477', '원목 의자');
const readDesk = D('11229', '단풍나무 책상');
const wideCases = [5, 16, 27];
const tallCases = [4, 13];
const books = shopRoom('books', '서점', [
  [merchant('31692', '서점 주인'), 4, 27, 0],
  [lowCase, 9, 26, 0],
  [till, 9, 28, 3],
  ...tallCases.map((y): Row => [tallCase, 0, y, 0]),
  ...tallCases.flatMap((y, k) => [1, 3, 5, 7].flatMap((z, r): Row[] => [
    ...[0, 1, 2].map((i): Row => [vol[(i + r + k) % 5], 1, y + 1 + i, z]),
    [r % 2 ? crimson : green, 1, y + 4, z],
  ])),
  ...wideCases.map((x): Row => [wideCase, x, 0, 0]),
  ...wideCases.flatMap((x, k) => [1, 3, 5].flatMap((z, r) => [0, 1, 2, 3].map((i): Row => [(i + r + k) % 2 ? crimson : green, x + 1 + i, 0, z]))),
  [D('11501', '벽 지도'), 35, 0, 6],
  [D('60136', '지구본'), 19, 17, 3],
  [D('248', '피아노'), 31, 10, 0],
  [readDesk, 18, 17, 0],
  [readChair, 18, 22, 0, true],
  [readDesk, 26, 28, 0],
  [readChair, 26, 33, 0, true],
  [plant, 1, 36, 0],
  [bin(), 37, 1, 0],
]);

const rack = D('31021', '진열대');
const freezer = D('30995', '아이스크림 냉동고');
const small = [D('30969', '바나나'), D('30970', '배'), D('30984', '햄버거'), D('30985', '김 주먹밥'), D('31578', '샌드위치'), D('10774', '사이다'), D('10775', '콜라'), D('10150', '구리 물컵')];
const racks = [2, 16];
const grocery = shopRoom('grocery', '식료품점', [
  [merchant('11946', '식료품점 주인'), 3, 32, 0],
  [counter, 10, 32, 0],
  [till, 11, 33, 4],
  ...racks.map((y): Row => [rack, 0, y, 0]),
  ...racks.flatMap((y, k) => [2, 5].flatMap((z, r) => [0, 1, 2, 3, 4].map((i): Row => [small[(i + r * 3 + k * 4) % 8], 1, y + 1 + i * 2, z]))),
  [freezer, 6, 0, 0],
  [freezer, 16, 0, 0],
  [freezer, 26, 0, 0],
  // fruit and cake stands
  [lowCase, 16, 13, 0],
  [D('10896', '귤 바구니'), 16, 13, 3],
  [D('243', '과일 바구니'), 16, 15, 3],
  [lowCase, 28, 13, 0],
  [D('30968', '수박'), 28, 13, 3],
  [D('11436', '초코 케이크'), 28, 15, 3],
  [lowCase, 20, 26, 0],
  [D('11335', '우유 식빵'), 20, 26, 3],
  [D('10956', '보온 도시락'), 20, 28, 3],
  [lowCase, 32, 26, 0],
  [D('10119', '청화 찻잔'), 32, 26, 3],
  [D('10896', '귤 바구니'), 32, 28, 3],
  [plant, 36, 6, 0],
  [bin(), 37, 1, 0],
]);

export const shopRooms: RoomDef[] = [furniture, books, grocery];
