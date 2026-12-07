/**
 * @widget-api 2.0
 * @name 报销夹
 * @permissions billing, category, currency, storage, edit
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
const muted = label => Text(label).fontSize(12).color("theme:muted");
const strong = label => Text(label).style({ fontWeight: "semibold" });
const alert = label => label && Text(label).fontSize(13).color("theme:danger");
const panel = { width: "100%", borderWidth: 1, borderColor: "theme:border", borderRadius: 10, paddingX: 12, paddingY: 8 };
const spread = (...children) => Row(...children).justify("space-between").gap(8);
const action = (label, key, tap, disabled = false) => Button({ label, disabled }, Text(label).fontSize(13))
    .key(key).style({ ...panel, width: "auto", paddingY: 5, shrink: 0 }).onTap(tap);
const bills = ctx => ctx.data.billing ?? [];
const claims = ctx => ctx.storage.claims ?? [];
const getClaim = ctx => claims(ctx).find(claim => claim.id === ctx.params.id);
const fx = ctx => ctx.data.currencies?.base ?? "CNY";
const money = (value, currency) => `${(value / 10000).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ${currency}`;
const date = time => new Date(time).toLocaleDateString("zh-CN");
const privateKey = ctx => `wc-${ctx.widgetId}`;
const paymentClaim = (ctx, b) => b.extra?.widgetId === ctx.widgetId ? b.extra?.[privateKey(ctx)]?.claimId : undefined;
const billBase = (ctx, b) => b.currency?.base ?? fx(ctx);
const findCategory = (ctx, b) => displayCategory((ctx.data.categories ?? []).find(c => c.id === b.categoryId));
const describe = (ctx, b) => b.comment?.trim() || findCategory(ctx, b) || (b.type === "expense" ? "支出账单" : "收入账单");
const billLabel = (ctx, b) => `${date(b.time)} · ${describe(ctx, b).slice(0, 44)} · ${money(b.amount, billBase(ctx, b))}`;
const update = (ctx, claim) => ctx.api.setStorage({ ...ctx.storage, claims: claims(ctx).map(c => c.id === claim.id ? claim : c) });

function reconcile(ctx, claim) {
    const indexed = new Map(bills(ctx).map(b => [b.id, b]));
    const expenses = claim.billIds.map(id => indexed.get(id)).filter(b => b?.type === "expense" && billBase(ctx, b) === claim.currency);
    const expenseAmount = expenses.reduce((sum, b) => sum + b.amount, 0);
    const due = claim.target ?? expenseAmount;
    const paymentIds = new Set(claim.paymentIds ?? []);
    const payments = [...indexed.values()].filter(b =>
        b.type === "income" && billBase(ctx, b) === claim.currency &&
        (paymentClaim(ctx, b) === claim.id || paymentIds.has(b.id)));
    const received = payments.reduce((sum, b) => sum + b.amount, 0);
    const status = received > 0 ? (received >= due ? "已收齐" : "部分到账") : (claim.submitted ? "待到账" : "待提交");
    return { expenses, payments, due, received, left: Math.max(0, due - received), status, expenseAmount };
}

function availableExpenses(ctx, claim) {
    const occupied = new Set(claims(ctx).filter(c => c.id !== claim?.id).flatMap(c => c.billIds));
    return bills(ctx).filter(b => b.type === "expense" && !occupied.has(b.id) && billBase(ctx, b) === (claim?.currency ?? fx(ctx)))
        .sort((a, b) => b.time - a.time);
}

function availableIncome(ctx, claim) {
    const occupied = new Set(claims(ctx).flatMap(c => c.paymentIds ?? []));
    return bills(ctx).filter(b => b.type === "income" && !occupied.has(b.id) &&
        !paymentClaim(ctx, b) && billBase(ctx, b) === claim.currency).sort((a, b) => b.time - a.time);
}

function parseAmount(text) {
    const raw = text.trim();
    const amount = Math.round(Number(raw) * 10000);
    return /^(?:\d+(?:\.\d{0,4})?|\.\d{1,4})$/.test(raw) && Number.isSafeInteger(amount) && amount > 0 ? amount : NaN;
}

function choose(ctx, options, form, field, label, multiple) {
    const [query, setQuery] = ctx.state(`query:${field}`, "");
    const searchable = options.filter(b => billLabel(ctx, b).toLowerCase().includes(query.trim().toLowerCase()));
    const selected = new Set(multiple ? form.values[field] : [form.values[field]]);
    const visible = [...new Map([...options.filter(b => selected.has(b.id)), ...searchable.slice(0, 60)].map(b => [b.id, b])).values()];
    return Column(
        Input({ label: "搜索账单", placeholder: "备注、分类、日期或金额", value: query, onChange: setQuery }).key("search"),
        Select({ label, multiple, ...form.field(field), options: [
            ...visible.map(b => ({ value: b.id, label: billLabel(ctx, b) })),
        ] }).key("results"),
        searchable.length > 60 && muted(`有 ${searchable.length} 笔匹配，显示前 60 笔；可继续输入搜索。`),
        !searchable.length && muted("没有匹配的账单。"),
    ).gap(7).key(field);
}

export default function Main(ctx) {
    const rows = claims(ctx).map(claim => ({ claim, ...reconcile(ctx, claim) }));
    const open = rows.filter(r => r.status !== "已收齐");
    const totals = new Map();
    for (const r of open) totals.set(r.claim.currency, (totals.get(r.claim.currency) ?? 0) + r.left);
    return Column(
        spread(strong("报销夹"), action("新建报销单", "new", () => ctx.openModal(Editor, {}, { title: "新建报销单" }))).align("center"),
        muted(open.length ? `${open.length} 张待结清 · ${[...totals].map(([currency, amount]) => money(amount, currency)).join(" / ")}` : "当前无待结清报销"),
        ...open.slice(0, 3).map(row => claimButton(ctx, row)),
        claims(ctx).length > 0 && action("全部报销单", "all", () => ctx.openModal(ClaimList, {}, { title: "全部报销单" })),
        !claims(ctx).length && muted("把已有支出放进一张报销单，到账后关联收入。"),
    ).gap(8).style(panel);
}

function claimButton(ctx, row) {
    const { claim, status, left } = row;
    return Button({ label: claim.title }, spread(strong(claim.title), muted(`${status} · ${money(left, claim.currency)}`)).align("center"))
        .key(claim.id).style(panel).onTap(() => ctx.openModal(Detail, { id: claim.id }, { title: claim.title }));
}

export function ClaimList(ctx) {
    const [mode, setMode] = ctx.state("status", "open");
    const all = claims(ctx).map(claim => ({ claim, ...reconcile(ctx, claim) }));
    const rows = all.filter(row => mode === "all" || (mode === "done" ? row.status === "已收齐" : row.status !== "已收齐"));
    return Column(
        Select({ label: "筛选报销单", value: mode, onChange: setMode, options: [
            { value: "open", label: "未结清" }, { value: "done", label: "已收齐" }, { value: "all", label: "全部" },
        ] }).key("filter"),
        ...rows.map(row => claimButton(ctx, row)),
        !rows.length && muted("没有符合条件的报销单。"),
    ).gap(8).padding(14);
}

export function Editor(ctx) {
    const claim = getClaim(ctx);
    const form = ctx.form("claim", {
        title: claim?.title ?? "", payer: claim?.payer ?? "", billIds: claim?.billIds ?? [],
        target: claim?.target == null ? "" : String(claim.target / 10000), note: claim?.note ?? "",
    });
    const [error, setError] = ctx.state("error", "");
    const available = availableExpenses(ctx, claim);
    const currency = claim?.currency ?? fx(ctx);
    const totals = available.filter(b => form.values.billIds.includes(b.id)).reduce((sum, b) => sum + b.amount, 0);
    return Column(
        Input({ label: "报销单名称", placeholder: "例如 12 月差旅", ...form.field("title") }).key("title"),
        Input({ label: "报销方", placeholder: "例如 公司或朋友", ...form.field("payer") }).key("payer"),
        choose(ctx, available, form, "billIds", "选择已有支出", true),
        muted(`已选支出合计 ${money(totals, currency)}`),
        Input({ label: `应收金额（${currency}，留空则全额）`, type: "decimal", ...form.field("target") }).key("target"),
        Input({ label: "说明", ...form.field("note") }).key("note"),
        alert(error),
        Button("保存报销单").key("save").onTap(async () => {
            const { title, payer, billIds, target, note } = form.values;
            const amount = target.trim() ? parseAmount(target) : totals;
            const current = claim && reconcile(ctx, claim);
            if (!title.trim()) return setError("请输入报销单名称");
            if (!billIds.length || !billIds.every(id => available.some(b => b.id === id))) return setError("请选择仍可报销的支出");
            if (!Number.isSafeInteger(amount) || amount <= 0 || amount > totals || amount < (current?.received ?? 0)) return setError("应收必须大于零，不超过支出合计，且不能低于已到账");
            const next = (ctx.storage.lastClaim ?? 0) + 1;
            const value = {
                ...(claim ?? { id: `claim-${next}`, created: ctx.now, currency }),
                title: title.trim(), payer: payer.trim(), billIds, target: target.trim() ? amount : null, note: note.trim(),
            };
            if (claim) await update(ctx, value);
            else await ctx.api.setStorage({ ...ctx.storage, claims: [value, ...claims(ctx)], lastClaim: next });
            await ctx.closeModal();
        }),
    ).gap(9).padding(14);
}

export function Detail(ctx) {
    const claim = getClaim(ctx);
    if (!claim) return muted("这张报销单已删除。");
    const { expenses, payments, due, received, left, status, expenseAmount } = reconcile(ctx, claim);
    return Column(
        spread(strong(status), muted(claim.payer || "未填写报销方")),
        claim.note && Text(claim.note).fontSize(13),
        spread(muted(`支出 ${money(expenseAmount, claim.currency)}`), muted(`应收 ${money(due, claim.currency)}`)).style({ wrap: true }),
        spread(strong(`待收 ${money(left, claim.currency)}`), muted(`已收 ${money(received, claim.currency)}`)).style({ wrap: true }),
        Container(due > 0 && received > 0 && Container().width(`${Math.min(100, received / due * 100)}%`).height(6).borderRadius(8).bg("theme:accent"))
            .width("100%").height(6).borderRadius(8).bg("theme:surface"),
        Row(
            !claim.submitted && action("标为已提交", "submit", () => update(ctx, { ...claim, submitted: ctx.now })),
            left > 0 && action("登记到账", "receive", () => ctx.openModal(Receive, { id: claim.id }, { title: "登记到账" })),
            action("编辑", "edit", () => ctx.openModal(Editor, { id: claim.id }, { title: "编辑报销单" })),
        ).gap(6).style({ wrap: true }),
        strong(`关联支出 · ${expenses.length} 笔`),
        expenses.length !== claim.billIds.length && alert("部分来源账单已删除或本位币已变更。"),
        ...expenses.map(b => muted(billLabel(ctx, b)).key(`expense:${b.id}`)),
        strong(`到账记录 · ${payments.length} 笔`),
        ...payments.map(b => spread(muted(billLabel(ctx, b)),
            action(paymentClaim(ctx, b) ? "撤销到账" : "解除关联", "undo",
                () => ctx.openModal(Undo, { id: claim.id, billId: b.id }, { title: "撤销到账记录" }))).key(`payment:${b.id}`).align("center")),
        !payments.length && muted("还没有关联收入。"),
        !payments.length && action("删除报销单", "delete", () => ctx.openModal(Remove, { id: claim.id }, { title: "删除报销单" })),
    ).gap(9).padding(14);
}

export function Receive(ctx) {
    const claim = getClaim(ctx);
    if (!claim) return muted("这张报销单已删除。");
    const { left } = reconcile(ctx, claim);
    const form = ctx.form("receive", { mode: "new", amount: String(left / 10000), time: ctx.now, billId: "" });
    const [error, setError] = ctx.state("error", "");
    const existing = availableIncome(ctx, claim);
    const mode = form.values.mode;
    return Column(
        muted(`当前待收 ${money(left, claim.currency)}，可分多次到账。`),
        Select({ label: "到账方式", ...form.field("mode"), options: [
            { value: "new", label: "登记为新收入" }, { value: "existing", label: "关联已有收入" },
        ] }).key("mode"),
        mode === "new"
            ? Column(
                Input({ label: "到账金额", type: "decimal", ...form.field("amount") }).key("amount"),
                DateTimePicker({ label: "到账时间", ...form.field("time") }).key("time"),
            ).key("new").gap(7)
            : choose(ctx, existing, form, "billId", "选择已有收入", false),
        alert(error),
        Button("确认到账").key("confirm").onTap(async () => {
            if (mode === "existing") {
                const bill = existing.find(b => b.id === form.values.billId);
                if (!bill || bill.amount <= 0 || bill.amount > left) return setError("请选择一笔金额不超过待收的收入");
                await update(ctx, { ...claim, paymentIds: [...(claim.paymentIds ?? []), bill.id] });
            } else {
                const amount = parseAmount(form.values.amount);
                if (amount > left || !Number.isFinite(amount)) return setError("到账金额需要大于零且不超过待收");
                if (claim.currency !== fx(ctx)) return setError("本位币已变更，请关联同币种的已有收入");
                if (!Number.isFinite(form.values.time) || form.values.time > ctx.now) return setError("请选择已发生的到账时间");
                await ctx.api.edit({ create: [{
                    type: "income", categoryId: ctx.id("income"), amount, time: form.values.time,
                    currency: { base: claim.currency, target: claim.currency, amount },
                    tagIds: [ctx.id("reimbursement")],
                    comment: `报销到账 · ${claim.title}${claim.payer ? ` · ${claim.payer}` : ""}`,
                    extra: { [privateKey(ctx)]: { claimId: claim.id } },
                }] });
            }
            await ctx.closeModal();
        }),
    ).gap(9).padding(14);
}

export function Undo(ctx) {
    const claim = getClaim(ctx);
    const bill = bills(ctx).find(b => b.id === ctx.params.billId);
    if (!claim || !bill) return muted("这笔到账已不存在。");
    const owned = paymentClaim(ctx, bill) === claim.id;
    return Column(
        Text(owned ? "确认删除本组件创建的这笔到账收入？" : "确认解除这张报销单与已有收入的关联？"),
        Button("确认撤销").key("confirm").onTap(async () => {
            if (owned) await ctx.api.edit({ delete: [bill.id] });
            else await update(ctx, { ...claim, paymentIds: (claim.paymentIds ?? []).filter(id => id !== bill.id) });
            await ctx.closeModal();
        }),
    ).gap(9).padding(14);
}

export function Remove(ctx) {
    const claim = getClaim(ctx);
    if (!claim) return muted("这张报销单已删除。");
    return Column(
        Text(`删除「${claim.title}」并解除支出关联？`),
        Button("确认删除").key("confirm").onTap(async () => {
            if (reconcile(ctx, claim).payments.length) throw new Error("请先处理关联的到账记录");
            await ctx.api.setStorage({ ...ctx.storage, claims: claims(ctx).filter(c => c.id !== claim.id) });
            await ctx.closeModal();
        }),
    ).gap(9).padding(14);
}

export function computed(ctx) {
    return {
        categories: [{ id: ctx.id("income"), type: "income", name: "报销到账", icon: "icon-[mdi--cash-refund]", color: "#0f766e" }],
        tags: [{ id: ctx.id("reimbursement"), name: "报销到账" }],
        customFilters: [{ id: ctx.id("payments"), name: "报销到账流水", filter: { tags: [ctx.id("reimbursement")] }, modules: ["base-analysis", "analysis"] }],
    };
}
