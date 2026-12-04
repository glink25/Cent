// Shared by the CCB and CMB statement presets.
function bankText(value) {
    return String(value ?? "").trim();
}

function bankHeader(rows, columns, required) {
    for (const [index, row] of rows.entries()) {
        const names = row.map((cell) =>
            bankText(cell)
                .replace(/[\s\uFEFF:：]/g, "")
                .replace(/(?:（元）|\(元\))$/g, ""),
        );
        const fields = Object.fromEntries(
            Object.entries(columns).map(([key, labels]) => [
                key,
                names.findIndex((name) => labels.includes(name)),
            ]),
        );
        if (required.every((key) => fields[key] >= 0)) {
            return { index, fields };
        }
    }
}

function* bankRows(rows, { index, fields }) {
    for (let i = index + 1; i < rows.length; i++) {
        const cells = rows[i];
        const first = cells.map(bankText).find(Boolean) ?? "";
        if (
            !first ||
            /^(?:以上数据|本明细|温馨提示|说明|制表|打印|第\s*\d+\s*页|合计|总计|小计|期初余额|期末余额|记账日|交易日)/.test(
                first,
            )
        )
            continue;
        yield [
            Object.fromEntries(
                Object.entries(fields).map(([key, column]) => [
                    key,
                    cells[column],
                ]),
            ),
            i + 1,
        ];
    }
}

function bankMoney(value, row, optional = false) {
    const text = bankText(value)
        .replace(/^[¥￥]/, "")
        .replace(/−/g, "-");
    if (optional && (!text || text === "--" || text === "-")) return 0;
    if (!/^[+-]?(?:\d+|\d{1,3}(?:[,，]\d{3})+)(?:\.\d{1,4})?$/.test(text)) {
        throw new Error(`Invalid amount in bank statement row ${row}`);
    }
    const amount = Math.round(Number(text.replace(/[,，]/g, "")) * 10000);
    if (!Number.isSafeInteger(amount))
        throw new Error(`Invalid amount in bank statement row ${row}`);
    return amount;
}

function bankTime(value, clock, row, excel) {
    let text = bankText(value);
    let seconds;
    if (excel && typeof value === "number" && !/^\d{8}$/.test(text)) {
        const date = excel(value);
        if (date) {
            text = `${date.y}-${date.m}-${date.d}`;
            seconds = date.H * 3600 + date.M * 60 + date.S;
        }
    }
    const match =
        /^(\d{4})[-/]?(\d{2}|\d(?=[-/]))[-/]?(\d{1,2})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?$/.exec(
            text,
        );
    if (!match) throw new Error(`Invalid date in bank statement row ${row}`);
    const [, y, m, d, inlineClock] = match;
    const year = Number(y),
        month = Number(m),
        day = Number(d);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
        throw new Error(`Invalid date in bank statement row ${row}`);
    const time = clock ?? inlineClock;
    if (typeof time === "number" && time >= 0 && time < 1) {
        seconds = Math.round(time * 86400);
    } else if (bankText(time)) {
        const parts = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(bankText(time));
        if (
            !parts ||
            Number(parts[1]) >= 24 ||
            Number(parts[2]) >= 60 ||
            Number(parts[3] ?? 0) >= 60
        )
            throw new Error(`Invalid time in bank statement row ${row}`);
        seconds =
            Number(parts[1]) * 3600 +
            Number(parts[2]) * 60 +
            Number(parts[3] ?? 0);
    }
    return date.valueOf() + ((seconds ?? 0) - 8 * 3600) * 1000;
}

function bankCheckCurrency(currency, row) {
    if (currency && !/^(?:CNY|RMB|人民币|人民币元)$/i.test(currency))
        throw new Error(
            `Unsupported currency in bank statement row ${row}; use CNY transactions`,
        );
}

function bankMakeBills(provider) {
    const occurrences = new Map();
    return ({ time, signedAmount, id, account, details, fingerprint = [] }) => {
        const type = signedAmount > 0 ? "income" : "expense";
        const comment = [
            ...new Set(details.map(bankText).filter(Boolean)),
        ].join(" · ");
        // Hash identifying details so bank account numbers or payee data do not become IDs.
        const identity = JSON.stringify(
            id
                ? [account, id]
                : [account, time, signedAmount, comment, ...fingerprint],
        );
        let hash = 14695981039346656037n;
        for (const char of identity) {
            hash = BigInt.asUintN(
                64,
                (hash ^ BigInt(char.codePointAt(0))) * 1099511628211n,
            );
        }
        const key = hash.toString(36);
        const occurrence = id ? 1 : (occurrences.get(key) ?? 0) + 1;
        if (!id) occurrences.set(key, occurrence);
        return {
            id: `${provider}-${key}-${occurrence}`,
            creatorId: `from-${provider}`,
            type,
            time,
            amount: Math.abs(signedAmount),
            categoryId:
                type === "expense"
                    ? "other-expenses"
                    : /退款|退货/.test(comment)
                      ? "refund"
                      : "other-income",
            comment,
        };
    };
}
