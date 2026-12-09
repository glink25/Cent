import { createCodeModeTool } from "@glink25/agent-core/playground";
import { createChangeBatch } from "@/agent/changes";

export const CodeModeTool = createCodeModeTool(createChangeBatch);
