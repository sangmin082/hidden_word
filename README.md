# Veilword · 베일워드

단어 유사도를 이용해 자기 단어를 숨기고 상대의 단어를 맞히는 파티 게임입니다. 한국어와 영어를 지원합니다.
A party game about hiding a word behind similarity scores. Korean and English.

| 모드 / Mode | |
| --- | --- |
| 혼자하기 / Solo | 숨은 단어에 95% 이상 가까운 단어 찾기 / find a word 95% or closer to a secret word |
| 한 기기로 / One device | 기기를 돌려 가며 2~6명, 봇 추가 가능 / pass-and-play for 2–6, with optional bots |
| 연관도 확인 / Relatedness check | 두 단어가 얼마나 가까운지, 한 단어에 가까운 단어 보기 / score two words, or list a word's closest words |
| 온라인 방 / Online room | 방 코드로 각자 기기에서 / everyone on their own device, joined by a room code |

처음 실행하면 튜토리얼이 열립니다. / A tutorial opens on first launch.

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
| `src/Play.tsx`, `src/Solo.tsx`, `src/Relate.tsx`, `src/Online.tsx`, `src/Tutorial.tsx` | 화면 / screens |
| `src/net.ts`, `server/` | 방 코드 연결과 릴레이 서버 / room connection and relay server |
| `src/App.tsx` | 홈과 모드 전환 / home and mode switching |
| `src/i18n.ts` | 한·영 문구 / UI strings |
| `src/pools.json` | 봉투에 들어가는 명사 / nouns dealt into envelopes |
| `public/vectors/` | 압축된 단어 벡터 / compact word vectors |
| `tests/` | 테스트 / tests |
| `ios/`, `fastlane/`, `scripts/` | iOS 프로젝트와 배포 / iOS project and release |
| `tools/build_vectors.py` | 벡터 파일 생성 스크립트 / builds the vector files |

## 온라인 방 / Online rooms

방장의 기기가 게임을 진행하고, 서버는 메시지를 전달만 합니다.
The host's device runs the game; the server only relays messages.

- 기본 서버는 다른 게임들과 함께 쓰는 릴레이(`sangmin082/reverse_chess`의 `server/`)이며 **방당 2명**입니다. 봇을 더해 인원을 채울 수 있습니다.
- **3~6명**이 온라인으로 하려면 이 저장소의 `server/`를 배포하고(`render.yaml`: Render → New → Blueprint) `src/online-config.ts`의 `SERVER_URL`을 그 주소로 바꿉니다.
- The default server is the relay shared with the other games and seats **2 players per room**. For **3–6**, deploy `server/` (see `render.yaml`) and point `SERVER_URL` in `src/online-config.ts` at it.

## 유사도 / Similarity

유사도는 기기 안에서 계산되며 서버나 API 키가 필요 없습니다. [fastText](https://fasttext.cc/docs/en/crawl-vectors.html) 사전 학습 모델(CC BY-SA 3.0)의 벡터를 64차원 int8로 줄여 앱에 넣었습니다. 점수는 숨긴 단어마다 그 단어의 이웃을 기준으로 매겨서, 가장 가까운 단어 15개쯤이 95% 이상이 됩니다.

Similarity is computed on-device. Vectors come from the pretrained fastText models, reduced to 64-dimensional int8.

단어 목록은 두 부분입니다 / The vocabulary has two parts:

- 자주 쓰이는 단어(한국어 9만, 영어 6만): 조사가 붙은 형태 등 일상 표현 / frequent words, including inflected forms
- 사전 표제어 전체(한국어 약 30만, 영어 약 31만 추가): 모델이 본 적 없는 단어는 부분 문자열(subword)로 벡터를 만듭니다. 한국어는 8음절, 영어는 16자까지입니다 / every dictionary headword; unseen words get a vector from subwords

표제어 출처 / headword sources: [acidsound/korean_wordlist](https://github.com/acidsound/korean_wordlist), [dwyl/english-words](https://github.com/dwyl/english-words).

벡터를 다시 만들려면(모델 파일은 각 7GB, 메모리 약 12GB 필요) / to rebuild (7 GB model each, ~12 GB RAM):

```bash
pip install numpy gensim
python3 tools/build_vectors.py ko cc.ko.300.bin wordslist.txt 90000
python3 tools/build_vectors.py en cc.en.300.bin words_alpha.txt 60000
```

`src/pools.json`에 단어를 추가했다면 사전에 없는 단어일 때만 벡터를 다시 만들면 됩니다(테스트가 누락을 알려 줍니다).
