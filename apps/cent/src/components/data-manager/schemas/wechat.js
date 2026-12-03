// Cent built-in statement converter. Shared helpers are loaded with this script.
async function transform(file, ctx) {
    const cMap = {
        餐饮: "food",
        饭: "food",
        外卖: "food",
        肯德基: "food",
        KFC: "food",
        茶: "food",
        滴滴: "taxi",
        公交: "bus",
        地铁: "subway",
        打车: "taxi",
        话费: "phone",
        电费: "electricity",
        水费: "water",
        房租: "rent",
        物业: "mgmt-fee",
        购物: "shopping",
        淘宝: "shopping",
        京东: "shopping",
        拼多多: "shopping",
        超市: "household",
        服饰: "clothing",
        鞋: "clothing",
        电影: "movies",
        旅游: "travel",
        酒: "drinks",
        娱乐: "entertainment",
        医疗: "clinic",
        药房: "pharmacy",
        学费: "tuition",
        书: "books",
        课程: "courses",
        红包: "hongbao",
        转账: "relationship",
        亲属: "family",
        礼物: "gifts",
        理财通: "balance-account",
        提现: "balance-account",
        充值: "balance-account-income",
        工资: "wage",
        退款: "refund",
        收款: "other-income",
        服务费: "fees-charges",
        手续费: "fees-charges",
        优剪: "household", // 归类为家庭服务
    };
    let data;
    if (/\.csv$/i.test(file.name)) {
        data = await readStatementCsv(file, ctx.Papa);
    } else {
        const workbook = ctx.XLSX.read(await file.arrayBuffer(), {
            type: "array",
        });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        data = ctx.XLSX.utils.sheet_to_json(worksheet, { header: 1 });
    }
    const rows = statementRows(data, {
        time: ["交易时间"],
        category: ["交易类型", "交易分类"],
        peer: ["交易对方"],
        product: ["商品", "商品说明"],
        direction: ["收/支", "收支"],
        amount: ["金额(元)", "金额（元）", "金额"],
        id: ["交易单号", "交易订单号"],
    });
    const items = rows.flatMap((row) => {
        const peer = String(row.peer ?? "");
        const category = Object.entries(cMap).find(([name]) =>
            peer.includes(name),
        )?.[1];
        return (
            statementBill(row, "wechat", category, [
                row.category,
                row.peer,
                row.product,
            ]) ?? []
        );
    });
    return { items, meta: { categories: ctx.DefaultCategories } };
}
