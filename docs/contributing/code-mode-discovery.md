# Chaty Code Mode 能力发现

## Cloudflare 的两种接口

- 浏览器 SDK 的 `createBrowserCodeTool()` 仍向模型注册一个 `codemode({ code })`。它从宿主工具的 JSON Schema 生成 TypeScript 声明，放进外层工具描述。浏览器版本把宿主函数放在 `codemode.<方法>` 下。声明用于帮助模型生成 JavaScript，输入校验由宿主执行，宿主能力变化时需要重新生成描述。[浏览器集成文档](https://developers.cloudflare.com/agents/tools/codemode/browser/) · [浏览器 SDK 源码](https://github.com/cloudflare/agents/blob/main/packages/codemode/src/browser-tool.ts)
- Cloudflare 的持久化运行时则先告诉模型当前启用的连接器命名空间，再用 `codemode.search()` 返回候选路径，`codemode.describe()` 返回指定连接器或方法的类型。它还提供记录重放步骤和执行已保存代码片段的 API。Chaty 的 `ledger`、`fs` 等命名空间和按需发现接近这个版本。[持久化 Code Mode 模型接口](https://developers.cloudflare.com/agents/tools/codemode/how-it-works/#what-the-model-sees)

## 优化前的发现缺口

- 外层工具描述只有固定范例。系统提示直接列举 `ledger`、`fs` 等命名空间，可执行目录却在运行时根据工具暴露标记、写入批处理支持和会话文件存储生成。模型在首次调用前缺少当前会话的准确能力清单，也容易把沙盒误认成具有 Node.js、浏览器页面或第三方 SDK 的常规 JavaScript 环境。[会话提示与工具注册](../../packages/agent-core/src/assistant/session.ts) · [目录与绑定生成](../../packages/agent-core/src/playground/catalog.ts) · [沙盒调用分发](../../packages/agent-core/src/playground/tool.ts)
- 搜索主要依赖空白分词和子串命中。像「保存文件」「读取账单」这样的连续中文查询可能错过相关英文路径。现有 `describe()` 会保留基础字段类型和枚举，但丢失字段说明、格式、默认值和部分组合结构。例如账单区间的毫秒单位、开闭区间、空数组含义，已存在于参数定义中，却很难从生成的字段签名完整看出。Cloudflare 的转换器会保留字段说明和格式，并处理本地引用、元组及类型组合。[Chaty 目录](../../packages/agent-core/src/playground/catalog.ts) · [账单参数定义](../../packages/agent-core/src/ledger-tools.ts) · [Cloudflare 类型生成源码](https://github.com/cloudflare/agents/blob/main/packages/codemode/src/json-schema-types.ts)

## 优先改进

1. **先提供实际能力说明。** 从与执行绑定共用的目录生成外层工具描述，列出当前可用命名空间、用途和常用方法的简短签名。详细合约继续按需展开。用一段短说明写清实际可用的 JavaScript 全局、文件入口、网络代理和审批语义，并给两段交叉调用的最小示例。能力可见性由当前宿主和会话策略决定。
2. **提高发现结果的可用性。** 支持准确路径、命名空间前缀、中英文别名和驼峰拆词。零结果或路径拼错时返回同命名空间的候选。在方法文档中保留必填项、默认值、单位、分页、效果和审批条件，至少覆盖常用账单查询、汇总与文件读写。
3. **用真实模型验证。** 固定一组中文和英文任务，覆盖账单汇总、文件交付和需要确认的写入。跟踪第一次正确调用的比例、不存在的 SDK 或方法名错误、无效参数、发现轮次及提示 token 数。用同批任务比较仅按需发现与增加简短能力说明的结果。

执行层可继续使用 Chaty 现有的 iframe + Worker 和审批桥。Cloudflare 浏览器执行器的超时无法中断同步死循环，并会排除需要审批的工具。可以独立吸收它的能力声明设计，让参数校验和权限判定继续由宿主负责。[Cloudflare 执行与审批约束](https://developers.cloudflare.com/agents/tools/codemode/browser/#iframe-execution-and-security) · [Chaty 浏览器沙盒](../../packages/agent-core/src/sandbox/safe.ts)


## 已接入的能力

Chaty 现在从沙盒实际使用的目录生成模型可见的命名空间和常用签名，并根据文件存储、写入批处理和授权能力过滤入口。搜索支持中文分词、英文驼峰拆词和拼写候选。按需说明保留字段描述、关键约束、默认值与授权语义。

`conversation.search` 用模式区分查找消息、读取精确记录、读取上传文件和识别图片。上传文件供同一段脚本处理，生成文件继续由会话文件系统管理。模型通过单一的 `codemode` 外层工具使用这些能力。
