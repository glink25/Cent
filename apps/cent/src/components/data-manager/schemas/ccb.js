async function transform(file, { Papa, XLSX }) {
    const columns = {
        date: ["交易日期", "交易日"],
        clock: ["交易时间"],
        expense: ["支出", "支出金额", "借方金额"],
        income: ["收入", "收入金额", "贷方金额"],
        balance: ["账户余额", "余额"],
        currency: ["币种", "货币"],
        summary: ["摘要", "交易摘要"],
        peer: ["对方户名", "对方名称", "交易对方"],
        place: ["交易地点", "交易场所", "备注"],
        id: ["交易流水号", "流水号", "交易编号"],
    };
    const makeBill = bankMakeBills("ccb");
    const items = [];
    let workbook;
    let sheets;
    if (/\.csv$/i.test(file.name)) {
        sheets = [await readStatementCsv(file, Papa)];
    } else {
        workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
        sheets = workbook.SheetNames.map((name) =>
            XLSX.utils.sheet_to_json(workbook.Sheets[name], {
                header: 1,
                raw: true,
                defval: "",
            }),
        );
    }
    let found = false;
    for (const sheet of sheets) {
        const header = bankHeader(sheet, columns, [
            "date",
            "expense",
            "income",
        ]);
        if (!header) continue;
        found = true;
        const prelude = sheet.slice(0, header.index);
        const account = prelude.find((row) =>
            /^账\s*号[：:]?$/.test(bankText(row[0])),
        )?.[1];
        const currency = prelude.find((row) =>
            /^币\s*种[：:]?$/.test(bankText(row[0])),
        )?.[1];
        const excel =
            workbook &&
            ((value) =>
                XLSX.SSF.parse_date_code(value, {
                    date1904: workbook.Workbook?.WBProps?.date1904,
                }));
        for (const [row, index] of bankRows(sheet, header)) {
            const signedAmount =
                bankMoney(row.income, index, true) -
                bankMoney(row.expense, index, true);
            if (!signedAmount) continue;
            bankCheckCurrency(
                bankText(row.currency) || bankText(currency),
                index,
            );
            if (typeof row.id === "number" && !Number.isSafeInteger(row.id))
                throw new Error(
                    `Inexact transaction ID in CCB statement row ${index}`,
                );
            items.push(
                makeBill({
                    time: bankTime(
                        row.date,
                        row.clock || (row.clock === 0 ? 0 : undefined),
                        index,
                        excel,
                    ),
                    signedAmount,
                    account: bankText(account),
                    id: bankText(row.id).replace(/^'(?=\d)/, ""),
                    details: [row.summary, row.peer, row.place],
                    fingerprint: [
                        bankText(row.balance).replace(/[,，]/g, "") &&
                            bankMoney(row.balance, index, true),
                    ],
                }),
            );
        }
    }
    if (!found) throw new Error("Could not find the CCB statement header");
    return { items };
}
