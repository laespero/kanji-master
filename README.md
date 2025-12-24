# 획순 보기 (한자/히라가나/가타가나)

입력한 **한자/히라가나/가타가나**를 KanjiVG의 SVG 데이터를 기반으로 **획순 애니메이션(=GIF처럼)**으로 보여주는 정적 웹페이지입니다.

## 실행 방법

- **권장:** 간단한 로컬 서버로 여는 방식(브라우저 보안 정책 이슈 최소화)

```bash
cd /Users/jaminku/Desktop/kanji-project
python3 -m http.server 4173
```

그 다음 브라우저에서 `http://localhost:4173` 로 접속하세요.

- 참고: 파일 더블클릭(`file://`)로도 동작할 수 있지만, 환경에 따라 `fetch`/Worker 제한으로 실패할 수 있습니다.

## 동작 방식

- 입력한 각 문자에 대해 유니코드 코드포인트를 **5자리 16진수**로 변환한 뒤 KanjiVG raw SVG를 가져옵니다.
  - 예: `水`(U+6C34) → `06c34.svg`
  - 예: `あ`(U+3042) → `03042.svg`
- SVG의 획(`path`)들을 순서대로 `stroke-dashoffset` 애니메이션으로 그려서 획순을 재생합니다.
- 카드의 **GIF 저장** 버튼을 누르면, 현재 속도 설정을 기준으로 프레임을 생성해 GIF로 다운로드합니다.

## 라이선스/출처

- KanjiVG: CC BY-SA 3.0  
  - 저장소: `https://github.com/KanjiVG/kanjivg`


