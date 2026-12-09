async function transform(file, { DefaultCategories }) {
    const backup = JSON.parse(await file.text());
    const tables = backup?.data?.data;
    const userRows = Array.isArray(tables)
        ? tables.find((table) => table.tableName === "users")?.rows
        : undefined;
    if (!Array.isArray(userRows)) throw new Error("Invalid Oncent backup");

    const categories = new Set(
        DefaultCategories.map((category) => category.id),
    );
    const rowsByTable = new Map(
        tables.map((table) => [String(table.tableName), table.rows]),
    );
    const items = [];
    const users = [];
    for (const user of userRows) {
        if (!user || user.id == null) continue;
        const rows = rowsByTable.get(user.me ? "bills" : String(user.id));
        if (!Array.isArray(rows) || !rows.length) continue;
        users.push({ id: user.id, name: user.name || String(user.id) });
        for (const [index, row] of rows.entries()) {
            const time = Number(row.time) * 1000;
            const amount = Number((Number(row.money) * 10000).toFixed(0));
            if (
                row.time == null ||
                row.money == null ||
                !Number.isFinite(time) ||
                !Number.isSafeInteger(amount)
            )
                throw new Error("Invalid date or amount in Oncent backup");
            const type = row.type === 1 ? "expense" : "income";
            const knownCategory = categories.has(row.categoryId);
            items.push({
                id: `oncent-${encodeURIComponent(user.id)}-${row.id == null ? `row:${index}:${time}:${amount}` : `id:${encodeURIComponent(row.id)}`}`,
                creatorId: user.id,
                type,
                time,
                amount,
                categoryId: knownCategory
                    ? row.categoryId
                    : type === "income"
                      ? "other-income"
                      : "other-expenses",
                comment:
                    knownCategory || row.categoryId == null
                        ? row.comment
                        : `${row.comment ?? ""} ${JSON.stringify({ rawCategory: row.categoryId })}`.trim(),
            });
        }
    }
    if (!items.length) throw new Error("No bills found in the Oncent backup");
    return { items, users };
}
