/**
 * @widget-api 2.0
 * @name 账户余额总览
 * @permissions billing, tag, storage
 */

const SCALE = 10000;
const DEFAULT_ROWS = 3;
const MAX_ROWS = 20;

// 界面缩放：0.8 ~ 1.3，步进 0.1。
// 上下限是硬约束——放大过头会让 ⚙ 撑出可视区导致再也点不开设置。
const MIN_SCALE = 0.8;
const MAX_SCALE = 1.3;
const SCALE_LIST = [0.8, 0.9, 1.0, 1.1, 1.2, 1.3];

function clampScale(value) {
    const n = Number(value);
    if (!isFinite(n)) return 1;
    const stepped = Math.round(n * 10) / 10;
    if (stepped < MIN_SCALE) return MIN_SCALE;
    if (stepped > MAX_SCALE) return MAX_SCALE;
    return stepped;
}

// 按缩放系数换算尺寸。所有 fontSize / gap / padding 都走这里，
// 保证界面上任意两处字号的比例永远不变。
function sz(scale, base) {
    const v = Math.round(base * scale * 10) / 10;
    return v < 1 ? 1 : v;
}

function splitList(value) {
    if (!value) return [];
    return String(value)
        .split(/[,，、;；\n\r]+/)
        .map(function (x) { return x.trim(); })
        .filter(Boolean);
}

function toUnits(value) {
    const s = String(value == null ? "" : value).trim().replace(/[,，\s]/g, "");
    if (!s) return 0;
    const neg = s.charAt(0) === "-";
    const body = neg ? s.slice(1) : s;
    const m = /^(\d*)(?:\.(\d*))?$/.exec(body);
    if (!m || (!m[1] && !m[2])) return 0;
    const units = Number(m[1] || "0") * SCALE + Number((m[2] || "").padEnd(4, "0").slice(0, 4));
    return neg ? -units : units;
}

function fmtUnits(units) {
    const cents = Math.round(Math.abs(units) / 100);
    const grouped = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (units < 0 ? "-" : "") + grouped + "." + String(cents % 100).padStart(2, "0");
}

// 本地时区当月 1 日 00:00 的时间戳（以宿主提供的 ctx.now 为基准）
function monthStart(ctx) {
    const d = new Date(typeof ctx.now === "number" ? ctx.now : 0);
    return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

function fmtMonthShort(ts) {
    const d = new Date(ts);
    const m = d.getMonth() + 1;
    return (m < 10 ? "0" + m : String(m)) + "-01";
}

function clampRows(value) {
    const n = Math.round(Number(value));
    if (!isFinite(n) || n < 1) return DEFAULT_ROWS;
    return Math.min(MAX_ROWS, n);
}

function withUids(accounts) {
    const used = new Set();
    return accounts.map(function (a) {
        let base = a.uid || a.tagId || a.name || "slot";
        base = String(base).trim() || "slot";
        let uid = base;
        let n = 2;
        while (used.has(uid)) { uid = base + "-" + n; n += 1; }
        used.add(uid);
        return { uid: uid, name: a.name, tagId: a.tagId, initial: a.initial };
    });
}

/**
 * 额度标签只有在账本里真实存在时才生效。
 * 标签被改名不影响（按 id 匹配），被删除则自动降级为「未设置」。
 */
function validTagId(ctx, id) {
    const want = String(id == null ? "" : id).trim();
    if (!want) return "";
    const tags = ((ctx.data || {}).tags) || [];
    for (let i = 0; i < tags.length; i += 1) {
        const t = tags[i];
        if (t && String(t.id) === want) return want;
    }
    return "";
}

function normalizeConfig(raw) {
    const src = raw || {};
    const list = Array.isArray(src.accounts) ? src.accounts : [];
    return {
        unit: typeof src.unit === "string" ? src.unit : "¥",
        countIncome: src.countIncome !== false,
        hideZero: src.hideZero === true,
        monthlyReset: src.monthlyReset === true,
        homeRows: clampRows(src.homeRows === undefined ? DEFAULT_ROWS : src.homeRows),
        quotaTagId: typeof src.quotaTagId === "string" ? src.quotaTagId : "",
        showAccountQuota: src.showAccountQuota === true,
        uiScale: clampScale(src.uiScale === undefined ? 1 : src.uiScale),
        // 注意：空字符串表示「未设置」，不要用哨兵值，宿主已为单选 Select 内置空选项
        accounts: withUids(list.map(function (a) {
            const item = a || {};
            return {
                uid: item.uid,
                name: String(item.name == null ? "" : item.name),
                tagId: String(item.tagId == null ? "" : item.tagId),
                initial: String(item.initial == null ? "0" : item.initial),
            };
        })),
    };
}

function legacyConfig(ctx) {
    const s = ctx.settings || {};
    const tagByName = new Map();
    (((ctx.data || {}).tags) || []).forEach(function (t) {
        if (t && t.id != null) tagByName.set(String(t.name).trim(), String(t.id));
    });
    const names = splitList(s.tagList);
    const inits = splitList(s.initList);
    const accounts = names.map(function (name, i) {
        const seg = inits[i] || "";
        const parts = seg.split(/[=＝:：]/);
        const label = parts.length >= 2 ? parts[0].trim() : "";
        const raw = parts.length >= 2 ? parts.slice(1).join("") : seg;
        return {
            name: name,
            tagId: tagByName.get(name) || "",
            initial: label && label !== name ? "0" : (raw || "0"),
        };
    });
    return normalizeConfig({
        unit: s.unit || "¥",
        countIncome: s.countIncome !== "否",
        hideZero: s.hideZero === "是",
        monthlyReset: false,
        homeRows: DEFAULT_ROWS,
        quotaTagId: "",
        accounts: accounts,
    });
}

function effectiveConfig(ctx) {
    const st = ctx.storage || {};
    if (Array.isArray(st.accounts)) return normalizeConfig(st);
    return legacyConfig(ctx);
}

/**
 * sinceTs 为 null 时按累计口径统计；
 * 为时间戳时，只有 time >= sinceTs 的账单进入 income / expense，
 * 之前的部分累积到 priorIncome / priorExpense，作为「月初结转」并入 open。
 *
 * 额度标签生效时：
 *   窗口内、带额度标签的收入 → quota（并入「起始额度」）
 *   窗口内、不带额度标签的收入 → income
 *   支出不区分标签，全部进入 expense
 *
 * 不变式（与是否设置额度标签无关）：
 *   balance = initial + 全部收入 - 全部支出
 */
function computeRows(ctx, cfg, sinceTs) {
    const bills = ((ctx.data || {}).billing) || [];
    const useWindow = typeof sinceTs === "number" && isFinite(sinceTs);
    const quotaTag = validTagId(ctx, cfg.quotaTagId);
    const rows = cfg.accounts.map(function (a) {
        return {
            uid: a.uid, name: a.name, tagId: a.tagId, missing: !a.tagId,
            initial: toUnits(a.initial),
            priorIncome: 0, priorExpense: 0,
            income: 0, quota: 0, expense: 0, open: 0, balance: 0,
        };
    });
    const slotOf = new Map();
    rows.forEach(function (r, i) { if (r.tagId && !slotOf.has(r.tagId)) slotOf.set(r.tagId, i); });
    bills.forEach(function (b) {
        if (!b || !Array.isArray(b.tagIds)) return;
        if (b.type !== "income" && b.type !== "expense") return;
        if (b.type === "income" && !cfg.countIncome) return;
        let slot = -1;
        b.tagIds.forEach(function (id) {
            const idx = slotOf.get(String(id));
            if (idx != null && (slot === -1 || idx < slot)) slot = idx;
        });
        if (slot === -1) return;
        const amount = typeof b.amount === "number" && isFinite(b.amount) ? b.amount : 0;
        const r = rows[slot];
        const inWindow = !useWindow || (typeof b.time === "number" && b.time >= sinceTs);
        if (!inWindow) {
            if (b.type === "income") r.priorIncome += amount; else r.priorExpense += amount;
            return;
        }
        if (b.type === "expense") {
            r.expense += amount;
            return;
        }
        let isQuota = false;
        if (quotaTag) {
            for (let i = 0; i < b.tagIds.length; i += 1) {
                if (String(b.tagIds[i]) === quotaTag) { isQuota = true; break; }
            }
        }
        if (isQuota) r.quota += amount; else r.income += amount;
    });
    rows.forEach(function (r) {
        r.open = r.missing ? 0 : r.initial + r.priorIncome - r.priorExpense;
        r.balance = r.missing ? 0 : r.open + r.quota + r.income - r.expense;
    });
    return { rows: rows, quotaTag: quotaTag };
}

// 账户行的流水。额度是否单独标出由 showAccountQuota 决定：
//   勾选 → 显示「初」「收」「支」三段（「初」即起始额度，单字省宽度）
//   未勾选 → 只显示「收」「支」，额度不计入「收」，只体现在余额里
// 两种情况下余额完全相同，只是分项展示不同
function flowText(cfg, r, hasQuota) {
    if (r.missing) return "未关联标签";
    const parts = [];
    const showQuota = hasQuota && cfg.showAccountQuota === true;
    if (showQuota && r.quota > 0 && cfg.countIncome) {
        parts.push("起始 " + fmtUnits(r.quota));
    }
    if (r.income > 0 && cfg.countIncome) {
        parts.push("收 " + fmtUnits(r.income));
    }
    parts.push("支 " + fmtUnits(r.expense));
    return parts.join("　");
}

function balanceText(sym, r) {
    return r.missing ? "—" : sym + fmtUnits(r.balance);
}

// 无背景的极小文字按钮：Button 带子节点时宿主不会加实心底色
// 注意：DSLStyle 不支持 opacity，禁用态用颜色区分
function iconButton(key, label, glyph, onTap, active, scale) {
    return Button({ label: label }, Text(glyph).style({
        fontSize: sz(scale, 15),
        color: active === false ? "theme:muted" : "theme:accent",
    })).key(key).onTap(onTap);
}

export default function Main(ctx) {
    const cfg = effectiveConfig(ctx);
    const sym = cfg.unit || "";
    const s = cfg.uiScale;

    const openSettings = function () {
        ctx.openModal(Settings, {}, { title: "账户余额总览 · 设置" });
    };

    if (!cfg.accounts.length) {
        return Column(
            Text("尚未配置账户").style({ fontSize: sz(s, 13), color: "theme:muted" }),
            Button({ label: "打开设置" }, Text("打开设置")).key("open-settings").onTap(openSettings),
        ).gap(sz(s, 8)).style({ padding: sz(s, 14) });
    }

    const since = cfg.monthlyReset ? monthStart(ctx) : null;
    const result = computeRows(ctx, cfg, since);
    const rows = result.rows;
    const hasQuota = !!result.quotaTag;
    const valid = rows.filter(function (r) { return !r.missing; });
    const sum = function (pick) {
        return valid.reduce(function (s, r) { return s + pick(r); }, 0);
    };
    const tOpen = sum(function (r) { return r.open; });
    const tQuota = sum(function (r) { return r.quota; });
    const tIncome = sum(function (r) { return r.income; });
    const tExpense = sum(function (r) { return r.expense; });
    // 起始额度 = 上月结转 + 额度标签收入；余额与额度是否生效无关
    const tStart = tOpen + tQuota;
    const tBalance = tOpen + tQuota + tIncome - tExpense;

    let list = rows.filter(function (r) { return r.missing || !cfg.hideZero || r.balance !== 0; });
    if (!list.length) list = rows.slice(0, 1);

    // ── 分页：每页行数由设置项 homeRows 控制 ──
    const size = cfg.homeRows;
    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / size));
    const [rawPage, setPage] = ctx.state("page", 0);
    const page = Math.min(Math.max(0, Math.round(Number(rawPage)) || 0), pages - 1);
    const head = list.slice(page * size, page * size + size);

    const startLabel = hasQuota ? "起始额度" : "月初";
    const summary = [startLabel + " " + sym + fmtUnits(tStart)]
        .concat(cfg.countIncome ? ["收入 " + sym + fmtUnits(tIncome)] : [])
        .concat(["支出 " + sym + fmtUnits(tExpense)])
        .join("　");

    const accountRow = function (r) {
        return Row(
            Column(
                Text(r.name).style(Object.assign(
                    { fontSize: sz(s, 13), fontWeight: "medium" },
                    r.missing ? { color: "theme:danger" } : {}
                )),
                Text(flowText(cfg, r, hasQuota)).style({ fontSize: sz(s, 9), color: "theme:muted" }),
            ).gap(sz(s, 1)).style({ grow: 1 }),
            Text(balanceText(sym, r)).style(Object.assign(
                { fontSize: sz(s, 14), fontWeight: "bold" },
                !r.missing && r.balance < 0 ? { color: "theme:danger" } : {}
            )),
        ).key("row-" + r.uid).gap(sz(s, 8)).align("center");
    };

    const pager = pages > 1
        ? Row(
              iconButton("prev", "上一页", "‹", function () {
                  setPage(Math.max(0, page - 1));
              }, page > 0, s),
              Text((page + 1) + "/" + pages).style({ fontSize: sz(s, 11), color: "theme:muted" }),
              iconButton("next", "下一页", "›", function () {
                  setPage(Math.min(pages - 1, page + 1));
              }, page < pages - 1, s),
          ).key("pager").gap(sz(s, 8)).align("center")
        : Text("共 " + total + " 个账户").key("count").style({ fontSize: sz(s, 10), color: "theme:muted" });

    return Column(
        Container(
            Column(
                Row(
                    Text("合计").style({ fontSize: sz(s, 12), color: "theme:muted" }),
                    Text(sym + fmtUnits(tBalance)).style(Object.assign(
                        { fontSize: sz(s, 22), fontWeight: "bold" },
                        tBalance < 0 ? { color: "theme:danger" } : {}
                    )),
                ).key("total-row").justify("space-between").align("center"),
                Text(summary).style({ fontSize: sz(s, 10), color: "theme:muted" }),
                cfg.monthlyReset
                    ? Text("自 " + fmtMonthShort(since) + " 起统计")
                          .style({ fontSize: sz(s, 9), color: "theme:muted" })
                    : null,
            ).key("total-inner").gap(sz(s, 3)),
        ).key("total-card").style({
            padding: sz(s, 10),
            borderRadius: sz(s, 10),
            borderWidth: 1,
            borderColor: "theme:border",
        }),
        Column.apply(null, head.map(accountRow)).key("accounts").gap(sz(s, 6)),
        Row(
            pager,
            iconButton("settings", "账户设置", "\u2699\uFE0E", openSettings, undefined, s),
        ).key("footer").justify("space-between").align("center"),
    ).gap(sz(s, 8)).style({ padding: sz(s, 12) });
}

export function Settings(ctx) {
    const [cfg, setCfg] = ctx.state("cfg", effectiveConfig(ctx));
    const [error, setError] = ctx.state("error", "");
    const [busy, setBusy] = ctx.state("busy", false);

    // 空字符串代表「未设置」：宿主会为单选 Select 自动加一个 value="" 的空选项
    const tagOptions = ((((ctx.data || {}).tags)) || []).map(function (t) {
        return { value: String(t.id), label: String(t.name) };
    });

    const hasTag = function (id) {
        const want = String(id == null ? "" : id);
        if (!want) return false;
        for (let i = 0; i < tagOptions.length; i += 1) {
            if (tagOptions[i].value === want) return true;
        }
        return false;
    };

    // 标签被删除后，已存的 id 不在选项里，回落到空值避免下拉空白
    const quotaValue = hasTag(cfg.quotaTagId) ? cfg.quotaTagId : "";

    // 缩放档位：固定 6 档，避免 Input 的任意输入导致极端值
    const scaleOptions = SCALE_LIST.map(function (v) {
        const pct = Math.round(v * 100);
        return {
            value: String(v),
            label: pct + "%" + (v === 1 ? "（默认）" : ""),
        };
    });

    const patch = function (uid, changes) {
        setCfg(function (prev) {
            return Object.assign({}, prev, {
                accounts: prev.accounts.map(function (a) {
                    return a.uid === uid ? Object.assign({}, a, changes) : a;
                }),
            });
        });
        setError("");
    };

    const remove = function (uid) {
        setCfg(function (prev) {
            return Object.assign({}, prev, {
                accounts: prev.accounts.filter(function (a) { return a.uid !== uid; }),
            });
        });
    };

    const add = function () {
        setCfg(function (prev) {
            let max = 0;
            prev.accounts.forEach(function (a) {
                const m = /^新账户-(\d+)$/.exec(a.name || "");
                if (m) max = Math.max(max, Number(m[1]));
            });
            const name = "新账户-" + (max + 1);
            return Object.assign({}, prev, {
                accounts: withUids(prev.accounts.concat([{ name: name, tagId: "", initial: "0" }])),
            });
        });
        setError("");
    };

    const editor = function (a) {
        return Container(
            Row(
                Input({ label: "名称", value: a.name, onChange: function (v) { patch(a.uid, { name: v }); } })
                    .key(a.uid + "-name").style({ grow: 1 }),
                Button({ label: "删除账户 " + a.name }, Text("删除")).key(a.uid + "-delete")
                    .onTap(function () { remove(a.uid); }),
            ).gap(8).align("center"),
            Select({
                label: "记入标签", value: hasTag(a.tagId) ? a.tagId : "", options: tagOptions,
                onChange: function (v) { patch(a.uid, { tagId: v }); },
            }).key(a.uid + "-tag"),
            Input({ label: "开账结余", value: a.initial, type: "decimal", onChange: function (v) { patch(a.uid, { initial: v }); } })
                .key(a.uid + "-initial"),
        ).key("editor-" + a.uid).gap(8).style({
            padding: 10, borderRadius: 10, borderWidth: 1, borderColor: "theme:border",
        });
    };

    const save = async function () {
        const accounts = cfg.accounts.map(function (a) {
            return {
                uid: a.uid,
                name: String(a.name || "").trim(),
                tagId: a.tagId || "",
                initial: String(a.initial == null ? "0" : a.initial).trim() || "0",
            };
        });
        if (accounts.some(function (a) { return !a.name; })) {
            setError("每个账户都需要填写名称");
            return;
        }
        setBusy(true);
        setError("");
        try {
            await ctx.api.setStorage({
                version: 6,
                unit: cfg.unit,
                countIncome: cfg.countIncome,
                hideZero: cfg.hideZero,
                monthlyReset: cfg.monthlyReset,
                homeRows: clampRows(cfg.homeRows),
                quotaTagId: quotaValue || "",
                showAccountQuota: cfg.showAccountQuota === true,
                uiScale: clampScale(cfg.uiScale),
                accounts: accounts,
            });
            await ctx.closeModal();
        } catch (e) {
            setError("保存失败：" + String((e && e.message) || e));
            setBusy(false);
        }
    };

    return Column(
        Column(
            Text("显示").style({ fontSize: 11, fontWeight: "semibold", color: "theme:muted" }),
            Select({
                label: "界面缩放（80%–130%）", value: String(clampScale(cfg.uiScale)), options: scaleOptions,
                onChange: function (v) {
                    setCfg(function (p) { return Object.assign({}, p, { uiScale: clampScale(v) }); });
                },
            }).key("ui-scale"),
            Text("缩放的是首页字号与间距，组件外框由 Cent 决定，无法调整。范围锁定在 80%–130%，避免调得过大导致设置按钮点不到。")
                .key("ui-scale-hint").style({ fontSize: 10, color: "theme:muted" }),
            Input({
                label: "货币符号", value: cfg.unit,
                onChange: function (v) { setCfg(function (p) { return Object.assign({}, p, { unit: v }); }); },
            }).key("unit"),
            Input({
                label: "首页显示账户数（1–" + MAX_ROWS + "）", value: String(cfg.homeRows), type: "number",
                onChange: function (v) { setCfg(function (p) { return Object.assign({}, p, { homeRows: v }); }); },
            }).key("home-rows"),
            Switch({
                label: "收入计入余额", value: cfg.countIncome,
                onChange: function (v) { setCfg(function (p) { return Object.assign({}, p, { countIncome: v }); }); },
            }).key("count-income"),
            Switch({
                label: "隐藏余额为 0 的账户", value: cfg.hideZero,
                onChange: function (v) { setCfg(function (p) { return Object.assign({}, p, { hideZero: v }); }); },
            }).key("hide-zero"),
            Switch({
                label: "每月初归零收支统计", value: cfg.monthlyReset,
                onChange: function (v) { setCfg(function (p) { return Object.assign({}, p, { monthlyReset: v }); }); },
            }).key("monthly-reset"),
            cfg.monthlyReset
                ? Text("收支只统计本月账单；「月初」显示上月结转后的余额。余额始终准确，无需手动操作。")
                      .key("monthly-hint").style({ fontSize: 10, color: "theme:muted" })
                : null,
        ).key("display-group").gap(10),
        Column(
            Text("额度标签").style({ fontSize: 11, fontWeight: "semibold", color: "theme:muted" }),
            Select({
                label: "额度标签（可选）", value: quotaValue, options: tagOptions,
                onChange: function (v) {
                    setCfg(function (p) { return Object.assign({}, p, { quotaTagId: v }); });
                },
            }).key("quota-tag"),
            Switch({
                label: "账户也显示起始额度", value: cfg.showAccountQuota === true,
                onChange: function (v) { setCfg(function (p) { return Object.assign({}, p, { showAccountQuota: v }); }); },
            }).key("show-account-quota"),
            quotaValue === ""
                ? null
                : Text(
                      cfg.showAccountQuota === true
                          ? "账户行也会标出「起始」金额，与总卡口径一致。"
                          : "额度收入已计入账户余额，但不计入账户行的「收」；余额不受影响。"
                  ).key("account-quota-hint").style({ fontSize: 10, color: "theme:muted" }),
            Text(
                quotaValue === ""
                    ? "未设置时首页显示「月初」，只含上月结转。选定后，该标签下的收入并入「起始额度」。"
                    : "账单需同时带账户标签，否则不计入任何账户；额度只对收入生效，支出仍正常计入。"
            ).key("quota-hint").style({ fontSize: 10, color: "theme:muted" }),
        ).key("quota-group").gap(10),
        Column(
            Text("账户").style({ fontSize: 11, fontWeight: "semibold", color: "theme:muted" }),
            Column.apply(null, cfg.accounts.map(editor)).key("account-list").gap(10),
            Button({ label: "添加账户" }, Text("＋ 添加账户")).key("add").onTap(add),
        ).key("accounts-group").gap(10),
        error
            ? Text(error).key("error").style({ fontSize: 12, color: "theme:danger" })
            : Text("余额始终由账户标签下的账单实时计算，这里只保存配置。开账结余仅本组件可见，想让 Cent 统计同步，可改记一笔带账户标签的收入账单，并把开账结余设为 0。")
                  .key("hint").style({ fontSize: 10, color: "theme:muted" }),
        Button({ label: "保存配置", disabled: busy }, Text(busy ? "保存中…" : "保存配置")).key("save").onTap(save),
    ).gap(14).style({ padding: 14 });
}