// Helpers loaded only with the built-in statement converters.
async function readStatementCsv(file, Papa) {
    const bytes = await file.arrayBuffer();
    let text;
    try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        text = new TextDecoder("gb18030").decode(bytes);
    }
    return Papa.parse(text, { delimiter: ",", skipEmptyLines: "greedy" }).data;
}

function statementRows(rows, columns) {
    for (let index = 0; index < rows.length; index++) {
        const names = rows[index].map((cell) =>
            String(cell ?? "").replace(/[\s\uFEFF：:]/g, ""),
        );
        const entries = Object.entries(columns).map(([key, labels]) => [
            key,
            names.findIndex((name) => labels.includes(name)),
        ]);
        if (
            entries.some(
                ([key, column]) =>
                    ["time", "direction", "amount", "id"].includes(key) &&
                    column < 0,
            )
        ) {
            continue;
        }
        return rows
            .slice(index + 1)
            .map((row) =>
                Object.fromEntries(
                    entries.map(([key, column]) => [key, row[column]]),
                ),
            );
    }
    throw new Error("Could not find the statement header");
}

function statementBill(row, provider, category, comment) {
    const direction = String(row.direction ?? "").trim();
    if (direction !== "收入" && direction !== "支出") return;
    const type = direction === "收入" ? "income" : "expense";
    const id = String(row.id ?? "").trim();
    if (!id || (typeof row.id === "number" && !Number.isSafeInteger(row.id))) {
        throw new Error("Invalid transaction ID in the statement");
    }
    const time =
        typeof row.time === "number"
            ? (row.time - 25569) * 86400000 - 8 * 3600000
            : Date.parse(
                  String(row.time ?? "")
                      .trim()
                      .replace(
                          /^(\d{4})[/-](\d{2})[/-](\d{2}) (\d{2}:\d{2}:\d{2})$/,
                          "$1-$2-$3T$4+08:00",
                      ),
              );
    const value = String(row.amount ?? "")
        .trim()
        .replace(/[¥￥$,，\s]/g, "");
    const amount = /^[+-]?\d+(?:\.\d+)?$/.test(value)
        ? Math.round(Number(value) * 10000)
        : NaN;
    if (!Number.isFinite(time) || !Number.isSafeInteger(amount)) {
        throw new Error("Invalid date or amount for transaction " + id);
    }
    return {
        id: `${id}-${provider}`,
        type,
        time: Math.round(time),
        categoryId:
            category ?? (type === "income" ? "other-income" : "other-expenses"),
        comment:
            comment
                .map((part) => String(part ?? "").trim())
                .filter(Boolean)
                .join(" ") +
            " " +
            provider,
        amount,
        creatorId: `from-${provider}`,
    };
}
