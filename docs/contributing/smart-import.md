# Cent 从其它平台导入

方案定义一个 `async function transform(file, ctx)`，接收浏览器本地 `File`，返回 Cent 的 [ExportedJSON](../../apps/cent/src/ledger/type.ts)。用 `file.text()` 或 `file.arrayBuffer()` 读取内容。CSV 可用 `ctx.Papa`，电子表格可用 `ctx.XLSX`。分类参考 `ctx.DefaultCategories`。

先识别文件列名和金额单位。拒绝无法识别的表头与无效金额。保留导出中的交易编号和日期。来源包含多位用户时，请在账单的 `creatorId` 中保留原用户 ID，可用 `users: [{ id, name }]` 提供显示名。私有配置以源用户 ID 为键放入 `meta.personal`。可参考 [支付宝](../../apps/cent/src/components/data-manager/schemas/alipay.js)、[微信](../../apps/cent/src/components/data-manager/schemas/wechat.js) 和 [旧版 Oncent](../../apps/cent/src/components/data-manager/schemas/oncent.js)。

转换在隔离 Worker 内进行。Cent 备份、预设和自定义方案都使用同一个预览，多个来源用户默认全选。勾选「将这些数据放到我的名下」时，所选用户的账单、Zen 记录和私有配置归到当前用户，配置冲突以当前用户已有的值为准。同 ID 的私有配置条目保留已有版本，其他条目追加。预览确认后才写入账本。预设脚本和解析器按需加载，随后可通过本地缓存离线使用。

## 银行账单调研

| 项目 | 覆盖及在 Cent 中的用法 |
| --- | --- |
| [Double Entry Generator](https://github.com/deb-sig/double-entry-generator)（Apache-2.0，Go） | 优先参考 [建行 CSV、XLS 和 XLSX](https://deb-sig.github.io/double-entry-generator/providers/banks/ccb/)、[招行储蓄卡和信用卡 CSV](https://deb-sig.github.io/double-entry-generator/providers/banks/cmb/) 和 [工行借记卡和信用卡 CSV](https://deb-sig.github.io/double-entry-generator/providers/banks/icbc/)。可沿用 Cent 的 PapaParse 和 SheetJS，实现每家银行各自的 JS 预设。[BeanBridge](https://github.com/fatsheep2/beanBridge) 已用 WASM 在浏览器本地运行该引擎，提供了另一种接入参考。 |
| [bill-file-converter](https://github.com/deb-sig/bill-file-converter)（Apache-2.0，浏览器 TypeScript） | [适配器](https://github.com/deb-sig/bill-file-converter/tree/main/src/adapters) 包括农行借记卡、中行借记卡及信用卡、交行借记卡、招行借记卡及信用卡的 PDF，以及交行信用卡 EML。[测试样本](https://github.com/deb-sig/bill-file-converter/tree/main/tests/adapters) 提供预期 CSV，可供后续接入原始文件时对照。 |
| [Bean-Sieve](https://github.com/Xm798/bean-sieve)（Python） | [格式矩阵](https://xm798.github.io/bean-sieve/docs/providers/) 覆盖多家银行的借记卡和信用卡，可统一导出 CSV/XLSX。README 和项目元数据声明 MIT，仓库未找到独立的许可证文件，复制代码前需确认许可正文。 |
| [card-bill-assistant](https://github.com/kukushouhou/card-bill-assistant#支持的银行邮件与解析层级)（MIT，Node.js／TypeScript） | 有招行、工行、建行等信用卡的邮件正文及附件解析规则。按银行和邮件模板分别校准，部分只支持账单摘要，接入前需确认能否取得逐笔交易。 |

## 银行预设

- **建设银行账单（CSV / XLS / XLSX）**读取含「交易日期」「支出」「收入」的交易明细，按账户净流入判断收支。有交易时间时保留到秒，摘要、对方户名和交易地点计入备注，跳过统计行和零金额净额。
- **招商银行账单（转换后的 CSV）**读取 bill-file-converter 导出的借记卡或信用卡 CSV。信用卡预设按出账年月还原缺少年份的交易日期，缺少交易日时使用记账日。金额以人民币入账金额为准，跳过识别出的信用卡还款，保留退款及还款回馈金。原始 PDF 先在浏览器本地转换为 CSV。 [转换工具](https://github.com/deb-sig/bill-file-converter)
- 两个预设均以北京时间处理日期，使用人民币本位币账本。追加时按稳定的账单 ID 去重，因此分批导入同一天的交易时不会仅因时间相同而跳过。有流水号时使用流水号生成 ID，其余使用交易字段和同笔出现次数。导出缺少原始账号或流水号时，去重以文件提供的交易字段为准。

使用上游建行 XLS 及由同一份明细导出的 CSV、XLSX 验证三种格式输出相同的六笔交易。使用 Double Entry Generator 和 bill-file-converter 的借记卡与信用卡 CSV 样本验证招行的金额、收支、退款、还款、跨年日期及说明行处理。 [建行样本](https://github.com/deb-sig/double-entry-generator/tree/master/example/ccb) · [招行样本](https://github.com/deb-sig/double-entry-generator/tree/master/example/cmb) · [转换器样本](https://github.com/deb-sig/bill-file-converter/tree/main/tests/adapters)
