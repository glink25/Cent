export const promptText = `为 Cent 的「从其它平台导入」编写 JavaScript 转换方案。先读仓库的导入契约：
https://github.com/glink25/oncent-next/blob/main/docs/contributing/smart-import.md

再按需查看文档链接中的 ExportedJSON 类型和支付宝、微信示例。检查我上传文件的列名和格式，输出一段可直接粘贴的 JavaScript，只定义 async function transform(file, ctx)，返回 { items, meta }。如果来源包含多位用户，请将原用户 ID 写入账单的 creatorId，可用 users 提供对应显示名。如果无法访问仓库，请向我索取相关接口或示例片段。不要联网解析或传输账单内容。`;
