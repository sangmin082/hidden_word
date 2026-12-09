# Veilword · 베일워드

단어 유사도를 이용해 자기 단어를 숨기고 상대의 단어를 맞히는 2~6인용 패스 앤 플레이 파티 게임입니다. 봇을 섞어 혼자서도 할 수 있고, 한국어와 영어를 지원합니다.
A pass-and-play party game for 2–6 players about hiding a word behind similarity scores. Add bots to play solo. Korean and English.

## 실행 / Run

```bash
npm install
npm run dev        # 브라우저에서 개발 / develop in the browser
npm test           # 규칙·유사도·봇 테스트 / rules, similarity and bot tests
npm run build      # dist/ 에 빌드 / production build
```

## iOS 빌드와 배포 / iOS build and release

맥 없이 GitHub Actions로 빌드합니다. 자세한 내용은 [docs/RELEASE.md](docs/RELEASE.md).
Built on GitHub Actions, no Mac needed; see [docs/RELEASE.md](docs/RELEASE.md).

- `iOS` 워크플로: 푸시마다 테스트, 웹 빌드, 서명 없는 앱 빌드
- `TestFlight` 워크플로: Actions 탭에서 Run workflow 또는 `v*` 태그 푸시

웹 빌드는 [Capacitor](https://capacitorjs.com)로 감싸며, iOS 프로젝트는 `ios/`에 있습니다. 맥에서 직접 열려면 `npm run ios`.

## 구조 / Layout

| 경로 | 내용 |
| --- | --- |
| `src/game.ts` | 게임 규칙 (순수 함수) / game rules as pure functions |
| `src/sim.ts` | 유사도 엔진 / similarity engine |
| `src/bot.ts` | 봇 / computer players |
| `src/App.tsx` | 화면 / screens |
| `src/i18n.ts` | 한·영 문구 / UI strings |
| `src/pools.json` | 봉투에 들어가는 명사 / nouns dealt into envelopes |
| `public/vectors/` | 압축된 단어 벡터 / compact word vectors |
| `tests/` | 테스트 / tests |
| `ios/`, `fastlane/`, `scripts/` | iOS 프로젝트와 배포 / iOS project and release |
| `tools/build_vectors.py` | 벡터 파일 생성 스크립트 / builds the vector files |

## 유사도 / Similarity

유사도는 기기 안에서 계산되며 서버나 API 키가 필요 없습니다. [fastText](https://fasttext.cc/docs/en/crawl-vectors.html) 사전 학습 벡터(CC BY-SA 3.0)에서 자주 쓰이는 단어(한국어 9만, 영어 6만)를 골라 100차원 int8로 줄였고, 코사인 유사도를 0~100% 점수로 바꿔 보여 줍니다.

벡터를 다시 만들려면 / to rebuild the vectors:

```bash
pip install numpy
python3 tools/build_vectors.py ko cc.ko.300.vec 90000
python3 tools/build_vectors.py en cc.en.300.vec 60000
```

`src/pools.json`에 단어를 추가했다면 벡터도 다시 만들어야 합니다(스크립트가 누락된 단어를 알려 줍니다).
