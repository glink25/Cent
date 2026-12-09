import type { Provider } from "@glink25/agent-core";
import { createAIProvider } from "@glink25/agent-core/providers";
import { decodeApiKey } from "@/utils/api-key";
import { getAIConfig } from "../request";

/**
 * 把用户上传的附件及序号渲染进 user 消息，
 * 故文案是 cent 专有的，作为 hook 注入给通用 provider。
 */
function formatUserAssets(assets: File[], startIndex: number): string {
    const fileList = assets
        .map((file, idx) => `(${startIndex + idx})[${file.name}]`)
        .join(", ");

    return `本次用户上传了如下文件：${fileList}。
可按序号在当前会话记录中查找文件。`;
}

/**
 * cent 侧对通用 provider 的二次浅包装：仅提供「取 AIConfig + 解密 apiKey」，
 * 协议分发 / 消息归一化 / 流式抽取全部由 chaty/providers 负责。
 */
export function createCentAIProvider(
    getConfigId?: () => string | undefined,
): Provider {
    return createAIProvider(
        (configId) => {
            const config = getAIConfig(configId ?? getConfigId?.());
            return { ...config, apiKey: decodeApiKey(config.apiKey) };
        },
        { formatUserAssets },
    );
}

export const CentAIProvider: Provider = createCentAIProvider();
