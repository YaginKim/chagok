# 차곡차곡

집·학교·작업장의 어질러진 공간을 물건을 제자리에 놓으며 정리하는 2.5D 아이소메트릭 퍼즐 웹게임입니다.
링크만 열면 설치 없이 PC와 태블릿 브라우저에서 플레이할 수 있습니다.

- 설계 문서: https://claude.ai/artifact/Y9EUeKheLjDi26Z3n2LNSH
- 기술: TypeScript, PixiJS, Vite (예정)
- 배포: GitHub Pages

## 폴더 구조 (예정)

```
src/
  core/      격자·면, 배치 판정, 규칙 판정, 조작 기록 (화면 코드 없음)
  render/    PixiJS 그리기, 깊이 정렬, 카메라
  input/     마우스·키보드, 터치, 가상 패드 → 동작
  ui/        HTML 패널 (규칙 목록, 힌트, 보관함, 설정)
  save/      IndexedDB 저장·불러오기
data/
  items/     물건 정의 JSON
  rooms/     방 정의 JSON (배치와 규칙 포함)
public/assets/
  rooms/<방 id>/   게임에 쓰는 WebP 스프라이트 시트 (일반 git)
art-source/        원본 그림·사운드 (Git LFS)
```

## 에셋 관리 규칙

- 브라우저가 불러오는 에셋(`public/assets/`)은 일반 git으로 올립니다. GitHub Pages는 LFS 파일을 실제 파일로 내보내지 않기 때문입니다.
- 원본 작업 파일(PSD, Aseprite, WAV 등)은 `art-source/`에 두고 Git LFS로 관리합니다.

## 폰트

- 제목 폰트: **210 연애시대 Bold** (Design210). 상용 폰트이고 라이선스(Adobe Fonts EULA, 저작권 표기 "All rights reserved")상 폰트 파일을 공개 저장소에 올리거나 웹에서 직접 내려받게 할 수 없습니다.
- 그래서 폰트 파일은 `fonts-local/`에만 두고 git에서 제외합니다. 저장소와 게임에는 이 폰트로 만든 제목 이미지(로고)만 넣습니다.
