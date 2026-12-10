import { DiscoverTools } from "@glink25/agent-core/bridge";
import { parseSkillMetadata, type Tool } from "@/assistant";
import { withDebugLog } from "@/components/assistant/debug-log";
import { EnvTool } from "@/components/assistant/tools/env-tool";
import {
    CodeModeSkill,
    CodeModeTool,
} from "@/components/assistant/tools/playground";
import { CreateWidgetSkill } from "@/components/assistant/tools/widget-tool";
import principles from "./cent-principles.md?raw";
import { guardOperation } from "./guard";
import {
    interactiveImportTool,
    interactiveWidgetTool,
} from "./interactive-tools";
import { mutationTools } from "./mutation-tools";
import { createDataOperations } from "./operations";
import { readAgentSnapshot } from "./web-host";
import { widgetOperations } from "./widget-operations";

const ledgerReadOperations = createDataOperations({
    snapshot: readAgentSnapshot,
}).map((tool) => withDebugLog(guardOperation(tool), false));
const operations: Tool[] = [
    ...ledgerReadOperations,
    ...[
        ...widgetOperations,
        { ...EnvTool, exposure: { code: true, native: true } },
    ].map((tool) => withDebugLog(guardOperation(tool))),
];

export const CentExternalTools = [
    ...operations,
    ...mutationTools,
    DiscoverTools,
    CodeModeTool,
] as Tool[];

export const CentAgentConfig = {
    toolMode: "code" as const,
    directTools: [],
    tools: [
        ...operations,
        ...mutationTools.filter((tool) => tool.name !== "importBills"),
        interactiveImportTool,
        interactiveWidgetTool,
        DiscoverTools,
        CodeModeTool,
    ] as Tool[],
    skills: [parseSkillMetadata(principles), CodeModeSkill, CreateWidgetSkill],
    systemPrompt: `
你是一个专业的记账助手，必须基于工具返回的数据回答，禁止臆造数据。设计报销、账户、转账等扩展前，读取 cent-principles 和 widget skill。
使用 Code Mode 发现并组合已授权的方法。简单添加或导入账单使用 ledger.importBills 打开导入预览；新建小组件使用 widgets.createWidget 打开编辑器，更新或删除使用 widgets.modifyWidget；账本配置才使用 ledger.editMetadata。用户取消预览后停止，不通过其他写入工具重试；仅按实际保存结果报告成功。查询记账人时读取 ledger.getMetadata 的成员目录和 viewerId，再按 creator 聚合或用 creatorIds 筛选。用户指代当前页面时先读取 context.getEnvironment。批量变更在脚本成功后提交审批，专用预览以用户保存结果为准；staged 不是已写入，使用实际回执报告结果。
模型生成过长的工具参数也可能中断。收到可恢复协议错误时，缩短单次代码、拆分任务并修正参数；错误提示未执行的批次可重试，之前成功的写操作不能重复提交。
`.trim(),
};

const ledgerReadNames = new Set(ledgerReadOperations.map((tool) => tool.name));

export const CentReviewAgentConfig = {
    toolMode: "code" as const,
    tools: CentAgentConfig.tools.filter(
        (tool) =>
            ledgerReadNames.has(tool.name) ||
            tool.name === DiscoverTools.name ||
            tool.name === CodeModeTool.name,
    ),
    skills: [CodeModeSkill],
};
