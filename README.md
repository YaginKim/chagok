# 차곡차곡

마을을 걸어 다니다 집·학교·작업장 같은 건물에 들어가, 어질러진 방의 물건을 제자리에 놓으며 정리하는 2.5D 아이소메트릭 웹게임입니다.
링크만 열면 설치 없이 PC와 태블릿 브라우저에서 플레이할 수 있습니다.

- 설계 문서: https://claude.ai/artifact/Y9EUeKheLjDi26Z3n2LNSH
- 기술: TypeScript, PixiJS 8, Vite
- 배포: itch.io 비공개(Restricted) 페이지, 비밀번호 보호 (수업용)

## 지금 할 수 있는 것

- **마을:** 방향키·WASD·화면 패드로 걷거나, 땅이나 건물을 눌러 그곳까지 걸어갑니다. 문 앞에서 A(Space)를 누르면 들어갑니다.
- **우리 집 · 침실:** 정리 퍼즐. 정리 목록 7개를 다 맞추면 별점과 보상 돈을 받습니다.
- **가구점·서점·식료품점:** 돈으로 물건을 사면 보관함에 들어가고, 방에서 꺼내 마음대로 놓을 수 있습니다.
- **가구 옮기기:** 책장·책상·침대 등도 옮길 수 있고, 위에 놓인 물건이 함께 따라옵니다. 원작에 뒷모습 그림이 있는 물건은 4방향으로 돕니다.
- **첫 화면:** 떠다니는 로고와 먼지 효과, "차곡차곡 정리하러 가기" 버튼.
- **소리:** 원작 BGM·환경음·효과음. ⚙ 설정에서 누구나 켜고 끄고 크기를 바꿀 수 있습니다.
- **관리자 페이지:** ⚙ 설정 → 🔒 관리자. 장면별 배경음악·환경음, 효과음을 고르고 음원을 올립니다. [모두에게 저장]은 GitHub 토큰(chagok 저장소, Contents 읽기·쓰기)이 있어야 하며 `config/sound.json`과 `audio/uploads/`에 저장됩니다.
- **전체 화면** 버튼(오른쪽 아래), 마을에서 **달리기**(Shift 또는 패드 버튼).
- 학교·박물관·음식점·작업장·친구 집은 아직 개발 중입니다.

## 개발

```
npm install
python scripts/extract-items.py "<원작 에셋 폴더>" <item id ...>   # public/licensed/ 채우기
powershell -File scripts/convert-audio.ps1 "<원작 에셋 폴더>"     # 원작 소리 → mp3 (vgmstream, ffmpeg 필요)
npm run dev      # http://localhost:5173
npm test         # 핵심 로직 테스트
npm run build    # dist/
```

itch.io 업로드는 butler로 합니다: `butler push dist yagin910/chagok:html5`

## 폴더 구조

```
src/
  core/      격자·면, 배치 판정, 규칙 판정, 저장 스냅샷 (화면 코드 없음)
  rooms/     방 정의 (물건 배치와 정리 규칙)
  world/     마을 지도, 마을 화면, 상점 목록, 전체 진행 상태
  render.ts  방 그리기 (깊이 정렬, 미리보기, 강조)
  input.ts   방 조작: 마우스·키보드·터치·화면 패드
  ui.ts      방 화면 UI, hud.ts 돈·상점·보관함
public/
  logo.svg   제목 로고 (제목 폰트를 외곽선으로 만든 그림)
  licensed/  원작 그림과 물건 데이터 (git 제외, 수업용 허락)
```

## 에셋 관리 규칙

- 원작 Whisper of the House의 그림·데이터는 개발사 허락에 따라 **수업용으로만** 씁니다. `public/licensed/`는 git에서 제외되고, 비공개 itch.io 페이지로만 배포합니다. 자세한 내용은 `ASSET_PERMISSION.md`.
- 원본 작업 파일(PSD, Aseprite, WAV 등)은 `art-source/`에 두고 Git LFS로 관리합니다.

## 폰트

- 제목 폰트: **210 연애시대 Bold** (Design210). 상용 폰트이고 라이선스(Adobe Fonts EULA, 저작권 표기 "All rights reserved")상 폰트 파일을 공개 저장소에 올리거나 웹에서 직접 내려받게 할 수 없습니다.
- 그래서 폰트 파일은 `fonts-local/`에만 두고 git에서 제외합니다. 저장소와 게임에는 이 폰트로 만든 제목 이미지(로고)만 넣습니다.
