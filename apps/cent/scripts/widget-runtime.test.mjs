import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { executeWidget } from "../src/components/widget/core/runtime.js";
import { cases, runCase } from "./widget-parity/contract.mjs";

const inject = await readFile(new URL("../src/components/widget/core/global-inject.js", import.meta.url), "utf8");

const selection = process.env.CENT_WIDGET_CASE;
const selected = selection ? cases.filter(({ id }) => id === selection) : cases;
if (!selected.length) throw Error("Unknown widget case " + selection);

for (const scenario of selected) {
    test(scenario.id, () => runCase(scenario, async (source, input, host) => {
        globalThis.__CALL_HOST__ = async (name, params) => host(name, params);
        try {
            const module = await import("data:text/javascript;base64," + Buffer.from(inject + "\n" + source).toString("base64"));
            return await executeWidget(module, input);
        } finally {
            delete globalThis.__CALL_HOST__;
        }
    }));
}
