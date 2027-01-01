import axios, { type AxiosRequestConfig } from "axios";
import { GetRequiredSecrets, ReplaceAllOccurrences, ApplySecretsToHeaders } from "../tool.js";
import GC from "../../global-constants.js";
import { DefaultAPIEval } from "../../anywhere.js";
import version from "../../version.js";
import { AxiosProxyConfig, RedactErrorText } from "../proxy.js";
import { performance } from "node:perf_hooks";
import { RunMonitorEval } from "./evalSandbox.js";
import { FORM, GetAccessToken, TokenRequestError } from "./tokenRequest.js";
import type { ApiMonitor, EvalResponse, MonitoringResult } from "../types/monitor.js";

class ApiCall {
  monitor: ApiMonitor;
  envSecrets: Array<{ find: string; replace: string | undefined }>;

  constructor(monitor: ApiMonitor) {
    this.monitor = monitor;
    // Read type_data defensively: a malformed monitor (missing type_data) must
    // be reported by execute() as an ERROR result, so the constructor must not
    // throw before execute() ever runs.
    const td = monitor.type_data;
    this.envSecrets = GetRequiredSecrets(
      `${td?.url ?? ""} ${td?.body || ""} ${td?.proxy ?? ""} ${JSON.stringify(td?.headers || [])}`,
    );
  }

  async execute(): Promise<MonitoringResult> {
    // Malformed config (missing type_data) must record a result, not throw out
    // of the worker and leave a gap in the timeline.
    if (!this.monitor.type_data) {
      return {
        status: GC.DOWN,
        latency: null,
        type: GC.ERROR,
        error_message: "API monitor is missing configuration",
      };
    }

    const {
      url: rawUrl,
      body: rawBody,
      headers: rawHeaders,
      method,
      token_request: tokenRequest,
    } = this.monitor.type_data;
    const timeout = this.monitor.type_data.timeout || 10000;
    const monitorEval = !!this.monitor.type_data.eval ? this.monitor.type_data.eval : DefaultAPIEval;

    let proxy = this.monitor.type_data.proxy;
    for (const secret of this.envSecrets) {
      if (secret.replace === undefined || !proxy) continue;
      proxy = ReplaceAllOccurrences(proxy, secret.find, secret.replace);
    }

    const tokenIsPlaced = [rawUrl, rawBody, rawHeaders].some((part) => JSON.stringify(part)?.includes("{{token}}"));

    const sendPageRequest = async (token?: string) => {
      // The token goes in last, so that a `$` in it is never read as a reference.
      const secrets =
        token === undefined ? this.envSecrets : [...this.envSecrets, { find: "{{token}}", replace: token }];

      let axiosHeaders: Record<string, string> = {};
      axiosHeaders["User-Agent"] = `Kener/${version()}`;
      axiosHeaders["Accept"] = "*/*";

      let body = rawBody;
      let url = rawUrl;
      for (const secret of this.envSecrets) {
        if (secret.replace === undefined) continue;
        // The API can store a JSON object as the body, which axios sends as it is
        if (typeof body === "string" && body) {
          body = ReplaceAllOccurrences(body, secret.find, secret.replace);
        }
        if (!!url) {
          url = ReplaceAllOccurrences(url, secret.find, secret.replace);
        }
      }
      // Substitute secrets into each header key/value individually - never into a
      // JSON blob, which a secret value could corrupt and drop the whole set.
      axiosHeaders = { ...axiosHeaders, ...ApplySecretsToHeaders(rawHeaders, secrets) };
      if (token !== undefined) {
        // A `+` or `&` of the token would change the query of the URL
        if (url) url = ReplaceAllOccurrences(url, "{{token}}", encodeURIComponent(token));
        const isForm = Object.entries(axiosHeaders).some(
          ([name, value]) => name.toLowerCase() === "content-type" && value.toLowerCase().startsWith(FORM),
        );
        if (typeof body === "string") {
          // The same two characters would change the fields of a form body
          body = ReplaceAllOccurrences(body, "{{token}}", isForm ? encodeURIComponent(token) : token);
        } else if (body) {
          const inJson = JSON.stringify(token).slice(1, -1);
          body = JSON.parse(ReplaceAllOccurrences(JSON.stringify(body), "{{token}}", inJson));
        }
      }

      if (token !== undefined && !tokenIsPlaced) {
        for (const name of Object.keys(axiosHeaders)) {
          if (name.toLowerCase() === "authorization") delete axiosHeaders[name];
        }
        axiosHeaders["Authorization"] = `Bearer ${token}`;
      }
      // Axios turns a `user:password@` of the URL into an Authorization header that replaces the one with the token
      if (token !== undefined && url && Object.keys(axiosHeaders).some((n) => n.toLowerCase() === "authorization")) {
        url = url.replace(/^(\s*https?:\/\/)[^/?#]*@/i, "$1");
      }

      const followRedirects = this.monitor.type_data.follow_redirects ?? true;

      const maxRedirects = this.monitor.type_data.max_redirects ?? 5;

      const options: AxiosRequestConfig = {
        method: method,
        headers: axiosHeaders,
        timeout: timeout,
        transformResponse: (r: string) => r,
        maxRedirects: followRedirects ? maxRedirects : 0,
        validateStatus: () => true,
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
      };

      if (!!body) {
        options.data = body;
      }
      let statusCode = 500;
      let latency = 0;
      let errorMessage = "";
      let resp = "";
      let timeoutError = false;
      const start = performance.now();
      try {
        // A proxy URL that does not parse throws here, so it fails like any other request
        const agents = AxiosProxyConfig(
          proxy,
          { keepAlive: true, keepAliveMsecs: 30000, maxSockets: 50, maxFreeSockets: 10, timeout },
          { rejectUnauthorized: !this.monitor.type_data.allowSelfSignedCert },
        );
        let data = await axios(url, { ...options, ...agents });
        statusCode = data.status;
        resp = data.data;
      } catch (err: unknown) {
        const error = err as {
          code?: string;
          message?: string;
          response?: { status?: number; data?: string };
        };
        const values = [...this.envSecrets.map((s) => s.replace), token];
        const message = RedactErrorText(error.message || "", values);
        errorMessage = message || "Unknown error";
        // Better timeout detection
        if (error.code === "ECONNABORTED" || (error.message && error.message.includes("timeout"))) {
          timeoutError = true;
          errorMessage = "Request timed out";
        }

        if (error.response?.status !== undefined) {
          statusCode = error.response.status;
        }
        if (error.response?.data !== undefined) {
          resp = error.response.data;
        } else {
          resp = message;
        }
      } finally {
        const end = performance.now();
        latency = Math.round(end - start);
        if (resp === undefined || resp === null) {
          resp = "";
        }
      }

      return { statusCode, latency, resp, errorMessage, timeoutError };
    };

    let page: Awaited<ReturnType<typeof sendPageRequest>>;
    if (!tokenRequest) {
      page = await sendPageRequest();
    } else {
      const { allowSelfSignedCert } = this.monitor.type_data;
      const connection = { timeout, proxy, allowSelfSignedCert, secrets: this.envSecrets };
      try {
        let access = await GetAccessToken(tokenRequest, connection);
        page = await sendPageRequest(access.token);
        // The server can revoke a kept token before it expires.
        if (page.statusCode === 401 && access.reused) {
          access = await GetAccessToken(tokenRequest, connection, access.token);
          page = await sendPageRequest(access.token);
        }
      } catch (error: unknown) {
        if (!(error instanceof TokenRequestError)) throw error;
        return {
          status: GC.DOWN,
          latency: null,
          type: error.timedOut ? GC.TIMEOUT : GC.ERROR,
          error_message: error.message,
        };
      }
    }
    const { statusCode, latency, resp, timeoutError } = page;
    let { errorMessage } = page;

    let evalResp: EvalResponse;
    try {
      evalResp = await RunMonitorEval(monitorEval, [statusCode, latency, resp]);
      evalResp.type = GC.REALTIME;
      if (evalResp.latency === undefined) {
        errorMessage += " | Eval 'latency' must be a number. Using measured latency instead";
        evalResp.latency = latency;
      }
    } catch (error: unknown) {
      errorMessage += ` | ${error instanceof Error ? error.message : String(error)}`;
      evalResp = { status: GC.DOWN, latency, type: GC.ERROR };
    }

    let toWrite: MonitoringResult = {
      status: GC.DOWN,
      latency: latency,
      type: GC.ERROR,
      error_message: errorMessage,
    };
    if (evalResp.status !== undefined && evalResp.status !== null) {
      toWrite.status = evalResp.status;
    }
    if (evalResp.latency !== undefined && evalResp.latency !== null) {
      toWrite.latency = evalResp.latency;
    }
    if (evalResp.type !== undefined && evalResp.type !== null) {
      toWrite.type = evalResp.type;
    }
    if (timeoutError) {
      toWrite.type = GC.TIMEOUT;
    }

    return toWrite;
  }
}

export default ApiCall;
