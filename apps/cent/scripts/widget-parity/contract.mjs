import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const asset = (name) => readFile(new URL(name, import.meta.url), "utf8");
export const cases = JSON.parse(await asset("cases.json"));

function nodes(node) {
    return node ? [node, ...node.children.flatMap(nodes)] : [];
}

export async function runCase(scenario, invoke) {
    const source = await asset(scenario.source);
    const data = structuredClone(scenario.data ?? {});
    if (scenario.repeatBills) {
        data.billing.push(...Array.from({ length: scenario.repeatBills }, (_, index) => ({
            id: "bill-" + index, amount: index,
        })));
    }
    let storage = scenario.storage ?? {};
    let view = "default";
    let params = {};
    const states = new Map();
    const trees = new Map();
    for (const [index, step] of scenario.steps.entries()) {
        if (step.view) {
            view = step.view;
            params = step.params ?? {};
        }
        const label = scenario.id + " step " + (index + 1);
        const input = {
            widgetId: "parity", now: 1700000000000, state: states.get(view) ?? {},
            context: { data, env: { theme: "light", language: "zh" }, settings: {}, viewer: { id: "tester" } },
            view, params, storage, mode: step.mode,
        };
        if (step.event) {
            const { key, name = "onTap", value = null, stale } = step.event;
            const id = nodes(trees.get(view)).find(node => node.key === key)?.events[name];
            assert.ok(id, label + " missing event " + key);
            input.event = { id, value };
            input.allowedEvents = stale ? [] : [id];
        }
        const calls = [];
        const host = (name, params) => {
            calls.push({ name, params });
            if (step.hostError) throw new Error(step.hostError);
            if (name === "setStorage") storage = params;
            return null;
        };
        if (step.error) {
            await assert.rejects(() => invoke(source, input, host), { message: step.error });
        } else {
            const result = await invoke(source, input, host);
            if (step.mode === "computed") {
                assert.equal(result.tags[0].id, step.computedTag, label);
            } else {
                const rendered = nodes(result.dsl);
                const labels = rendered.flatMap(node =>
                    [node.props.content, node.props.label].filter(value => typeof value === "string"),
                );
                for (const text of step.text ?? []) assert.ok(labels.includes(text), label + " missing text " + text);
                if (step.keys) assert.deepEqual(rendered.flatMap(node => node.key ?? []), step.keys, label);
                if (step.state) assert.deepEqual(result.state, step.state, label);
                trees.set(view, result.dsl);
                states.set(view, result.state);
            }
        }
        assert.deepEqual(calls, step.calls ?? [], label);
    }
}
