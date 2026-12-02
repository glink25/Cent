import { AppDownloadIcons } from "@/components/app-download";
import PopupLayout from "@/layouts/popup-layout";
import { useIntl, useLocale } from "@/locale";
import { isMeasurementEnabled } from "@/measurement";

import createConfirmProvider from "../confirm";
import { SponsorAboutItem } from "../sponsor";
import { Button } from "../ui/button";
import Version from "./version";

function Form({ onCancel }: { onCancel?: () => void }) {
    const t = useIntl();
    const { locale } = useLocale();
    const site =
        locale === "en"
            ? "https://www.linkai.work/en"
            : "https://www.linkai.work";

    return (
        <PopupLayout
            title={t("about-cent")}
            onBack={onCancel}
            className="h-full overflow-hidden"
        >
            <div className="divide-y divide-solid flex flex-col overflow-y-auto py-4 gap-2">
                <div className="w-full flex flex-col justify-between items-center px-4 gap-2 pb-4">
                    <img
                        src="/icon.png"
                        alt=""
                        width={80}
                        height={80}
                        className="rounded-lg shadow-md aspect-square"
                    />
                    <Version />
                </div>
                <a
                    className="w-full min-h-10 pb-2 flex justify-between items-center px-4"
                    target="_blank"
                    href="https://github.com/glink25/Cent/issues/new"
                    rel="noopener"
                >
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--alternate-email] size-5"></i>
                        <div className="text-sm">{t("feedback")}</div>
                    </div>
                    <i className="icon-[mdi--arrow-top-right]"></i>
                </a>
                <a
                    className="w-full min-h-10 pb-2 flex justify-between items-center px-4"
                    target="_blank"
                    href="https://glink25.github.io/tag/Cent/"
                    rel="noopener"
                >
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--rss-box] size-5"></i>
                        <div className="text-sm">{t("blog")}</div>
                    </div>
                    <i className="icon-[mdi--arrow-top-right]"></i>
                </a>
                <a
                    className="w-full min-h-10 pb-2 flex justify-between items-center px-4"
                    target="_blank"
                    href={`${site}/cent`}
                    rel="noopener"
                >
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--web] size-5"></i>
                        <div className="text-sm">
                            {t("cent-official-website")}
                        </div>
                    </div>
                    <i className="icon-[mdi--arrow-top-right]"></i>
                </a>
                <a
                    className="w-full min-h-10 pb-2 flex justify-between items-center px-4"
                    target="_blank"
                    href="https://github.com/glink25/Cent"
                    rel="noopener"
                >
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--github] size-5"></i>
                        <div className="text-sm">Github</div>
                    </div>
                    <i className="icon-[mdi--arrow-top-right]"></i>
                </a>
                <a
                    className="w-full min-h-10 pb-2 flex justify-between items-center px-4 text-sm"
                    target="_blank"
                    href={site}
                    rel="noopener"
                >
                    Link AI
                    <i
                        className="icon-[mdi--arrow-top-right]"
                        aria-hidden="true"
                    ></i>
                </a>
                <SponsorAboutItem />
                <div className="w-full flex flex-col items-center gap-3 px-4 pb-4">
                    <div className="text-sm text-foreground/80">
                        {t("download-app")}
                    </div>
                    <AppDownloadIcons variant="about" iconClassName="size-5" />
                </div>
                {isMeasurementEnabled() && (
                    <div className="flex items-center justify-center gap-3 px-4 pt-2 text-xs text-foreground/50">
                        <a
                            className="underline hover:text-foreground/80"
                            href="https://linkai.work/cent/terms"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {t("terms-of-use")}
                        </a>
                        <span aria-hidden="true">·</span>
                        <a
                            className="underline hover:text-foreground/80"
                            href="https://linkai.work/cent/privacy"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {t("privacy-policy")}
                        </a>
                    </div>
                )}
                {/* <div className="w-full min-h-10 pb-2 flex justify-between items-center px-4 opacity-60">
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--github] size-5"></i>
                        <div className="text-sm">Github</div>
                    </div>
                    <div className="text-xs">{t("preparing")}</div>
                </div> */}
            </div>
        </PopupLayout>
    );
}

const [AboutSettingsProvider, showAboutSettings] = createConfirmProvider(Form, {
    dialogTitle: "experimental-functions",
    dialogModalClose: true,
    contentClassName:
        "h-full w-full max-h-full max-w-full rounded-none sm:rounded-md sm:max-h-[min(520px,calc(100vh-32px))] sm:w-[90vw] sm:max-w-[500px]",
});

export default function AboutSettingsItem() {
    const t = useIntl();
    return (
        <div className="lab">
            <Button
                onClick={() => {
                    showAboutSettings();
                }}
                variant="ghost"
                className="w-full py-4 rounded-none h-auto"
            >
                <div className="w-full px-4 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--about-circle-outline] size-5"></i>
                        {t("about-cent")}
                    </div>
                    <i className="icon-[mdi--chevron-right] size-5"></i>
                </div>
            </Button>
            <AboutSettingsProvider />
        </div>
    );
}

export function AdvancedGuideItem() {
    const t = useIntl();
    return (
        <div className="lab">
            <a
                href="https://glink25.github.io/post/Cent%E9%AB%98%E7%BA%A7%E8%AE%B0%E8%B4%A6%E6%8C%87%E5%8D%97/"
                target="_blank"
                className="inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium hover:bg-accent hover:text-accent-foreground w-full p-4 rounded-none h-auto"
                rel="noopener"
            >
                <div className="w-full px-4 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--book-open-blank-variant-outline] size-5 shrink-0"></i>
                        {t("advance-billings-label")}
                    </div>
                    <i className="icon-[mdi--chevron-right] size-5"></i>
                </div>
            </a>
        </div>
    );
}
