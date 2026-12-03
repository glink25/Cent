# Cent 智能导入

方案定义一个 `async function transform(file, ctx)`，接收本地浏览器 `File`，返回 Cent 的 [ExportedJSON](../../apps/cent/src/ledger/type.ts)。用 `file.text()` 或 `file.arrayBuffer()` 读取内容。CSV 可用 `ctx.Papa`，电子表格可用 `ctx.XLSX`。分类参考 `ctx.DefaultCategories`。

先识别文件列名和金额单位。拒绝无法识别的表头与无效金额。保留导出中的交易编号和日期。可参考 [支付宝](../../apps/cent/src/components/data-manager/schemas/alipay.js) 与 [微信](../../apps/cent/src/components/data-manager/schemas/wechat.js)。转换在隔离 Worker 内进行，预览确认后才写入账本。每种方案首次使用时下载独立脚本和解析器，此后可使用本地缓存离线导入。

银行卡调查参考 Apache-2.0 的 [Double Entry Generator](https://github.com/deb-sig/double-entry-generator)。[建行](https://deb-sig.github.io/double-entry-generator/providers/banks/ccb/) 支持 CSV、XLS 与 XLSX。[招行](https://deb-sig.github.io/double-entry-generator/providers/banks/cmb/) 的上游导入使用 CSV，原始 PDF 可参考 [bill-file-converter](https://github.com/deb-sig/bill-file-converter)。接入前需用脱敏导出核对日期、借贷方向、退款、流水号和余额行。每家银行通过独立动态导入加载脚本。

用上游样本验证了建行 XLS 和招商银行借记卡／信用卡 CSV 可由本地解析库读取。样本分别包含 13、6、8 行原始数据，招商信用卡样本存在不同列数的行。后续需对照样本的预期交易输出验证字段映射和跳过说明行的规则，再接入 Cent。
