import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

it("imports WeChat amounts and reports unreadable transaction rows", async () => {
    const rows = Array(17).fill([]).concat([
        ["2026-01-01", "", "商家", "", "支出", 12.34],
        ["2026-01-01", "", "商家", "", "支出", "¥12.34"],
        ["2026-01-01", "", "商家", "", "支出", 0],
        ["", "", "", "", "不计收支", ""],
    ]);
    const XLSX = {
        read: () => ({ SheetNames: ["账单"], Sheets: { 账单: rows } }),
        utils: { sheet_to_json: (sheet) => sheet },
    };
    class FileReader {
        readAsArrayBuffer() {
            this.onload({ target: { result: new ArrayBuffer(0) } });
        }
    }
    const source = readFileSync(new URL("./wechat.js", import.meta.url), "utf8");
    const transform = runInNewContext(source + "\ntransform", { XLSX, FileReader });
    const result = await transform({}, { XLSX });
    expect(result.items.map((bill) => bill.amount)).toEqual([123400, 123400, 0]);

    rows.push(["2026-01-01", "", "商家", "", "支出", ""]);
    await expect(transform({}, { XLSX })).rejects.toThrow("第 22 行的金额无效");
});
