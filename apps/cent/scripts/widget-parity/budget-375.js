/**
 * @widget-api 2.0
 * @name 周期预算
 * @permissions billing, budget, category, collaborators, tag, storage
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
const units = { day: "天", week: "周", month: "月", year: "年" };
const dayMs = 86400000;
const limits = b => b.categoriesBudget ?? [];
const total = b => b.totalBudget + limits(b).reduce((sum, item) => sum + item.budget, 0);
const clamp = value => Math.max(0, Math.min(1, value));
const fixed = value => Number(value).toFixed(2);
const date = value => new Date(value).toLocaleDateString("zh-CN");
const startDay = value => new Date(new Date(value).setHours(0, 0, 0, 0));
const muted = label => Text(label).fontSize(12).color("theme:muted");
const errorLine = label => label && Text(label).fontSize(13).color("theme:danger");
const heading = label => Text(label).style({ fontWeight: "semibold" });
const spread = (...children) => Row(...children).justify("space-between").gap(8);
const frame = { width: "100%", paddingX: 16, paddingY: 8, borderRadius: 8, borderWidth: 1, borderColor: "theme:border" };
const action = (label, key, tap, disabled = false) => Button({ label, disabled }, Text(label).fontSize(13))
    .key(key).style({ borderWidth: 1, borderColor: "theme:border", borderRadius: 7, paddingX: 9, paddingY: 5 }).onTap(tap);
const stored = ctx => ctx.storage.budgets ?? [];
const find = (ctx, id) => stored(ctx).find(b => b.id === id);
const write = (ctx, budgets, lastId = ctx.storage.lastId ?? 0) =>
    ctx.api.setStorage({ ...ctx.storage, budgets, lastId });
const categoryName = (ctx, id) => displayCategory((ctx.data.categories ?? []).find(c => c.id === id)) ?? "原分类";

function advance(day, { unit, value }) {
    const next = new Date(day);
    if (unit === "day" || unit === "week") {
        next.setDate(next.getDate() + value * (unit === "week" ? 7 : 1));
        return next;
    }
    const date = next.getDate();
    next.setDate(1);
    next.setMonth(next.getMonth() + value * (unit === "year" ? 12 : 1));
    const last = new Date(next);
    last.setMonth(last.getMonth() + 1, 0);
    next.setDate(Math.min(date, last.getDate()));
    return next;
}

function rangesFor(b, now) {
    const end = b.end == null ? Infinity : advance(startDay(b.end), { unit: "day", value: 1 }).getTime() - 1;
    let from = startDay(b.start);
    let current = -1;
    const ranges = [];
    for (let index = 0; index <= 10000 && from.getTime() <= end; index++) {
        const until = advance(from, b.repeat);
        const range = [from.getTime(), Math.min(end, until.getTime() - 1)];
        if (!Number.isFinite(range[1]) || range[1] < range[0]) break;
        ranges.push(range);
        if (range[0] <= now && now <= range[1]) current = index;
        if (range[0] > now) break;
        from = until;
    }
    return { ranges, current };
}

function timeFor([start, end], now, home = false) {
    const elapsed = now - start;
    const duration = end - start;
    const days = home ? Math.ceil(duration / dayMs) : duration / dayMs;
    const passed = home ? Math.floor(elapsed / dayMs) : elapsed / dayMs;
    return { progress: elapsed / duration, days, left: Math.max(0, days - passed) };
}

function spending(ctx, b, range) {
    const parents = new Map((ctx.data.categories ?? []).map(c => [c.id, c.parent]));
    const joiners = new Set(b.joiners);
    const buckets = limits(b).map(c => ({ ...c, spent: 0 }));
    let spent = 0;
    for (const entry of ctx.data.billing ?? []) {
        if (entry.type !== "expense" || entry.time < range[0] || entry.time > range[1] ||
            !joiners.has(entry.creatorId)) continue;
        const tags = entry.tagIds ?? [];
        if (b.excludeTags?.some(tag => tags.includes(tag))) continue;
        if (b.onlyTags?.length && !b.onlyTags.some(tag => tags.includes(tag))) continue;
        spent += entry.amount;
        const bucket = buckets.find(c => c.id === (parents.get(entry.categoryId) || entry.categoryId));
        if (bucket) bucket.spent += entry.amount;
    }
    return { spent: spent / 10000, buckets: buckets.map(c => ({ ...c, spent: c.spent / 10000 })) };
}

function todaySpending(ctx, budget) {
    const start = startDay(ctx.now);
    return spending(ctx, budget, [start.getTime(), advance(start, { unit: "day", value: 1 }).getTime() - 1]);
}

function meter(budget, used, today, pace) {
    const usedRatio = budget ? used / budget : 0;
    const todayRatio = budget ? (today ?? 0) / budget : 0;
    const excess = budget ? Math.max(0, usedRatio - 1) : (used > 0 ? Infinity : 0);
    const layer = (key, ratio, color) => ratio > 0 && Container().key(key)
        .style({ width: `${clamp(ratio) * 100}%`, height: 8, borderRadius: 20, background: color, marginBlockStart: -8 });
    const wraps = Math.floor(excess);
    const marker = clamp(pace);
    return Column(
        Container().height(4).key("top"),
        Container().width("100%").height(8).borderRadius(20).bg("var(--color-gray-300, #d1d5dc)").key("track"),
        layer("today", usedRatio + todayRatio, "var(--color-amber-500, #fe9a00)"),
        layer("spent", usedRatio, usedRatio > pace ? "var(--color-red-700, #c10007)" : "var(--color-green-600, #00a63e)"),
        ...Array.from({ length: Math.min(wraps, 3) }, (_, i) => layer(`overflow:${i}`, 1, "color-mix(in oklab, var(--color-fuchsia-700, #a800b7) 80%, transparent)")),
        layer("overflow-end", excess - wraps, "color-mix(in oklab, var(--color-fuchsia-700, #a800b7) 80%, transparent)"),
        Row(
            marker > 0 && Container().width(`${marker * 100}%`).style({ shrink: 0 }),
            Container().width(2).height(16).bg("var(--color-slate-500, #62748e)").style({ shrink: 0 }),
        ).style({ marginBlockStart: -12, width: "100%" }),
    ).width("100%");
}

function bar(budget, used, today, time) {
    const available = budget - used;
    const small = label => Text(label).fontSize(12).height(16);
    return Column(
        meter(budget, used, today, time.progress),
        spread(
            Column(small(`已支出:${fixed(used)}`), today !== undefined && small(`今日支出:${today}`),
                small(`日均支出:${fixed(used / Math.max(1, time.days - time.left))}`)),
            Column(small(`总预算: ${budget}`),
                small(`${available > 0 ? "总剩余" : "超支"}: ${fixed(available)}`).color(available > 0 ? "inherit" : "theme:danger"),
                small(`日均剩余预算:${fixed(available / Math.max(1, time.left))}`)).align("flex-end"),
        ).align("center"),
    );
}

function categoryBars(ctx, stats, today, time) {
    return stats.buckets.map((item, index) => Column(
        Text(categoryName(ctx, item.id)), bar(item.budget, item.spent, today?.buckets[index]?.spent, time),
    ).key(item.id));
}

function card(ctx, b, range) {
    const open = () => ctx.openModal(Detail, { id: b.id }, { title: b.title });
    if (!range) return Button({ label: b.title }, Column(
        heading(b.title), muted(ctx.now < startDay(b.start) ? "预算未开始" : "预算已结束"),
    )).key(b.id).style(frame).onTap(open);
    const stats = spending(ctx, b, range);
    const today = todaySpending(ctx, b);
    const time = timeFor(range, ctx.now, true);
    const [expanded, setExpanded] = ctx.state(`expanded:${b.id}`, false);
    return Column(
        Button({ label: b.title }, Column(
            spread(heading(b.title), Text(`今日可用:${fixed((total(b) - stats.spent) / Math.max(1, time.left) - today.spent)}`).fontSize(14)),
            b.totalBudget !== 0 && bar(total(b), stats.spent, today.spent, time),
            b.totalBudget === 0 && Column(...categoryBars(ctx, stats, today, time)),
        )).key("detail").width("100%").onTap(open),
        b.totalBudget !== 0 && stats.buckets.length > 0 &&
            Button({ label: expanded ? "折叠分类预算" : "展开分类预算", expanded }, Text(expanded ? "⌄" : "⌃").fontSize(14))
                .key("expand").width("100%").height(16).style({ textAlign: "end" }).onTap(() => setExpanded(!expanded)),
        b.totalBudget !== 0 && expanded && Column(...categoryBars(ctx, stats, today, time)),
    ).key(b.id).style(frame);
}

export default function Main(ctx) {
    const budgets = stored(ctx);
    return Column(
        spread(heading("周期预算"), action("预算设置", "settings", () => ctx.openModal(Settings, {}, { title: "预算设置" }))).align("center"),
        ctx.data.billing === undefined && muted("开启 billing 权限后可计算预算进度"),
        ...budgets.filter(b => b.show !== false).map(b => card(ctx, b, rangesFor(b, ctx.now).ranges.find(r => r[0] <= ctx.now && ctx.now <= r[1]))),
        !budgets.some(b => b.show !== false) && muted("在预算设置中新增、导入或开启首页展示。"),
    ).gap(8).width("100%");
}

export function Detail(ctx) {
    const b = find(ctx, ctx.params.id);
    if (!b) return muted("这项预算已删除。");
    const { ranges, current } = rangesFor(b, ctx.now);
    const [selected, setSelected] = ctx.state("period", current >= 0 ? current : ranges.length - 1);
    const index = Math.max(0, Math.min(ranges.length - 1, selected));
    const range = ranges[index];
    if (!range) return muted("暂无预算周期。");
    const stats = spending(ctx, b, range);
    const time = timeFor(range, ctx.now);
    const isCurrent = current === index;
    const today = isCurrent ? todaySpending(ctx, b) : undefined;
    const reached = item => item.spent <= total(b) && item.buckets.every(c => c.spent <= c.budget);
    const earned = ranges.slice(0, current < 0 ? ranges.length : current)
        .filter(r => r[1] < ctx.now)
        .filter(r => reached(spending(ctx, b, r))).length;
    return Column(
        spread(muted(`已达成 ${earned} 个周期`), muted(isCurrent ? "当前周期" : reached(stats) ? "本周期达成" : "本周期未达成")),
        spread(action("上一周期", "back", () => setSelected(index - 1), index <= 0),
            action("下一周期", "next", () => setSelected(index + 1), index >= ranges.length - 1)),
        Select({ label: "预算周期", value: String(range[0]), options: ranges.slice(Math.max(0, index - 24), index + 25)
            .map((r, offset) => ({ value: String(r[0]), label: `${date(r[0])} – ${date(r[1])}${Math.max(0, index - 24) + offset === current ? " · 当前" : ""}` })),
            onChange: value => setSelected(ranges.findIndex(r => r[0] === Number(value))) }).key("period"),
        heading("总预算"), bar(total(b), stats.spent, today?.spent, time),
        ...categoryBars(ctx, stats, today, time),
    ).gap(9).padding(14);
}

export function Settings(ctx) {
    const budgets = stored(ctx);
    const existing = (ctx.data.budget ?? []).filter(b => !budgets.some(item => item.importedId === b.id));
    return Column(
        spread(action("新增预算", "add", () => ctx.openModal(Editor, {}, { title: "新增预算" })),
            existing.length > 0 && action("导入内置预算", "import", () => ctx.openModal(Import, {}, { title: "导入内置预算" }))),
        ...budgets.map((b, index) => Column(
            spread(heading(b.title), muted(`每 ${b.repeat.value} ${units[b.repeat.unit]}`)),
            muted(`${date(b.start)}${b.end ? ` – ${date(b.end)}` : " 起"} · 总预算 ${total(b)}`),
            Switch({ label: "首页展示", value: b.show !== false, onChange: show => write(ctx, budgets.map(item => item.id === b.id ? { ...item, show } : item)) }).key("visibility"),
            Row(
                action("查看", "view", () => ctx.openModal(Detail, { id: b.id }, { title: b.title })),
                action("编辑", "edit", () => ctx.openModal(Editor, { id: b.id }, { title: "编辑预算" })),
                action("上移", "up", () => {
                    const next = [...budgets];
                    [next[index - 1], next[index]] = [next[index], next[index - 1]];
                    return write(ctx, next);
                }, index === 0),
                action("删除", "delete", () => ctx.openModal(Remove, { id: b.id }, { title: "删除预算" })),
            ).gap(6).style({ wrap: true }),
        ).key(b.id).style(frame).gap(6)),
        !budgets.length && muted("暂无预算"),
    ).gap(10).padding(14);
}

export function Import(ctx) {
    const budgets = stored(ctx);
    return Column(
        muted("导入为本组件的一份独立副本。"),
        ...(ctx.data.budget ?? []).filter(b => !budgets.some(item => item.importedId === b.id)).map(b =>
            action(`导入「${b.title}」`, b.id, async () => {
                const next = (ctx.storage.lastId ?? 0) + 1;
                await write(ctx, [...budgets, { ...b, id: `budget-${next}`, importedId: b.id, show: true }], next);
                await ctx.closeModal();
            })),
    ).gap(10).padding(14);
}

export function Remove(ctx) {
    const b = find(ctx, ctx.params.id);
    if (!b) return muted("这项预算已删除。");
    return Column(Text(`删除「${b.title}」？`), action("确认删除", "confirm", async () => {
        await write(ctx, stored(ctx).filter(item => item.id !== b.id));
        await ctx.closeModal();
    })).gap(10).padding(14);
}

function initial(ctx, b) {
    return {
        title: b?.title ?? "新预算", start: b?.start ?? startDay(ctx.now).getTime(),
        end: b?.end ?? startDay(ctx.now).getTime(), hasEnd: b?.end != null,
        unit: b?.repeat.unit ?? "month", interval: String(b?.repeat.value ?? 1),
        joiners: b?.joiners.map(String) ?? (ctx.viewer.id == null ? [] : [String(ctx.viewer.id)]),
        total: String(b?.totalBudget ?? 0), categoryLimits: limits(b ?? {}).map(c => ({ id: c.id, value: String(c.budget) })),
        only: b?.onlyTags ?? [], exclude: b?.excludeTags ?? [],
    };
}

function money(value) {
    const raw = value.trim();
    return /^(?:\d+(?:\.\d{0,4})?|\.\d{1,4})$/.test(raw) && Number.isSafeInteger(Math.round(Number(raw) * 10000)) ? Number(raw) : NaN;
}

export function Editor(ctx) {
    const b = find(ctx, ctx.params.id);
    const form = ctx.form("budget", initial(ctx, b));
    const v = form.values;
    const [categoryId, setCategory] = ctx.state("category-to-add", "");
    const [error, setError] = ctx.state("error", "");
    const joiners = new Map((ctx.data.collaborators ?? []).map(user => [String(user.id), { value: String(user.id), label: user.name || String(user.id), id: user.id }]));
    if (ctx.viewer.id != null && !joiners.has(String(ctx.viewer.id))) joiners.set(String(ctx.viewer.id), { value: String(ctx.viewer.id), label: "我", id: ctx.viewer.id });
    for (const id of v.joiners) if (!joiners.has(id)) joiners.set(id, { value: id, label: id, id });
    const categories = (ctx.data.categories ?? []).filter(c => c.type === "expense");
    const tags = (ctx.data.tags ?? []).map(t => ({ value: t.id, label: t.name }));
    const categoryOptions = categories.filter(c => !v.categoryLimits.some(row => row.id === c.id)).map(c => ({ value: c.id, label: c.parent ? `${categoryName(ctx, c.parent)} / ${displayCategory(c)}` : displayCategory(c) }));
    const field = name => {
        const control = form.field(name);
        return { value: control.value, onChange: value => {
            control.onChange(value);
            if (error) setError("");
        } };
    };
    const setLimits = field("categoryLimits").onChange;
    return Column(
        Input({ label: "预算名称", ...field("title") }).key("title"),
        DateTimePicker({ label: "开始日期", ...field("start") }).key("start"),
        Switch({ label: "设定结束日期", ...field("hasEnd") }).key("has-end"),
        v.hasEnd && DateTimePicker({ label: "结束日期", ...field("end") }).key("end"),
        Input({ label: "周期长度", type: "number", ...field("interval") }).key("interval"),
        Select({ label: "周期单位", ...field("unit"), options: Object.entries(units).map(([value, label]) => ({ value, label })) }).key("unit"),
        Select({ label: "参与者", ...field("joiners"), multiple: true, options: [...joiners.values()].map(({ value, label }) => ({ value, label })) }).key("joiners"),
        Select({ label: "仅含标签", ...field("only"), multiple: true, options: tags }).key("only"),
        Select({ label: "排除标签", ...field("exclude"), multiple: true, options: tags }).key("exclude"),
        Input({ label: "通用预算金额", type: "decimal", ...field("total") }).key("total"),
        heading("分类预算"),
        ...v.categoryLimits.map(row => Column(
            Input({ label: `${categoryName(ctx, row.id)}预算`, type: "decimal", value: row.value,
                onChange: value => setLimits(v.categoryLimits.map(item => item.id === row.id ? { id: row.id, value } : item)) }).key("amount"),
            action("移除分类", "remove", () => setLimits(v.categoryLimits.filter(item => item.id !== row.id))),
        ).key(row.id).style(frame).gap(4)),
        Select({ label: "添加分类", value: categoryId, onChange: setCategory, options: categoryOptions }).key("category"),
        action("添加分类预算", "add-category", () => {
            setLimits([...v.categoryLimits, { id: categoryId, value: "0" }]);
            setCategory("");
        }, !categoryId || v.categoryLimits.some(row => row.id === categoryId)),
        errorLine(error),
        Button("保存预算").key("save").onTap(async () => {
            const interval = Number(v.interval);
            const amount = money(v.total);
            const categoriesBudget = v.categoryLimits.map(row => ({ id: row.id, budget: money(row.value) }));
            if (!v.title.trim() || v.title.trim().length > 50) return setError("请输入 1–50 字的预算名称");
            if (!Number.isFinite(v.start) || (v.hasEnd && (!Number.isFinite(v.end) || startDay(v.end) < startDay(v.start)))) return setError("请检查起止日期");
            if (!Number.isSafeInteger(interval) || interval < 1 || !Number.isFinite(advance(startDay(v.start), { unit: v.unit, value: interval }).getTime())) return setError("周期长度需要是有效正整数");
            if (!v.joiners.length) return setError("至少选择一名参与者");
            if (!Number.isFinite(amount) || categoriesBudget.some(row => !Number.isFinite(row.budget))) return setError("金额需要非负，最多四位小数");
            const next = b ? ctx.storage.lastId ?? 0 : (ctx.storage.lastId ?? 0) + 1;
            const budget = {
                id: b?.id ?? `budget-${next}`, title: v.title.trim(), start: v.start,
                ...(v.hasEnd ? { end: v.end } : {}), ...(b?.importedId ? { importedId: b.importedId } : {}),
                repeat: { unit: v.unit, value: interval }, joiners: v.joiners.map(id => joiners.get(id)?.id ?? id),
                totalBudget: amount, categoriesBudget, onlyTags: v.only, excludeTags: v.exclude, show: b?.show !== false,
            };
            await write(ctx, b ? stored(ctx).map(item => item.id === b.id ? budget : item) : [...stored(ctx), budget], next);
            await ctx.closeModal();
        }),
    ).gap(9).padding(14);
}
