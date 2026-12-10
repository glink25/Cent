import { z } from "zod";
import { createTool } from "@/assistant";
import { parseSkillMetadata } from "@/assistant/parser";
import { isCancelError } from "@/components/confirm/state";
import widgetApiDoc from "@/components/widget/core/WIDGET_V2_API.md?raw";
import { openWidgetEdit } from "@/components/widget/edit-form";
import widgetSkill from "./skill.md?raw";

export const CreateWidgetTool = createTool({
    name: "createWidget",
    effect: "write",
    describe:
        "在 Widget 编辑器中预览并保存符合 Widget API 2.0 的脚本。文件顶部声明 `@widget-api 2.0`、`@name` 和实际所需的 `@permissions`，用 `export default function Main(ctx)` 返回 DSL 节点。调用前阅读 `widget` skill，使用三端兼容的 DSL 属性和值。",
    argSchema: z.object({
        code: z
            .string()
            .min(1)
            .describe(
                "Widget 源代码（ES Module 格式），默认导出返回 DSL 节点的主视图函数。",
            ),
    }),
    returnSchema: z.object({
        saved: z.boolean().describe("用户是否保存了 widget"),
        cancelled: z.boolean().describe("用户是否取消"),
    }),
    handler: async (arg: { code: string }, ctx) => {
        ctx.signal?.throwIfAborted();
        const editor = openWidgetEdit({
            id: "",
            name: "",
            createdAt: 0,
            updatedAt: 0,
            code: arg.code,
            permissions: [],
            settings: {},
        });
        const cancel = () => editor.cancel();
        ctx.signal?.addEventListener("abort", cancel, { once: true });
        try {
            await editor.promise;
            return { saved: true, cancelled: false };
        } catch (error) {
            if (!isCancelError(error)) throw error;
            return { saved: false, cancelled: true };
        } finally {
            ctx.signal?.removeEventListener("abort", cancel);
        }
    },
});

export const CreateWidgetSkill = parseSkillMetadata(
    `${widgetSkill}\n\n${widgetApiDoc}\n`,
);
