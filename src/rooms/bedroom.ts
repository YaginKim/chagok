import type { RuleSpec, ThingSpec } from '../core/types';
import type { Rect } from '../core/world';

export interface RoomDef {
  id: string;
  title: string;
  place: string;
  specs: ThingSpec[];
  /** spec index, x, y, z, flip, box contents */
  start: [number, number, number, number, boolean?, number[]?][];
  holes: Rect[];
  rules: RuleSpec[];
  /** moves needed for the third star */
  par: number;
}

const S = (def: string, name: string, tags: string[], extra: Partial<ThingSpec> = {}): ThingSpec => ({ def, name, tags, ...extra });

const specs: ThingSpec[] = [
  /* 0 */ S('30443', '바닥', [], { fixed: true, shell: true, frames: [0] }),
  /* 1 */ S('30441', '왼쪽 벽', ['벽'], { fixed: true, shell: true }),
  /* 2 */ S('30442', '오른쪽 벽', ['벽'], { fixed: true, shell: true }),
  /* 3 */ S('107', '침대 프레임', ['침대'], { fixed: true }),
  /* 4 */ S('11363', '매트리스', ['침대'], { fixed: true }),
  /* 5 */ S('11366', '침대 헤드보드', ['침대'], { fixed: true }),
  /* 6 */ S('61168', '협탁', ['협탁'], { fixed: true }),
  /* 7 */ S('11054', '책장', ['책장'], { fixed: true }),
  /* 8 */ S('11229', '책상', ['책상'], { fixed: true }),
  /* 9 */ S('10797', '의자', ['의자']),
  /* 10 */ S('10196', '서랍장', ['서랍장'], { fixed: true }),
  /* 11 */ S('10719', '이삿짐 상자', ['상자'], { fixed: true, box: true }),
  /* 12 */ S('10207', '진홍색 책', ['책']),
  /* 13 */ S('10208', '마른풀색 책', ['책']),
  /* 14 */ S('10209', '고동색 책', ['책']),
  /* 15 */ S('10210', '덩굴초록 책', ['책']),
  /* 16 */ S('10211', '산초록 책', ['책']),
  /* 17 */ S('10212', '흙색 책', ['책']),
  /* 18 */ S('11008', '카키색 셔츠', ['옷']),
  /* 19 */ S('11009', '하늘색 셔츠', ['옷']),
  /* 20 */ S('31298', '진회색 셔츠', ['옷']),
  /* 21 */ S('11633', '흰색 후드', ['옷']),
  /* 22 */ S('108', '베개', ['침구']),
  /* 23 */ S('109', '노란 이불', ['침구']),
  /* 24 */ S('188', '스탠드', ['공부']),
  /* 25 */ S('30491', '노트북', ['공부']),
  /* 26 */ S('10168', '연필', ['공부']),
  /* 27 */ S('61209', '탁상시계', ['탁상시계']),
  /* 28 */ S('31279', '벽시계', ['벽시계']),
  /* 29 */ S('12218', '먼지', ['먼지'], { fixed: true }),
  /* 30 */ S('12219', '먼지', ['먼지'], { fixed: true }),
  /* 31 */ S('12221', '먼지', ['먼지'], { fixed: true }),
];

export const bedroom: RoomDef = {
  id: 'home-bedroom',
  title: '침실',
  place: '우리 집',
  specs,
  start: [
    [0, 0, 0, 0],
    [1, 0, -1, 2],
    [2, -1, 0, 2],
    [5, 0, 0, 2],
    [3, 0, 1, 2],
    [4, 0, 1, 3],
    [6, 6, 0, 2],
    [7, 10, 0, 2],
    [8, 0, 14, 2],
    [9, 4, 15, 2],
    [10, 0, 20, 2],
    [11, 14, 10, 2, false, [16, 17, 21, 28]],
    // the mess
    [12, 16, 7, 2],
    [13, 2, 6, 4],
    [14, 1, 15, 5],
    [15, 22, 14, 2],
    [18, 10, 20, 2],
    [19, 3, 3, 4],
    [20, 19, 19, 2],
    [22, 8, 12, 2],
    [23, 13, 23, 2],
    [24, 18, 4, 2],
    [25, 1, 7, 4],
    [26, 9, 16, 2],
    [27, 3, 14, 5],
    [29, 12, 18, 2],
    [30, 20, 6, 2],
    [31, 6, 12, 2],
  ],
  holes: [{ x0: 3, x1: 11, y0: 22, y1: 28 }],
  par: 26,
  rules: [
    { id: 'books', kind: 'on', item: '책', target: '책장', title: '책은 책장에', feedback: '책은 책장에 꽂아 두면 찾기 쉬워요.' },
    { id: 'clothes', kind: 'on', item: '옷', target: '서랍장', title: '옷은 서랍장 위에 차곡차곡', feedback: '같은 옷끼리 차곡차곡 쌓으면 자리를 덜 차지해요.' },
    { id: 'bedding', kind: 'on', item: '침구', target: '침대', title: '베개와 이불은 침대에', feedback: '잠자리 물건은 침대에 두어야 바로 쓸 수 있어요.' },
    { id: 'study', kind: 'on', item: '공부', target: '책상', title: '공부 도구는 책상에', feedback: '공부 도구를 책상에 모으면 바로 공부를 시작할 수 있어요.' },
    { id: 'clock', kind: 'on', item: '탁상시계', target: '협탁', title: '탁상시계는 침대 옆 협탁에', feedback: '자주 보는 물건은 손이 닿는 곳에 두어요.' },
    { id: 'wallclock', kind: 'wall', item: '벽시계', title: '벽시계는 벽에', feedback: '벽시계는 잘 보이는 벽에 걸어요.' },
    { id: 'dust', kind: 'clean', title: '먼지 닦기', feedback: '먼지를 닦으니 방이 훨씬 깨끗해졌어요.' },
  ],
};
