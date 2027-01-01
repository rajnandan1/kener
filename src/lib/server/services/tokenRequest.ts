import axios from "axios";
import version from "../../version.js";
import { AxiosProxyConfig } from "../proxy.js";
import { MASKED_SECRET } from "../storedSecrets.js";
import { ApplySecretsToHeaders, GetRequiredSecrets, ReplaceAllOccurrences } from "../tool.js";
import type { TokenRequest } from "../types/monitor.js";

export const FORM = "application/x-www-form-urlencoded";
/** A kept token must outlive the page request that uses it. */
const EXPIRY_MARGIN_MS = 60_000;

const kept = new Map<string, { token: string; until: number }>();
// Checks that need a new token at the same time share one request: a server can cancel the older of two tokens.
// ken: only checks with the same timeout share it, so that none gets the result of another timeout. Monitors that
// differ in timeout alone can still each request a token.
const pending = new Map<string, Promise<string>>();

/** The monitor's own settings. `proxy` has its secrets in place already. */
interface Connection {
  timeout: number;
  proxy?: string;
  allowSelfSignedCert?: boolean;
  /** The monitor's resolved `$NAME` values, those of the proxy included, so that no error repeats one. */
  secrets?: Array<{ replace: string | undefined }>;
}

export class TokenRequestError extends Error {
  constructor(
    reason: string,
    readonly timedOut = false,
  ) {
    super(`Token request failed: ${reason}`.slice(0, 200));
  }
}

/** Takes out of a reason what a proxy or a token server can repeat: `$NAME` values and the user info of a URL. */
function redact(reason: string, values: Array<string | undefined>): string {
  const longestFirst = values.filter((value): value is string => !!value).sort((a, b) => b.length - a.length);
  for (const value of longestFirst) {
    for (const form of [value, encodeURIComponent(value)]) reason = reason.split(form).join(MASKED_SECRET);
  }
  return reason.replace(/([a-z][a-z\d+.-]*:\/\/)[^\s/?#]*@/gi, "$1");
}

const asObject = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

function parse(text: string): Record<string, unknown> {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return {};
  }
}

/** Returns a kept token, or a new one. A token equal to `refused` is never returned from memory. */
export async function GetAccessToken(
  request: TokenRequest,
  connection: Connection,
  refused?: string,
): Promise<{ token: string; reused: boolean }> {
  if (typeof request.url !== "string" || !request.url.trim()) throw new TokenRequestError("the token URL is missing");

  const secrets = GetRequiredSecrets(`${request.url} ${request.body ?? ""} ${JSON.stringify(request.headers ?? [])}`);
  const fill = (text: string, encode = (value: string) => value) =>
    secrets.reduce(
      (out, s) => (s.replace === undefined ? out : ReplaceAllOccurrences(out, s.find, encode(s.replace))),
      text,
    );

  const headers = ApplySecretsToHeaders(request.headers, secrets);
  const contentType = Object.entries(headers).find(([key]) => key.toLowerCase() === "content-type")?.[1] ?? FORM;
  const url = fill(request.url);
  // A secret with & or + would change the form fields, so a form body gets it percent-encoded.
  const body = fill(
    String(request.body ?? ""),
    contentType.toLowerCase().startsWith(FORM) ? encodeURIComponent : undefined,
  );
  const tokenPath = String(request.token_path ?? "").trim() || "access_token";

  const started = Date.now();
  for (const [key, entry] of kept) if (entry.until <= started) kept.delete(key);
  const key = JSON.stringify([url, headers, body, tokenPath, connection.proxy || "", !!connection.allowSelfSignedCert]);
  const entry = kept.get(key);
  if (entry && entry.token !== refused) return { token: entry.token, reused: true };

  const fail = (reason: string, timedOut = false) => {
    const values = [...secrets, ...(connection.secrets ?? [])].map((s) => s.replace);
    return new TokenRequestError(redact(reason, values), timedOut);
  };

  const requestToken = async () => {
    let response: { status: number; data: string };
    let signal: AbortSignal | undefined;
    try {
      // `timeout` limits silence only. The signal limits the whole request, which other checks can be waiting for.
      signal = AbortSignal.timeout(Number(connection.timeout) || 10000);
      response = await axios(url, {
        method: "POST",
        headers: { "User-Agent": `Kener/${version()}`, Accept: "application/json", "Content-Type": FORM, ...headers },
        data: body,
        timeout: connection.timeout,
        signal,
        // A 307 or 308 would send the client secret to another server.
        maxRedirects: 0,
        validateStatus: () => true,
        transformResponse: (r: string) => r,
        ...AxiosProxyConfig(connection.proxy, {}, { rejectUnauthorized: !connection.allowSelfSignedCert }),
      });
    } catch (err: unknown) {
      const { code, message = "network error" } = err as { code?: string; message?: string };
      // This message holds the proxy URL as it was typed. It need not parse, so `redact` can miss its password.
      if (code === "ERR_PROXY_INVALID_CONFIG") throw fail("invalid proxy URL");
      const timedOut = !!signal?.aborted || code === "ECONNABORTED" || message.includes("timeout");
      throw fail(timedOut ? `no answer after ${connection.timeout}ms` : message, timedOut);
    }

    const answer = parse(response.data);
    if (response.status < 200 || response.status >= 300) {
      const reason = [answer.error, answer.error_description].filter((part) => typeof part === "string").join(": ");
      throw fail(`HTTP ${response.status}${reason && ` ${reason}`}`);
    }
    const token = tokenPath.split(".").reduce<unknown>((value, name) => asObject(value)[name], answer);
    if (typeof token !== "string" || !token) throw fail(`the response has no text value at ${tokenPath}`);

    const until = started + Number(answer.expires_in) * 1000 - EXPIRY_MARGIN_MS;
    if (until > Date.now()) kept.set(key, { token, until });
    else kept.delete(key);
    return token;
  };

  const pendingKey = JSON.stringify([key, connection.timeout]);
  let shared = pending.get(pendingKey);
  if (!shared) {
    shared = requestToken().finally(() => pending.delete(pendingKey));
    pending.set(pendingKey, shared);
  }
  return { token: await shared, reused: false };
}
