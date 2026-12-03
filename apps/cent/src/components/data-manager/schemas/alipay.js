// Cent built-in statement converter. Shared helpers are loaded with this script.
async function transform(file, ctx) {
    const categoryMap = {
        餐饮美食: "food",
        交通出行: "transport",
        购物消费: "shopping",
        生活服务: "housing", // 包含水费电费等
        休闲娱乐: "entertainment",
        医疗健康: "medical",
        教育培训: "education",
        社交人情: "relationship",
        爱心公益: "charity", // 支出-其他
        投资理财: null, // 不纳入日常记账，或者归入不计收支
        转账: null, // 不纳入日常记账
        退款: "refund", // 收入-其他
        其他: "other-expenses",
        AA收款: "other-expenses",
    };
    const rows = statementRows(await readStatementCsv(file, ctx.Papa), {
        time: ["交易时间"],
        category: ["交易分类", "交易类型"],
        peer: ["交易对方"],
        product: ["商品说明", "商品名称"],
        direction: ["收/支", "收支"],
        amount: ["金额", "金额(元)", "金额（元）"],
        id: ["交易订单号", "交易号"],
        note: ["备注"],
    });
    const items = rows.flatMap(
        (row) =>
            statementBill(
                row,
                "alipay",
                categoryMap[String(row.category ?? "").trim()],
                [row.peer, row.product, row.category, row.note],
            ) ?? [],
    );
    return { items, meta: { categories: ctx.DefaultCategories } };
}
