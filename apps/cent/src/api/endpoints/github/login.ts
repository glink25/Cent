// 从环境变量读取 LOGIN_API_HOST
const LOGIN_API_HOST = import.meta.env.VITE_LOGIN_API_HOST;
const REFRESH_THRESHOLD_MS = 2 * 60 * 60 * 1000;
const LOCAL_TOKEN_KEY = "github_user_token";

function bundle(data: GithubTokenResponse, version: number): Token {
    const now = Date.now();
    return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresIn: data.expires_in ? now + data.expires_in * 1000 : undefined,
        refreshTokenExpiresIn: data.refresh_token_expires_in
            ? now + data.refresh_token_expires_in * 1000
            : undefined,
        tokenType: data.token_type,
        scope: data.scope,
        version,
    };
}

export const createLoginAPI = () => {
    const login = () => {
        window.open(
            `${LOGIN_API_HOST}/api/github-oauth/authorize?redirect_uri=${encodeURIComponent(`${window.origin}`)}`,
            "_self",
        );
    };

    const afterLogin = async () => {
        const resText = localStorage.getItem("_oauth_res");
        if (resText) {
            const res = JSON.parse(resText);
            if (res.type === "github") {
                localStorage.removeItem("_oauth_res");
                const data = JSON.parse(
                    new URL(res.url).searchParams.get("github_authorized") ??
                        "{}",
                );
                if (data.access_token)
                    localStorage.setItem(
                        LOCAL_TOKEN_KEY,
                        JSON.stringify(bundle(data, 0)),
                    );
            }
        }
        const saved = getLocalToken();
        const now = Date.now();
        console.debug("github init", {
            hasRefresh: !!saved?.refreshToken,
            accessSec:
                saved?.expiresIn && Math.floor((saved.expiresIn - now) / 1000),
            refreshSec:
                saved?.refreshTokenExpiresIn &&
                Math.floor((saved.refreshTokenExpiresIn - now) / 1000),
        });
    };

    const expired = (source: string): never => {
        console.debug("github re-login", source);
        window.dispatchEvent(new Event("cent-github-expired"));
        throw new Error("GitHub authorization expired");
    };

    const read = () => {
        const token = getLocalToken();
        if (!token) throw new Error("token not found");
        return token;
    };

    const resolve = async (rejected?: string): Promise<Token> => {
        // Re-read inside the lock: another tab may already have rotated both tokens.
        const token = read();
        const forced = rejected === token.accessToken;
        if (
            !forced &&
            (!token.expiresIn ||
                token.expiresIn - Date.now() >= REFRESH_THRESHOLD_MS)
        )
            return token;
        if (!token.refreshToken) return forced ? expired("manual_401") : token;
        console.debug("github refresh", forced ? "401" : "expiry");
        const res = await fetch(
            `${LOGIN_API_HOST}/api/github-oauth/refresh-token`,
            {
                method: "POST",
                body: JSON.stringify({ refreshToken: token.refreshToken }),
            },
        );
        const data: GithubTokenResponse = await res.json().catch(() => ({}));
        const latest = read();
        if (
            latest.accessToken !== token.accessToken ||
            latest.refreshToken !== token.refreshToken
        )
            return latest;
        const reason = data?.error || data?.code || "none";
        console.debug(
            "github refresh result",
            res.status,
            /^[a-z_]{1,64}$/.test(reason) ? reason : "unknown",
        );
        if (
            [200, 400, 401].includes(res.status) &&
            (data?.code === "refresh_token_invalid" ||
                data?.error === "bad_refresh_token")
        )
            return expired("refresh_token_invalid");
        if (
            !res.ok ||
            !data?.access_token ||
            !data.refresh_token ||
            !(data.expires_in > 0) ||
            data.error
        )
            throw new Error(`GitHub refresh unavailable (HTTP ${res.status})`);
        const next = bundle(data, (token.version ?? 0) + 1);
        localStorage.setItem(LOCAL_TOKEN_KEY, JSON.stringify(next));
        return next;
    };

    let queue = Promise.resolve();
    const getToken = async (rejected?: string) => {
        const work = () => resolve(rejected);
        const pending = navigator.locks
            ? navigator.locks.request(LOCAL_TOKEN_KEY, work)
            : queue.then(work);
        queue = pending.then(
            () => undefined,
            () => undefined,
        );
        const token = await pending;
        console.debug("github request version", token.version ?? 0);
        return token;
    };

    const manuallySetToken = (token: string) => {
        localStorage.setItem("SYNC_ENDPOINT", "github");
        localStorage.setItem(
            LOCAL_TOKEN_KEY,
            JSON.stringify({
                accessToken: token,
            }),
        );
    };

    const getLocalToken = () => {
        const item = localStorage.getItem(LOCAL_TOKEN_KEY);
        if (!item) {
            return undefined;
        }
        return JSON.parse(item) as Token;
    };

    return {
        login,
        getToken,
        manuallySetToken,
        getLocalToken,
        afterLogin,
    };
};

type GithubTokenResponse = {
    error?: string;
    code?: string;
    access_token: string;
    expires_in: number;
    refresh_token: string;
    refresh_token_expires_in: number;
    scope: string;
    token_type: string;
};

export type Token = {
    version?: number;
    tokenType?: string;
    scope?: string;
    accessToken: string;
    refreshToken?: string;
    expiresIn?: number;
    refreshTokenExpiresIn?: number;
};
