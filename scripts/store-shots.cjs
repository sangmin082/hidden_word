// App Store용 6.9" 스크린샷(1320×2868)을 fastlane/screenshots/{ko,en-US}에 만든다.
// 사용법: npm run build && npx vite preview --port 4175 &  →  node scripts/store-shots.cjs [http://localhost:4175/]
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const URL = process.argv[2] || "http://localhost:4175/";
const L = {
  ko: {
    dir: "ko", me: "민지", solo: /혼자하기/, relate: /연관도 확인/, local: /한 기기로/, check: /^확인$/, hint: /힌트 받기/,
    home: /홈/, start: /게임 시작/, give: /^제시$/, next: /^다음$/,
    guesses: ["음식", "동물", "여행", "바다", "기계"], pair: ["바다", "파도"], hints: ["자연", "사람", "도구", "장소"],
  },
  en: {
    dir: "en-US", me: "Alex", solo: /Solo/, relate: /Relatedness/, local: /One device/, check: /^Check$/, hint: /Get a hint|Hint/,
    home: /Home/, start: /Start game/, give: /^Give$/, next: /^Next$/,
    guesses: ["food", "animal", "travel", "ocean", "machine"], pair: ["ocean", "sea"], hints: ["nature", "person", "tool", "place"],
  },
};

(async () => {
  const browser = await chromium.launch();
  for (const lang of Object.keys(L)) {
    const t = L[lang];
    const out = path.join(__dirname, "..", "fastlane", "screenshots", t.dir);
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, locale: lang });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => { throw e; });
    await p.addInitScript((l) => { localStorage.getItem("lang") || localStorage.setItem("lang", l); }, lang);
    // 실제 기기의 상태 표시줄 자리만큼 위를 띄운다
    const pad = () => p.addStyleTag({ content: ".screen { padding-top: 66px !important; }" });
    let n = 0;
    const shot = async () => { await p.waitForTimeout(900); await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: path.join(out, `${String(++n).padStart(2, "0")}.png`) }); };

    // 1. 튜토리얼 둘째 장 → 건너뛰고 홈
    await p.goto(URL); await pad();
    await p.getByRole("button", { name: t.next }).click();
    const tutorial = path.join(out, "tutorial.png");
    await p.waitForTimeout(900); await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: tutorial });
    await p.evaluate(() => localStorage.setItem("veilword-tutorial-seen", "1"));
    await p.reload(); await pad();
    await shot(); // 01 홈

    // 2. 혼자하기
    await p.getByRole("button", { name: t.solo }).click(); await p.waitForSelector("form input", { timeout: 15000 }).catch(async (e) => { await p.screenshot({ path: "/tmp/claude-0/s/745148774534/scratchpad/fail.png" }); console.log(await p.locator("body").innerText()); throw e; });
    for (const w of t.guesses) { await p.locator("form input").fill(w); await p.getByRole("button", { name: t.check }).click(); }
    for (let i = 0; i < 3; i++) await p.getByRole("button", { name: t.hint }).click();
    await shot(); // 02
    await p.getByRole("button", { name: t.home }).click();

    // 3. 연관도 확인
    await p.getByRole("button", { name: t.relate }).click();
    await p.locator("input").nth(0).fill(t.pair[0]); await p.locator("input").nth(1).fill(t.pair[1]);
    await p.getByRole("button", { name: t.check }).click(); await p.waitForSelector(".big-number");
    await shot(); // 03
    await p.getByRole("button", { name: t.home }).click();

    // 4~6. 봇 둘과 한 판: 봉투, 내 힌트 차례, 추리 차례
    await p.getByRole("button", { name: t.local }).click();
    await p.locator(".kind").nth(1).click(); // 둘째 자리도 봇으로
    await p.locator(".card input[maxlength]").first().fill(t.me);
    await p.getByRole("button", { name: t.start }).click();
    const got = { env: false, hint: false, guess: false };
    for (let i = 0; i < 400 && !(got.env && got.hint && got.guess); i++) {
      await p.waitForTimeout(200);
      if (await p.locator(".pass").count()) { await p.locator(".pass .btn").click(); continue; }
      if (await p.locator(".envelope:not([disabled])").count() && !(await p.locator(".waiting").count())) {
        if (!got.env) { got.env = true; await shot(); }
        await p.locator(".envelope:not([disabled])").first().click(); continue;
      }
      if (await p.locator(".waiting").count()) continue;
      if (await p.locator(".word.pick").count()) { await p.locator(".word.pick:not([disabled])").first().click(); continue; }
      if (await p.locator(".peek").count()) {
        for (const w of t.hints) { await p.locator("form input").fill(w); await p.getByRole("button", { name: t.give }).click(); await p.waitForTimeout(300); }
        if (!got.hint) { got.hint = true; await shot(); }
        await p.locator(".btn").filter({ hasText: /끝내기|Finish/ }).click(); continue;
      }
      if (await p.locator("form input").count()) {
        if (!got.guess) { got.guess = true; await shot(); }
        await p.locator("form input").first().fill(t.guesses[0]); await p.locator("form .btn").last().click(); continue;
      }
      const b = p.locator(".btn.primary"); if (await b.count()) await b.first().click();
    }
    fs.renameSync(tutorial, path.join(out, `${String(++n).padStart(2, "0")}.png`));
    console.log(lang, fs.readdirSync(out).join(" "), JSON.stringify(got));
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
