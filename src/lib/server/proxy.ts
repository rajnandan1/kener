import http from "http";
import https from "https";
import type { ProxyEnv } from "http";
import type { AxiosRequestConfig } from "axios";
import { MASKED_SECRET } from "./storedSecrets.js";

// Node's own --use-env-proxy startup check looks at exactly these four.
const PROXY_VARS = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"] as const;

// The production process loads two bundles (esbuild main.js and the SvelteKit server) that each
// carry a copy of this module, so a module-level flag cannot make "once per process" true.
// A well-known symbol on globalThis can.
const INSTALLED = Symbol.for("kener.envProxyInstalled");

type SetGlobalProxyFromEnv = (env: NodeJS.ProcessEnv) => () => void;

/**
 * Route global `fetch` and the global http/https agents through HTTP_PROXY / HTTPS_PROXY /
 * NO_PROXY. Call after dotenv has populated `process.env`. No-op when no proxy variable is
 * set, or when this process already did it. Returns Node's restore function otherwise.
 *
 * Custom `https.Agent`s (the monitor services) never inherit this; they pass `proxyEnv`
 * themselves via `ProxyEnvFor`.
 */
export function InstallEnvProxy(env: NodeJS.ProcessEnv = process.env): (() => void) | undefined {
  const g = globalThis as { [INSTALLED]?: boolean };
  if (g[INSTALLED]) return undefined;
  if (!PROXY_VARS.some((k) => !!env[k])) return undefined;

  // Node >= 24.14.0; @types/node does not declare it yet.
  const setGlobalProxyFromEnv = (http as unknown as { setGlobalProxyFromEnv?: SetGlobalProxyFromEnv })
    .setGlobalProxyFromEnv;
  if (typeof setGlobalProxyFromEnv !== "function") {
    throw new Error(
      `HTTP_PROXY/HTTPS_PROXY is set but this Node (${process.version}) has no http.setGlobalProxyFromEnv; Kener needs Node >= 24.14.0`,
    );
  }
  const restore = setGlobalProxyFromEnv(env);
  g[INSTALLED] = true;
  return () => {
    restore();
    g[INSTALLED] = false;
  };
}

/**
 * The `proxyEnv` for a monitor's agents. The monitor's own proxy wins outright when set;
 * otherwise the process env, from which Node reads only HTTP_PROXY / HTTPS_PROXY / NO_PROXY.
 * NO_PROXY therefore applies to the env path only: a monitor that must bypass the env proxy
 * is a NO_PROXY entry, not a special value here.
 */
function ProxyEnvFor(proxy: string | undefined): ProxyEnv {
  const p = proxy?.trim();
  return p ? { HTTPS_PROXY: p, HTTP_PROXY: p } : process.env;
}

const dropUserInfo = (text: string) =>
  text
    // After "via" the URL is as it was typed, so its user info can hold a space
    .replace(/(\bvia\s+[a-z][a-z\d+.-]*:\/\/)[^/?#\r\n]*@/gi, "$1")
    // Starts at "://": a pattern that starts at the scheme takes quadratic time on a long word
    .replace(/(:\/\/)[^\s/?#]*@/g, "$1");

/**
 * Cleans the text of a failed request before it is stored or shown: takes out the `$NAME` values and the user info of
 * each URL. Not for a response body.
 */
export function RedactErrorText(text: string, values: Array<string | undefined> = []): string {
  // The URLs go first: a value such as `http` would change one so that no pattern matches it
  let out = dropUserInfo(text);
  const longestFirst = values.filter((value): value is string => !!value).sort((a, b) => b.length - a.length);
  for (const value of longestFirst) {
    // A value that is itself a URL with a login has lost the login by now
    for (const form of [value, encodeURIComponent(value), dropUserInfo(value)]) {
      out = out.split(form).join(MASKED_SECRET);
    }
  }
  return out;
}

/**
 * Let Node agents handle proxy routing; axios detects `proxyEnv` and skips its own env lookup.
 * Do not set `proxy: false`: it also disables the agents' proxy routing in axios >= 1.21.
 */
export function AxiosProxyConfig(
  proxy: string | undefined,
  agent: http.AgentOptions = {},
  tls: https.AgentOptions = {},
): Pick<AxiosRequestConfig, "httpAgent" | "httpsAgent"> {
  const proxyEnv = ProxyEnvFor(proxy);
  try {
    return {
      httpAgent: new http.Agent({ ...agent, proxyEnv }),
      httpsAgent: new https.Agent({ ...agent, ...tls, proxyEnv }),
    };
  } catch (error: unknown) {
    // A URL that does not parse has no user info that a pattern can find, so the message leaves the URL out
    if ((error as NodeJS.ErrnoException).code !== "ERR_PROXY_INVALID_CONFIG") throw error;
    throw new Error("Invalid proxy URL");
  }
}
