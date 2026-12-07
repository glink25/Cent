/**
 * @widget-api 2.0
 * @name 记账热力图
 * @permissions billing, category
 */
const defaultCategories = {
    "Food": "餐饮", "breakfast": "早餐", "launch": "午餐", "dinner": "晚餐", "snack": "零食",
    "treat": "请客", "Transport": "交通", "taxi": "出租", "subway": "地铁", "bus": "公交",
    "parking": "停车", "gas-up": "加油", "airplane": "飞机", "Shopping": "购物", "household": "居家",
    "electronics": "数码", "credits": "充值", "baby-and-mom": "母婴", "accessories": "配饰", "clothing": "着装",
    "pets": "宠物", "office": "办公", "renovation": "装修", "Housing": "居住", "phone": "话费",
    "electricity": "电费", "water": "水费", "mgmt-fee": "物业费", "rent": "房租", "mortgage": "房贷",
    "cleaning": "家政", "Entertainment": "娱乐", "travel": "旅行", "movies": "电影", "fitness": "健身",
    "wellness": "放松", "drinks": "酒吧", "shows": "演出", "Medical": "医疗", "clinic": "医院",
    "pharmacy": "药品", "supplements": "保健", "Education": "教育", "tuition": "学费", "books": "书籍",
    "courses": "培训", "social": "人情", "family": "长辈", "gifts": "礼物", "loan": "借出",
    "hongbao": "红包", "Other": "其他", "fees-and-charges": "罚款", "charity": "慈善", "reconciliation": "平账",
    "Wage": "工资", "Part Time": "兼职", "Lean": "借贷", "Refund": "退款", "Drawback": "退税",
};
const displayCategory = category => category && (category.customName || defaultCategories[category.name] || category.name);
const daySize = "clamp(12px, 4vw, 16px)";
const yearDaySize = "clamp(3px, 1vw, 8px)";
const tones = ["theme:surface", "#9bd79e", "#58b66c", "#2e8b52", "#176342"];
const muted = label => Text(label).fontSize(12).color("theme:muted");
const bold = label => Text(label).style({ fontWeight: "semibold" });
const frame = { padding: 12, borderWidth: 1, borderColor: "theme:border", borderRadius: 10, width: "100%" };
const action = (label, key, tap, disabled = false) => Button({ label, disabled }, Text(label).fontSize(12))
    .key(key).style({ borderWidth: 1, borderColor: "theme:border", borderRadius: 7, paddingX: 7, paddingY: 4 }).onTap(tap);
const date = (time, year = false) => new Date(time).toLocaleDateString("zh-CN", { ...(year ? { year: "numeric" } : {}), month: "short", day: "numeric" });
const toDay = time => new Date(time).setHours(0, 0, 0, 0);
const move = (time, days) => {
    const day = new Date(time);
    return day.setDate(day.getDate() + days);
};
const monday = time => move(toDay(time), -((new Date(time).getDay() + 6) % 7));

function indexBills(ctx) {
    const index = new Map();
    for (const bill of ctx.data.billing ?? []) {
        const timestamp = toDay(bill.time);
        if (!index.has(timestamp)) index.set(timestamp, []);
        index.get(timestamp).push(bill);
    }
    return index;
}
function level(count) {
    return count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
}
function map(ctx, weeks, history, index) {
    const today = toDay(ctx.now);
    const start = move(monday(today), -(weeks - 1 + history * weeks) * 7);
    const end = Math.min(today, move(start, weeks * 7 - 1));
    let active = 0;
    let records = 0;
    const columns = [];
    for (let i = 0; i < weeks; i++) {
        const week = move(start, i * 7);
        const cells = [];
        for (let row = 0; row < 7; row++) {
            const time = move(week, row);
            if (time > today) {
                cells.push(Container().height(daySize).key(String(time)));
                continue;
            }
            const count = index.get(time)?.length ?? 0;
            active += Number(count > 0);
            records += count;
            const cell = Container().width(daySize).height(daySize).bg(tones[level(count)])
                .style({ borderRadius: 2, borderWidth: count === 0 ? 1 : 0, borderColor: "theme:border" });
            cells.push(Button({ label: `${date(time, true)} · ${count} 笔` }, cell)
                .key(String(time)).style({ width: daySize, height: daySize })
                .onTap(() => ctx.openModal(Day, { time }, { title: date(time, true) })));
        }
        columns.push(Column(...cells).gap(3).width(daySize).key(String(week)).style({ shrink: 0 }));
    }
    return Column(
        muted(`${date(start, true)} – ${date(end, true)} · ${active} 天有记录，${records} 笔`),
        Row(
            Column(...["一","二","三","四","五","六","日"].map(label => Text(label).fontSize(8).color("theme:muted").height(daySize))).width(10).gap(3),
            ...columns,
        ).gap(3).width("100%"),
        Row(muted("少"), ...tones.map((tone, index) => Container().key(String(index)).width(10).height(10).bg(tone).borderRadius(2)), muted("多")).gap(4).align("center").justify("flex-end"),
    ).gap(8);
}

export default function Main(ctx) {
    return Column(
        Row(bold("记账热力图"), action("查看全年", "year", () => ctx.openModal(Year, {}, { title: "记账热力图" })))
            .justify("space-between").align("center"),
        map(ctx, 13, 0, indexBills(ctx)),
    ).gap(8).style(frame);
}

function yearOverview(ctx, index) {
    const today = toDay(ctx.now);
    const start = move(monday(today), -51 * 7);
    const columns = [];
    for (let i = 0; i < 52; i++) {
        const week = move(start, i * 7);
        const cells = [];
        for (let j = 0; j < 7; j++) {
            const time = move(week, j);
            cells.push(Container().height(yearDaySize).width(yearDaySize).key(String(time)).borderRadius(1)
                .bg(time <= today ? tones[level(index.get(time)?.length ?? 0)] : "transparent"));
        }
        columns.push(Column(...cells).gap(2).key(String(week)).style({ shrink: 0 }));
    }
    return Column(
        muted(`全年概览 · ${date(start, true)} – ${date(today, true)}`),
        Row(...columns).gap(2).width("100%"),
    ).gap(5);
}

export function Year(ctx) {
    const [page, setPage] = ctx.state("quarter", 0);
    const bills = indexBills(ctx);
    return Column(
        yearOverview(ctx, bills),
        Row(action("更早 13 周", "older", () => setPage(page + 1), page === 3),
            muted(`第 ${page + 1} / 4 段`),
            action("更近 13 周", "newer", () => setPage(page - 1), page === 0)).justify("space-between").align("center"),
        map(ctx, 13, page, bills),
    ).gap(10).padding(14);
}

export function Day(ctx) {
    const rows = (indexBills(ctx).get(ctx.params.time) ?? []).sort((a, b) => b.time - a.time);
    const [page, setPage] = ctx.state("page", 0);
    const last = Math.max(0, Math.ceil(rows.length / 20) - 1);
    const current = Math.min(page, last);
    const categories = new Map((ctx.data.categories ?? []).map(c => [c.id, displayCategory(c)]));
    return Column(
        bold(`${rows.length} 笔账单`),
        ...rows.slice(current * 20, current * 20 + 20).map(b => Row(
            Text(b.comment?.trim() || categories.get(b.categoryId) || "账单").fontSize(13),
            muted(`${b.type === "income" ? "+" : "−"}${((b.currency?.amount ?? b.amount) / 10000).toFixed(2)}`).style({ shrink: 0 }),
        ).key(b.id).justify("space-between").gap(8)),
        !rows.length && muted("这天没有账单。"),
        last > 0 && Row(action("上一页", "prev", () => setPage(current - 1), current === 0),
            action("下一页", "next", () => setPage(current + 1), current === last)).gap(8),
    ).gap(8).padding(14);
}
