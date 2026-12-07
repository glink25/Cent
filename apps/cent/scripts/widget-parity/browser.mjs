import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CENT_PLAYWRIGHT ?? "playwright-core");
const browser = await chromium.launch({
    executablePath: process.env.CENT_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
});
const width = Number(process.env.CENT_WIDGET_WIDTH ?? 390);
const colorScheme = process.env.CENT_WIDGET_THEME ?? "light";
const page = await browser.newPage({ locale: "zh-CN", timezoneId: "Asia/Shanghai", viewport: { width, height: 850 }, colorScheme });
const out = resolve(process.env.CENT_WIDGET_OUT ?? "/tmp/cent-widget-parity", "web-" + width + "-" + colorScheme);
await mkdir(out, { recursive: true });
const button = (name, parent = page) => parent.getByRole("button", { name, exact: true });
const dialog = () => page.getByRole("dialog").last();
const dialogButton = (name) => button(name, dialog());
const text = (name, parent = page) => parent.getByText(name, { exact: true }).first();
const visible = (target) => target.waitFor({ state: "visible" });
const screenshot = (name) => page.screenshot({ path: resolve(out, name + ".png"), animations: "disabled" });
async function close() {
    const current = dialog();
    const titleId = await current.getAttribute("aria-labelledby");
    const back = current.getByRole("button", { name: /^(关闭|返回|Close)$/i }).first();
    if (await back.count()) await back.click();
    else await page.keyboard.press("Escape");
    if (titleId) await page.locator(`[aria-labelledby="${titleId}"]:visible`).waitFor({ state: "hidden" });
}
async function install(filename, name, storagePermission) {
    await dialogButton("新增Widget").click();
    await dialog().locator("textarea").fill(await readFile(new URL(filename, import.meta.url), "utf8"));
    if (storagePermission) {
        await dialog().getByLabel("读写组件共享存储", { exact: true }).check();
    }
    await dialogButton("保存").click();
    const row = text(name, dialog()).locator("xpath=../..");
    await row.getByRole("switch").click();
    await visible(row.locator('[role="switch"][data-state="checked"]'));
}
async function snapshot(addTag = false) {
    return page.evaluate(async (seed) => {
        const { useBookStore } = await import("/src/store/book.ts");
        const { loadStorageAPI } = await import("/src/api/storage/dynamic.ts");
        const repo = useBookStore.getState().currentBookId;
        const { StorageAPI } = await loadStorageAPI();
        const meta = await StorageAPI.getMeta(repo);
        if (seed) {
            await StorageAPI.batch(repo, [{ type: "meta", metaValue: {
                ...meta, baseCurrency: "CNY", tags: [{ id: "cash", name: "现金" }, { id: "card", name: "卡" }],
            } }]);
        }
        return {
            accounts: meta.widgets?.find((widget) => widget.name === "账户余额总览")?.storage?.accounts,
            bills: await StorageAPI.getAllItems(repo),
        };
    }, addTag);
}
async function openHomeWith(filename, name, storagePermission = false) {
    await button("设置").click();
    await text("Widget设置").click();
    await install(filename, name, storagePermission);
    await close();
    await close();
}

async function verifyAccounts(baseline) {
    await openHomeWith("accounts-overview-372.js", "账户余额总览", true);
    await button("打开设置").click();
    await visible(text("账户余额总览 · 设置", dialog()));
    await visible(dialog().getByLabel("界面缩放（80%–130%）", { exact: true }));
    await screenshot("372-empty-settings");
    await dialogButton("添加账户").click();
    await dialog().getByLabel("名称", { exact: true }).fill("测试钱包");
    await dialog().getByLabel("记入标签", { exact: true }).selectOption("cash");
    await dialog().getByLabel("开账结余", { exact: true }).fill("12.34");
    await dialogButton("保存配置").click();
    await visible(text("¥12.34"));
    await visible(text("测试钱包"));
    await screenshot("372-configured-home");
    await button("账户设置").click();
    await visible(dialog().getByLabel("名称", { exact: true }));
    assert.equal(await dialog().getByLabel("名称", { exact: true }).inputValue(), "测试钱包");
    const saved = await snapshot();
    assert.deepEqual(saved.accounts.map(({ name, tagId, initial }) => ({ name, tagId, initial })), [
        { name: "测试钱包", tagId: "cash", initial: "12.34" },
    ]);
    assert.deepEqual(saved.bills, baseline.bills);
}

async function verifyHeatmap() {
    await openHomeWith("heatmap-379.js", "记账热力图");
    const days = page.getByRole("button", { name: / · 0 笔$/ });
    await visible(days.first());
    const expected = Math.max(12, Math.min(width * 0.04, 16));
    const positions = await days.evaluateAll(nodes => nodes.map(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
    }));
    assert.equal(new Set(positions.map(({ x }) => x)).size, 13);
    assert.equal(new Set(positions.map(({ y }) => y)).size, 7);
    assert.ok(positions.every(({ width, height }) => Math.abs(width - expected) < 1 && Math.abs(height - expected) < 1));
    await screenshot("379-home");
    await days.last().click();
    await visible(text("这天没有账单。", dialog()));
    await screenshot("379-day");
    await close();
    await button("查看全年").click();
    await visible(dialog().getByText(/^全年概览/));
    await screenshot("379-year");
}

async function verifyAnimated() {
    await openHomeWith("animated-image.js", "Animated WebP");
    const image = page.locator('img[src^="data:image/webp;base64,"]');
    await visible(image);
    const seen = new Set();
    for (let i = 0; i < 25 && seen.size < 2; i += 1) {
        const png = await image.screenshot();
        seen.add(png.toString("base64"));
        if (seen.size === 1) await page.waitForTimeout(73);
    }
    assert.equal(seen.size, 2, "The inline WebP must display distinct frames");
    await screenshot("378-animated-webp");
}

const cases = { "372": verifyAccounts, "379": verifyHeatmap, "378": verifyAnimated };
const selection = process.env.CENT_WIDGET_UI_CASE ?? "372";
assert.ok(cases[selection], "Unknown browser case " + selection);
try {
    await page.clock.setFixedTime(1700000000000);
    await page.goto(process.env.CENT_QA_URL ?? "http://localhost:4581", { waitUntil: "domcontentloaded" });
    await button("离线模式").click();
    await button("新建账本").click();
    await page.locator("input:visible").fill("WidgetParity");
    await button("确认").click();
    await text("offline/WidgetParity").click();
    await visible(button("设置"));
    const baseline = await snapshot(selection === "372");
    if (selection === "372") await page.reload({ waitUntil: "domcontentloaded" });
    await cases[selection](baseline);
    console.log("PASS Web Widget #" + selection + " at " + width + " CSS px, " + colorScheme);
} catch (error) {
    await screenshot("failure");
    console.error("Screenshot:", out);
    throw error;
} finally {
    await browser.close();
}
