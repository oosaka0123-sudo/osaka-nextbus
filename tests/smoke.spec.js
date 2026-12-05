const { test, expect } = require("@playwright/test");

function attachErrorCollector(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
  });
  return errors;
}

function expectNoBrowserErrors(errors) {
  expect(errors, errors.join("\n")).toEqual([]);
}

async function waitForData(page) {
  await page.goto("/");
  await expect(page.locator("#stop-select option").first()).toBeAttached();
}

async function selectDirectionByText(page, text) {
  const option = page.locator("#direction-select option", { hasText: text }).first();
  await expect(option).toBeAttached();
  const value = await option.getAttribute("value");
  await page.selectOption("#direction-select", value);
}

async function selectRoute(page, stopId, routeId, directionText) {
  await page.selectOption("#stop-select", stopId);
  await expect(page.locator(`#route-select option[value="${routeId}"]`)).toBeAttached();
  await page.selectOption("#route-select", routeId);
  await selectDirectionByText(page, directionText);
}

function hhmm(locator) {
  return expect(locator).toHaveText(/^\d{2}:\d{2}$/);
}

test("号数未選択では早く来る順5件に号数・時刻・行き先が出る", async ({ page }) => {
  const errors = attachErrorCollector(page);
  const fixedNow = new Date("2026-09-01T10:00:00+09:00").getTime();
  await page.addInitScript(({ now }) => {
    const OriginalDate = Date;
    class MockDate extends OriginalDate {
      constructor(...args) {
        super(...(args.length ? args : [now]));
      }
      static now() {
        return now;
      }
    }
    window.Date = MockDate;
  }, { now: fixedNow });

  await waitForData(page);
  await page.selectOption("#stop-select", "鶴町一丁目-3a81dc");

  await expect(page.locator("#route-select")).toHaveValue("");
  await expect(page.locator("#direction-select")).toHaveValue("");
  await expect(page.locator("#direction-select")).toBeDisabled();
  await expect(page.locator("#overview-board")).toBeVisible();
  await expect(page.locator("#overview-list .overview-item")).toHaveCount(5);

  const items = page.locator("#overview-list .overview-item");
  for (let i = 0; i < 5; i += 1) {
    const item = items.nth(i);
    await expect(item.locator(".overview-route")).not.toHaveText("");
    await expect(item.locator(".overview-time")).toHaveText(/^\d{2}:\d{2}$/);
    await expect(item.locator(".overview-destination")).not.toHaveText("");
    if (i === 0) {
      await expect(item.locator(".overview-eta")).toHaveText(/^あと \d+分\d{2}秒$/);
    } else {
      await expect(item.locator(".overview-eta")).toHaveText(/^あと \d+分$/);
    }
  }
  expectNoBrowserErrors(errors);
});

test("鶴町一丁目71号で次の3便が表示される", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-01T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(
    page,
    "鶴町一丁目-3a81dc",
    "鶴町一丁目-3a81dc__71号",
    "なんば方面"
  );

  await expect(page.locator("#overview-board")).toBeHidden();
  await expect(page.locator("#dest-0")).toHaveText("なんば");
  await hhmm(page.locator("#time-0"));
  await hhmm(page.locator("#time-1"));
  await hhmm(page.locator("#time-2"));
  await expect(page.locator("#eta-0-seconds")).toHaveText(/^\d{2}$/);
  await expect(page.locator("#eta-1")).toHaveText(/^あと \d+分$/);
  await expect(page.locator("#eta-2")).toHaveText(/^あと \d+分$/);
  await expect(page.locator("#locate-btn")).toBeInViewport();
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("extra側の鶴町一丁目91号がUIに結合される", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-20T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(
    page,
    "鶴町一丁目-3a81dc",
    "鶴町一丁目-3a81dc__91号",
    "ドーム前千代崎方面"
  );

  await expect(page.locator("#dest-0")).toHaveText("ドーム前千代崎");
  await hhmm(page.locator("#time-0"));
  await hhmm(page.locator("#time-1"));
  await hhmm(page.locator("#time-2"));
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("extra側の補正データがbaseより優先される", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await waitForData(page);

  const corrected = await page.evaluate(async () => {
    const entries = await fetch("data/timetable.json").then((response) => response.json());
    const route90 = entries.find(
      (entry) =>
        entry.routeId === "鶴町一丁目-3a81dc__90号" &&
        entry.direction === "野田阪神前方面" &&
        entry.destination === "野田阪神前"
    );
    const route80 = entries.find(
      (entry) =>
        entry.routeId === "鶴町一丁目-3a81dc__80号" &&
        entry.direction === "あべの橋方面" &&
        entry.destination === "あべの橋［天王寺駅前］"
    );
    return {
      route90Holiday: route90?.holiday ?? null,
      route80Holiday: route80?.holiday ?? null,
    };
  });

  expect(corrected.route90Holiday).toContain("14:51");
  expect(corrected.route90Holiday).not.toContain("13:51");
  expect(corrected.route80Holiday).toContain("09:51");
  expect(corrected.route80Holiday).not.toContain("10:51");
  expectNoBrowserErrors(errors);
});

test("主表示の秒カウントと24:07の翌日00:07表示を両立する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  const fixedNow = new Date("2026-08-31T23:50:40+09:00").getTime();
  await page.addInitScript(({ now }) => {
    const OriginalDate = Date;
    class MockDate extends OriginalDate {
      constructor(...args) {
        super(...(args.length ? args : [now]));
      }
      static now() {
        return now;
      }
    }
    window.Date = MockDate;
  }, { now: fixedNow });

  await waitForData(page);
  await selectRoute(
    page,
    "幸町一丁目-fe1e0f",
    "幸町一丁目-fe1e0f__71号",
    "鶴町四丁目方面"
  );

  await expect(page.locator("#time-0")).toHaveText("23:53");
  await expect(page.locator("#eta-0")).toHaveText("2");
  await expect(page.locator("#eta-0-seconds")).toHaveText("20");
  await expect(page.locator("#time-1")).toHaveText("00:07");
  await expect(page.locator("#eta-1")).toHaveText("あと 16分");
  expectNoBrowserErrors(errors);
});

test("再読み込み後は停留所だけ復元し、号数・方面は未選択に戻る", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-01T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(
    page,
    "鶴町一丁目-3a81dc",
    "鶴町一丁目-3a81dc__90号",
    "野田阪神前方面"
  );

  await expect(page.locator("#dest-0")).toHaveText("野田阪神前");
  await page.reload();

  await expect(page.locator("#stop-select")).toHaveValue("鶴町一丁目-3a81dc");
  await expect(page.locator("#route-select")).toHaveValue("");
  await expect(page.locator("#direction-select")).toHaveValue("");
  await expect(page.locator("#overview-board")).toBeVisible();
  expectNoBrowserErrors(errors);
});

test("GPS成功時は近い順10停留所に絞り込まれる", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    permissions: ["geolocation"],
    geolocation: { latitude: 34.6937, longitude: 135.5023 },
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  const errors = attachErrorCollector(page);
  await page.goto("/");

  await expect(page.locator("#nearby-label")).toBeVisible();
  await expect(page.locator("#stop-select option")).toHaveCount(10);
  const distanceLabels = await page.locator("#stop-select option").allTextContents();
  expect(distanceLabels.every((text) => /（現在地から \d+m）/.test(text))).toBe(true);
  await expect(page.locator("#route-select")).toHaveValue("");
  await expect(page.locator("#status-message")).toBeHidden();
  await expect(page.locator("#locate-btn")).toBeInViewport();
  expectNoBrowserErrors(errors);
  await context.close();
});

test("保存済み停留所があってもGPS成功時は距離付き近隣リストへ切り替え選択を維持する", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    permissions: ["geolocation"],
    geolocation: { latitude: 34.6937, longitude: 135.5023 },
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  const errors = attachErrorCollector(page);
  await page.addInitScript(() => {
    localStorage.setItem("osaka-nextbus:selection", JSON.stringify({ stopId: "鶴町一丁目-3a81dc" }));
  });
  await page.goto("/");

  await expect(page.locator("#nearby-label")).toBeVisible();
  await expect(page.locator("#stop-select option")).toHaveCount(10);
  await expect(page.locator("#stop-select")).toHaveValue("鶴町一丁目-3a81dc");
  await expect(page.locator('#stop-select option[value="鶴町一丁目-3a81dc"]')).toContainText(/現在地から \d+m/);
  expectNoBrowserErrors(errors);
  await context.close();
});

test("最寄りが準備中でも一覧に残し、時刻表が使える最寄り停留所を自動選択する", async ({ browser, baseURL }) => {
  // 西船町は Issue #202 で70号がproduction反映されpendingでなくなったため、
  // 同じ保証を維持するため近隣の未整備停留所である東船町へfixtureを移設している。
  const context = await browser.newContext({
    baseURL,
    permissions: ["geolocation"],
    geolocation: { latitude: 34.629480011339574, longitude: 135.46750335673661 },
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-13T10:00:00+09:00");
  await page.goto("/");

  await expect(page.locator('#stop-select option[value="東船町-cb470b"]')).toBeAttached();
  await expect(page.locator('#stop-select option[value="東船町-cb470b"]')).toContainText(/現在地から \d+m/);
  await expect(page.locator("#stop-select")).toHaveValue("大運橋通-b25844");
  await expect(page.locator("#overview-board")).toBeVisible();
  await expect(page.locator("#pending-message")).toBeHidden();

  await page.selectOption("#stop-select", "東船町-cb470b");
  await expect(page.locator("#stop-select")).toHaveValue("東船町-cb470b");
  await expect(page.locator("#pending-message")).toBeVisible();
  expectNoBrowserErrors(errors);
  await context.close();
});

test("GPS拒否時は全停留所から手動選択できる", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    permissions: [],
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  const errors = attachErrorCollector(page);
  await page.goto("/");

  await expect(page.locator("#status-message")).toContainText(/位置情報|現在地/);
  await expect(page.locator("#nearby-label")).toBeHidden();
  await expect(page.locator("#locate-btn")).toBeInViewport();
  const count = await page.locator("#stop-select option").count();
  expect(count).toBeGreaterThan(10);
  expectNoBrowserErrors(errors);
  await context.close();
});

test("Service Worker v59でオフラインでもextra側91号を利用できる", async ({ context, page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-20T10:00:00+09:00");
  await waitForData(page);

  const swState = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.active?.state ?? null;
  });
  expect(swState).toBe("activated");

  await page.reload();
  await expect(page.locator("#stop-select option").first()).toBeAttached();

  const cacheNames = await page.evaluate(() => caches.keys());
  expect(cacheNames).toContain("osaka-nextbus-v59");

  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#stop-select option").first()).toBeAttached();
  await selectRoute(
    page,
    "鶴町一丁目-3a81dc",
    "鶴町一丁目-3a81dc__91号",
    "ドーム前千代崎方面"
  );
  await expect(page.locator("#dest-0")).toHaveText("ドーム前千代崎");
  await hhmm(page.locator("#time-0"));
  await expect(page.locator("#eta-0-seconds")).toHaveText(/^\d{2}$/);

  await context.setOffline(false);
  expectNoBrowserErrors(errors);
});

async function freezeNow(page, iso) {
  const fixedNow = new Date(iso).getTime();
  await page.addInitScript(({ now }) => {
    const OriginalDate = Date;
    class MockDate extends OriginalDate {
      constructor(...args) {
        super(...(args.length ? args : [now]));
      }
      static now() {
        return now;
      }
    }
    window.Date = MockDate;
  }, { now: fixedNow });
}

async function installPartial71Timetable(page, { weekday, verifiedCalendars }) {
  await page.route("**/data/timetable.json", async (route) => {
    const response = await route.fetch();
    const entries = await response.json();
    const target = entries.find(
      (entry) =>
        entry.routeId === "鶴町一丁目-3a81dc__71号" &&
        entry.direction === "なんば方面"
    );
    if (!target) throw new Error("partial-calendar test target not found");
    target.weekday = weekday;
    target.saturday = [];
    target.holiday = [];
    if (verifiedCalendars === undefined) delete target.verifiedCalendars;
    else target.verifiedCalendars = verifiedCalendars;
    await route.fulfill({ response, json: entries });
  });
}

test("weekdayだけVerifiedでも平日中はVerified便を表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-01T10:00:00+09:00");
  await installPartial71Timetable(page, {
    weekday: ["10:05", "10:15", "10:25"],
    verifiedCalendars: ["weekday"],
  });

  await waitForData(page);
  await selectRoute(
    page,
    "鶴町一丁目-3a81dc",
    "鶴町一丁目-3a81dc__71号",
    "なんば方面"
  );

  await expect(page.locator("#time-0")).toHaveText("10:05");
  await expect(page.locator("#time-1")).toHaveText("10:15");
  await expect(page.locator("#time-2")).toHaveText("10:25");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("weekdayだけVerifiedなら未確認土曜は準備中で止まる", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-05T10:00:00+09:00");
  await installPartial71Timetable(page, {
    weekday: ["10:05", "10:15", "10:25"],
    verifiedCalendars: ["weekday"],
  });

  await waitForData(page);
  await selectRoute(
    page,
    "鶴町一丁目-3a81dc",
    "鶴町一丁目-3a81dc__71号",
    "なんば方面"
  );

  await expect(page.locator("#next-bus")).toBeHidden();
  await expect(page.locator("#pending-message")).toBeVisible();
  expectNoBrowserErrors(errors);
});

test("金曜終便後は未知の週末を飛ばして月曜便を表示しない", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-04T23:30:00+09:00");
  await installPartial71Timetable(page, {
    weekday: ["23:00"],
    verifiedCalendars: ["weekday"],
  });

  await waitForData(page);
  await selectRoute(
    page,
    "鶴町一丁目-3a81dc",
    "鶴町一丁目-3a81dc__71号",
    "なんば方面"
  );

  await expect(page.locator("#next-bus")).toBeHidden();
  await expect(page.locator("#pending-message")).toBeVisible();
  expectNoBrowserErrors(errors);
});

test("runtime legacy compatibility: verifiedCalendars省略のfixture entryは従来通り全曜日Verified扱い", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-05T10:00:00+09:00");
  await installPartial71Timetable(page, {
    weekday: ["10:05", "10:15", "10:25"],
    verifiedCalendars: undefined,
  });

  await page.route("**/data/timetable.json", async (route) => route.continue());
  await waitForData(page);

  const verification = await page.evaluate(() => {
    const direction = BusDataSource.getDirectionsForRoute("鶴町一丁目-3a81dc__71号")[0];
    const internal = BusDataSource._timetableByDirectionId.get(direction.id);
    return internal ? [...internal.verifiedCalendars] : [];
  });
  expect(verification.sort()).toEqual(["holiday", "saturday", "weekday"]);
  expectNoBrowserErrors(errors);
});

test("鶴町二丁目80号あべの橋方面は平日・土曜・休日で利用可能", async ({ page }) => {
  const errors = attachErrorCollector(page);

  // 1. 平日 (2026-09-01 火曜 10:00)
  await freezeNow(page, "2026-09-01T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(
    page,
    "鶴町二丁目-89573b",
    "鶴町二丁目-89573b__80号",
    "あべの橋方面"
  );
  await expect(page.locator("#time-0")).toHaveText("10:12");
  await expect(page.locator("#pending-message")).toBeHidden();

  // 2. 土曜 (2026-09-05 土曜 10:00)
  await page.reload();
  await freezeNow(page, "2026-09-05T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(
    page,
    "鶴町二丁目-89573b",
    "鶴町二丁目-89573b__80号",
    "あべの橋方面"
  );
  await expect(page.locator("#time-0")).toHaveText("10:22");
  await expect(page.locator("#pending-message")).toBeHidden();

  // 3. 休日 (2026-09-13 日曜 10:00) — 公式Bus-Vision完全Evidenceの休日ダイヤを表示
  await page.reload();
  await freezeNow(page, "2026-09-13T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(
    page,
    "鶴町二丁目-89573b",
    "鶴町二丁目-89573b__80号",
    "あべの橋方面"
  );
  await expect(page.locator("#time-0")).toHaveText("10:13");
  await expect(page.locator("#time-1")).toHaveText("10:39");
  await expect(page.locator("#time-2")).toHaveText("11:01");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("昌運橋71号なんば方面は公式平日時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-08T07:00:00+09:00");
  await waitForData(page);
  await selectRoute(page, "昌運橋-b5ace8", "昌運橋-b5ace8__71号", "なんば方面");
  await expect(page.locator("#dest-0")).toHaveText("なんば");
  await expect(page.locator("#time-0")).toHaveText("07:07");
  await expect(page.locator("#time-1")).toHaveText("07:14");
  await expect(page.locator("#time-2")).toHaveText("07:20");
  expectNoBrowserErrors(errors);
});

test("昌運橋71号鶴町四丁目方面は公式休日時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-13T07:10:00+09:00");
  await waitForData(page);
  await selectRoute(page, "昌運橋-b5ace8", "昌運橋-b5ace8__71号", "鶴町四丁目方面");
  await expect(page.locator("#dest-0")).toHaveText("鶴町四丁目");
  await expect(page.locator("#time-0")).toHaveText("07:25");
  await expect(page.locator("#time-1")).toHaveText("07:40");
  await expect(page.locator("#time-2")).toHaveText("07:56");
  expectNoBrowserErrors(errors);
});


test("鶴町四丁目71号なんば方面は公式平日時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-11T07:00:00+09:00");
  await waitForData(page);
  await selectRoute(page, "鶴町四丁目-41063c", "鶴町四丁目-41063c__71号", "なんば方面");
  await expect(page.locator("#dest-0")).toHaveText("なんば");
  await expect(page.locator("#time-0")).toHaveText("07:02");
  await expect(page.locator("#time-1")).toHaveText("07:09");
  await expect(page.locator("#time-2")).toHaveText("07:15");
  expectNoBrowserErrors(errors);
});

test("鶴町四丁目87号新千歳経由なんば方面は公式休日時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-13T07:00:00+09:00");
  await waitForData(page);
  await selectRoute(page, "鶴町四丁目-41063c", "鶴町四丁目-41063c__87号", "新千歳経由・なんば方面");
  await expect(page.locator("#dest-0")).toHaveText("なんば");
  await expect(page.locator("#time-0")).toHaveText("07:13");
  await expect(page.locator("#time-1")).toHaveText("07:52");
  await expect(page.locator("#time-2")).toHaveText("08:28");
  expectNoBrowserErrors(errors);
});

test("鶴町南公園87号なんば方面は公式平日時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-24T15:50:00+09:00");
  await waitForData(page);
  await selectRoute(page, "鶴町南公園-3c7410", "鶴町南公園-3c7410__87号", "なんば方面");
  await expect(page.locator("#dest-0")).toHaveText("なんば");
  await expect(page.locator("#time-0")).toHaveText("15:53");
  await expect(page.locator("#time-1")).toHaveText("16:13");
  await expect(page.locator("#time-2")).toHaveText("16:39");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("鶴町南公園87号なんば方面は公式土曜時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-26T15:50:00+09:00");
  await waitForData(page);
  await selectRoute(page, "鶴町南公園-3c7410", "鶴町南公園-3c7410__87号", "なんば方面");
  await expect(page.locator("#time-0")).toHaveText("15:56");
  await expect(page.locator("#time-1")).toHaveText("16:17");
  await expect(page.locator("#time-2")).toHaveText("16:40");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("鶴町南公園87号なんば方面は公式休日時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-20T15:50:00+09:00");
  await waitForData(page);
  await selectRoute(page, "鶴町南公園-3c7410", "鶴町南公園-3c7410__87号", "なんば方面");
  await expect(page.locator("#time-0")).toHaveText("16:10");
  await expect(page.locator("#time-1")).toHaveText("16:39");
  await expect(page.locator("#time-2")).toHaveText("17:11");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("鶴町南公園72号天保山方面はEvidence未整備のため準備中のまま", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-20T15:50:00+09:00");
  await waitForData(page);
  await page.selectOption("#stop-select", "鶴町南公園-3c7410");
  await expect(page.locator('#route-select option[value="鶴町南公園-3c7410__72号"]')).toBeAttached();
  await page.selectOption("#route-select", "鶴町南公園-3c7410__72号");
  await expect(page.locator("#direction-select")).toBeDisabled();
  await expect(page.locator("#pending-message")).toBeVisible();
  expectNoBrowserErrors(errors);
});

test("鶴町南公園87号は当日終バス後の翌日便を早い順へ混ぜない", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-20T19:39:00+09:00");
  await waitForData(page);
  await page.selectOption("#stop-select", "鶴町南公園-3c7410");
  await page.selectOption("#route-select", "鶴町南公園-3c7410__87号");

  const items = page.locator("#overview-list .overview-item");
  await expect(items).toHaveCount(1);
  await expect(items.first().locator(".overview-time")).toHaveText("20:34");
  await expect(page.locator("#overview-list")).not.toContainText("07:15");
  await expect(page.locator("#pending-message")).toBeHidden();
  await expect(page.locator("#no-more-today-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("鶴町南公園87号は終バス後に本日の次便なしを表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-20T20:35:00+09:00");
  await waitForData(page);
  await page.selectOption("#stop-select", "鶴町南公園-3c7410");
  await page.selectOption("#route-select", "鶴町南公園-3c7410__87号");

  await expect(page.locator("#overview-board")).toBeHidden();
  await expect(page.locator("#no-more-today-message")).toBeVisible();
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("鶴町南公園87号詳細も翌朝便を次の3便へ混ぜない", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-20T19:39:00+09:00");
  await waitForData(page);
  await selectRoute(page, "鶴町南公園-3c7410", "鶴町南公園-3c7410__87号", "なんば方面");

  await expect(page.locator("#time-0")).toHaveText("20:34");
  await expect(page.locator("#time-1")).toHaveText("--:--");
  await expect(page.locator("#time-2")).toHaveText("--:--");
  await expect(page.locator("#pending-message")).toBeHidden();
  await expect(page.locator("#no-more-today-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("地下鉄動物園前80号鶴町四丁目方面は公式平日時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-24T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(page, "地下鉄動物園前-09fcd2", "地下鉄動物園前-09fcd2__80号", "鶴町四丁目方面");
  await expect(page.locator("#dest-0")).toHaveText("鶴町四丁目");
  await expect(page.locator("#time-0")).toHaveText("10:04");
  await expect(page.locator("#time-1")).toHaveText("10:35");
  await expect(page.locator("#time-2")).toHaveText("11:10");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("地下鉄動物園前80号鶴町四丁目方面は公式土曜時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-26T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(page, "地下鉄動物園前-09fcd2", "地下鉄動物園前-09fcd2__80号", "鶴町四丁目方面");
  await expect(page.locator("#time-0")).toHaveText("10:17");
  await expect(page.locator("#time-1")).toHaveText("10:47");
  await expect(page.locator("#time-2")).toHaveText("11:17");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("地下鉄動物園前80号鶴町四丁目方面は公式休日時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-20T10:00:00+09:00");
  await waitForData(page);
  await selectRoute(page, "地下鉄動物園前-09fcd2", "地下鉄動物園前-09fcd2__80号", "鶴町四丁目方面");
  await expect(page.locator("#time-0")).toHaveText("10:01");
  await expect(page.locator("#time-1")).toHaveText("10:26");
  await expect(page.locator("#time-2")).toHaveText("10:46");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("西船町70号ドーム前千代崎方面は平日・土曜・休日で公式時刻をUI表示する", async ({ page }) => {
  const errors = attachErrorCollector(page);

  // 1. 平日 (2026-09-14 月曜 07:25)
  await freezeNow(page, "2026-09-14T07:25:00+09:00");
  await waitForData(page);
  await selectRoute(page, "西船町-429057", "西船町-429057__70号", "ドーム前千代崎方面");
  await expect(page.locator("#dest-0")).toHaveText("ドーム前千代崎");
  await expect(page.locator("#time-0")).toHaveText("07:30");
  await expect(page.locator("#time-1")).toHaveText("08:00");
  await expect(page.locator("#time-2")).toHaveText("08:21");
  await expect(page.locator("#pending-message")).toBeHidden();

  // 2. 土曜 (2026-09-19 土曜 07:05)
  await page.reload();
  await freezeNow(page, "2026-09-19T07:05:00+09:00");
  await waitForData(page);
  await selectRoute(page, "西船町-429057", "西船町-429057__70号", "ドーム前千代崎方面");
  await expect(page.locator("#time-0")).toHaveText("07:10");
  await expect(page.locator("#time-1")).toHaveText("07:25");
  await expect(page.locator("#time-2")).toHaveText("07:40");
  await expect(page.locator("#pending-message")).toBeHidden();

  // 3. 休日 (2026-09-13 日曜 06:55)
  await page.reload();
  await freezeNow(page, "2026-09-13T06:55:00+09:00");
  await waitForData(page);
  await selectRoute(page, "西船町-429057", "西船町-429057__70号", "ドーム前千代崎方面");
  await expect(page.locator("#time-0")).toHaveText("07:00");
  await expect(page.locator("#time-1")).toHaveText("07:20");
  await expect(page.locator("#time-2")).toHaveText("07:45");
  await expect(page.locator("#pending-message")).toBeHidden();
  expectNoBrowserErrors(errors);
});

test("西船町70急行はEvidence未確認のためfail closedで準備中のまま", async ({ page }) => {
  const errors = attachErrorCollector(page);
  await freezeNow(page, "2026-09-14T07:00:00+09:00");
  await waitForData(page);
  await page.selectOption("#stop-select", "西船町-429057");
  await expect(page.locator('#route-select option[value="西船町-429057__70急行"]')).toBeAttached();
  await page.selectOption("#route-select", "西船町-429057__70急行");
  await expect(page.locator("#direction-select")).toBeDisabled();
  await expect(page.locator("#pending-message")).toBeVisible();
  expectNoBrowserErrors(errors);
});
