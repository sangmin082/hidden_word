# App Store 제출

## 자동으로 되는 것

Actions → **Store** → Run workflow를 누르면:

- `fastlane/metadata/`의 문안(이름, 부제, 설명, 키워드, 홍보 문구, URL, 카테고리, 저작권)을 한국어·영어로 올립니다.
- `fastlane/screenshots/`의 6.9" 스크린샷(1320×2868, 언어별 7장)을 올립니다.
- TestFlight의 최신 빌드를 버전에 연결하고, 심사 메모(`fastlane/metadata/review_information/notes.txt`)와 연령 등급(해당 사항 없음)을 채웁니다.
- `free`를 켜면 가격을 무료로, 판매 지역을 전체로 정합니다.

심사 제출 버튼은 누르지 않습니다.

문안을 고치려면 `fastlane/metadata/`의 파일을 고치고 다시 실행합니다.
스크린샷은 `npm run build && npx vite preview --port 4175 &` 뒤에 `node scripts/store-shots.cjs`로 다시 만듭니다.

## 웹에서 직접 해야 하는 것 (App Store Connect)

1. **가격 및 사용 가능 여부**: 무료가 아니면 가격을 정합니다(유료는 유료 앱 계약과 은행·세금 정보가 활성이어야 함).
2. **앱이 수집하는 개인정보**: "데이터를 수집하지 않음"을 고르고 게시합니다.
3. **앱 심사 정보 › 연락처**: 이름, 전화번호, 이메일(심사팀만 봄).
4. **콘텐츠 권한**: 서드파티 콘텐츠 포함 "예" → 사용 권한 있음(fastText 단어 벡터, CC BY-SA 3.0).
5. 내용을 훑어본 뒤 **심사에 추가 → 제출**.

## 값 한눈에

| 항목 | 값 |
|---|---|
| 이름 | 베일워드 / Veilword |
| 부제 | 유사도로 숨은 단어를 꿰뚫는 게임 / Guess the word by similarity |
| 번들 ID · SKU | com.veilword.game |
| 카테고리 | 게임 › 단어 / 보조: 게임 › 퍼즐 |
| 연령 등급 | 4+ |
| 지원 URL | https://github.com/sangmin082/hidden_word/blob/main/docs/SUPPORT.md |
| 개인정보 처리방침 URL | https://github.com/sangmin082/hidden_word/blob/main/docs/PRIVACY.md |
