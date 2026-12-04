import {
    DefaultCurrencies,
    DefaultCurrencyId,
} from "@/api/currency/currencies";
import type { Full } from "@/database/stash";
import { BillCategories } from "@/ledger/category";
import type { Bill, BillCategory, BillTag, GlobalMeta } from "@/ledger/type";
import { intlCategory } from "@/ledger/utils";
import { BaseBillItem } from "../ledger/item";

export type MergedResolvers = {
    resolveCategory: (
        id: string,
    ) => Pick<BillCategory, "icon" | "name"> | undefined;
    resolveTags: (ids: string[] | undefined) => BillTag[];
    resolveCreatorLabel: (creatorId: Bill["creatorId"]) => string;
    resolveCurrency: (
        target: string | undefined,
    ) => { symbol: string } | undefined;
};

export const buildMergedResolvers = ({
    meta,
    asMine,
    names,
    meLabel,
    unknownLabel,
    t,
}: {
    meta?: Partial<GlobalMeta>;
    asMine: boolean;
    names: ReadonlyMap<string, string | undefined>;
    meLabel: string;
    unknownLabel: string;
    t: (key: string) => string;
}): MergedResolvers => {
    const categoryMap = new Map(
        (meta?.categories?.length ? meta.categories : BillCategories).map(
            (category) => [category.id, category],
        ),
    );
    const tagMap = new Map(meta?.tags?.map((tag) => [tag.id, tag]));
    const currencyMap = new Map(
        [...DefaultCurrencies, ...(meta?.customCurrencies ?? [])].map(
            ({ id, symbol }) => [id, { symbol }],
        ),
    );
    const baseCurrencyId = meta?.baseCurrency ?? DefaultCurrencyId;

    return {
        resolveCategory: (id) => {
            const c = categoryMap.get(id);
            return c ? intlCategory(c, t) : undefined;
        },
        resolveTags: (ids) =>
            (ids ?? [])
                .map((id) => tagMap.get(id))
                .filter((v): v is BillTag => v !== undefined),
        resolveCreatorLabel: (creatorId) => {
            if (asMine) {
                return meLabel;
            }
            return (
                names.get(String(creatorId)) ||
                String(creatorId ?? unknownLabel)
            );
        },
        resolveCurrency: (target) => {
            if (!target || target === baseCurrencyId) {
                return undefined;
            }
            return currencyMap.get(target);
        },
    };
};

/** 预览专用账单条目：基于合并后 meta 解析，纯展示，不可点击。 */
export const PreviewBillItem = ({
    bill,
    resolvers,
    showTime,
    showAssets,
    className,
}: {
    bill: Full<Bill>;
    resolvers: MergedResolvers;
    showTime?: boolean;
    showAssets?: boolean;
    className?: string;
}) => {
    return (
        <BaseBillItem
            category={resolvers.resolveCategory(bill.categoryId)}
            tags={resolvers.resolveTags(bill.tagIds)}
            creatorLabel={resolvers.resolveCreatorLabel(bill.creatorId)}
            targetCurrency={resolvers.resolveCurrency(bill.currency?.target)}
            currencyAmount={bill.currency?.amount}
            type={bill.type}
            amount={bill.amount}
            time={bill.time}
            comment={bill.comment}
            images={bill.images}
            showTime={showTime}
            showAssets={showAssets}
            className={className}
        />
    );
};
