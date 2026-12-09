async function transform(file, { Papa }) {
    const rows = await readStatementCsv(file, Papa);
    const debit = bankHeader(
        rows,
        {
            date: ["记账日期"],
            currency: ["货币", "币种"],
            amount: ["交易金额"],
            summary: ["交易摘要"],
            peer: ["对手信息"],
            note: ["客户摘要"],
            balance: ["联机余额"],
        },
        ["date", "currency", "amount"],
    );
    const credit = bankHeader(
        rows,
        {
            date: ["交易日"],
            posted: ["记账日"],
            amount: ["人民币金额"],
            summary: ["交易摘要"],
            card: ["卡号末四位"],
            original: ["交易地金额"],
        },
        ["date", "posted", "amount", "summary"],
    );
    const header = debit ?? credit;
    if (!header)
        throw new Error("Could not find the converted CMB statement header");
    const period =
        credit &&
        rows
            .slice(0, credit.index)
            .flat()
            .map(bankText)
            .map((cell) =>
                /招商银行信用卡对账单.*?(\d{4})年\s*(1[0-2]|0?[1-9])月/.exec(
                    cell,
                ),
            )
            .find(Boolean);
    const makeBill = bankMakeBills(debit ? "cmb-debit" : "cmb-credit");
    const items = [];
    for (const [row, index] of bankRows(rows, header)) {
        const signedAmount = bankMoney(row.amount, index) * (debit ? 1 : -1);
        if (
            !signedAmount ||
            (!debit &&
                signedAmount > 0 &&
                /还款(?:入账|成功)?$/.test(bankText(row.summary)))
        )
            continue;
        if (debit) bankCheckCurrency(bankText(row.currency), index);
        const date = bankText(row.date) || bankText(row.posted);
        const monthDay = !debit && /^(\d{1,2})[/-](\d{1,2})$/.exec(date);
        let resolvedDate = date;
        if (monthDay) {
            if (!period)
                throw new Error(
                    "Missing CMB credit card billing year and month",
                );
            const month = Number(monthDay[1]);
            const postedMonth = /^([01]?\d)\/\d{1,2}$/.exec(
                bankText(row.posted),
            )?.[1];
            let year = Number(period[1]);
            if (Number(postedMonth ?? month) > Number(period[2])) year--;
            if (postedMonth && month > Number(postedMonth)) year--;
            resolvedDate = `${year}-${monthDay[1].padStart(2, "0")}-${monthDay[2].padStart(2, "0")}`;
        }
        items.push(
            makeBill({
                time: bankTime(resolvedDate, undefined, index),
                signedAmount,
                account: bankText(row.card),
                details: [row.summary, row.peer, row.note],
                fingerprint: debit
                    ? [bankText(row.balance)]
                    : [bankText(row.original)],
            }),
        );
    }
    return { items };
}
