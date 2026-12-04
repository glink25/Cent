import type { SkillInput, Tool } from "../../../assistant";
import { CodeModeSkill, CodeModeTool } from "./playground";
import { ShellAIProvider } from "./provider";

export const AiChatConfig = {
    tools: [CodeModeTool] as Tool[],
    skills: [CodeModeSkill] as SkillInput[],
    provider: ShellAIProvider,
    configs: [],
    presetPrompts: [],
    theme: "system" as const,
};
