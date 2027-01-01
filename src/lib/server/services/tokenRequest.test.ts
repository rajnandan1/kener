import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { GetAccessToken } from "./tokenRequest";

vi.mock("axios", () => ({ default: vi.fn() }));
const mockedAxios = vi.mocked(axios);

const connection = { timeout: 5000 };
const answer = (data: unknown, status = 200) => ({
  status,
  data: typeof data === "string" ? data : JSON.stringify(data),
});
const sentBody = () => (mockedAxios.mock.calls[0][1] as { data: string }).data;

beforeEach(() => {
  mockedAxios.mockReset();
  mockedAxios.mockResolvedValue(answer({ access_token: "t", expires_in: 3600 }));
});
afterEach(() => {
  delete process.env.KENER_VAR_SEC;
  vi.useRealTimers();
});

// Kept tokens live in the module, so each test has its own token URL.
describe("a kept token", () => {
  it("is used again until 60 seconds before it expires", async () => {
    vi.useFakeTimers();
    const request = { url: "https://auth.example.com/expiry" };
    await GetAccessToken(request, connection);
    vi.advanceTimersByTime(3539_000);
    expect(await GetAccessToken(request, connection)).toEqual({ token: "t", reused: true });
    vi.advanceTimersByTime(1_000);
    expect(await GetAccessToken(request, connection)).toEqual({ token: "t", reused: false });
    expect(mockedAxios).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["no expires_in", 2, {}],
    ["expires_in 60", 2, { expires_in: 60 }],
    ["expires_in as text", 1, { expires_in: "3600" }],
  ])("with %s sends %i token requests for 2 checks", async (name, requests, extra) => {
    mockedAxios.mockResolvedValue(answer({ access_token: "t", ...extra }));
    const request = { url: `https://auth.example.com/${encodeURIComponent(name)}` };
    await GetAccessToken(request, connection);
    await GetAccessToken(request, connection);
    expect(mockedAxios).toHaveBeenCalledTimes(requests);
  });

  it("belongs to one token request", async () => {
    const url = "https://auth.example.com/parts";
    await GetAccessToken({ url, body: "client_id=a" }, connection);
    await GetAccessToken({ url, body: "client_id=b" }, connection);
    expect(mockedAxios).toHaveBeenCalledTimes(2);
  });

  it("is shared by monitors that leave a setting off in different ways", async () => {
    const request = { url: "https://auth.example.com/shared" };
    await GetAccessToken(request, connection);
    await GetAccessToken(request, { ...connection, proxy: "", allowSelfSignedCert: false });
    expect(mockedAxios).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["headers", { headers: [{ key: "X-Tenant", value: "2" }] }, {}],
    ["token_path", { token_path: "token" }, {}],
    ["proxy", {}, { proxy: "http://proxy.internal:3128" }],
    ["allowSelfSignedCert", {}, { allowSelfSignedCert: true }],
  ])("is another one when %s differs", async (part, requestChange, connectionChange) => {
    mockedAxios.mockResolvedValue(answer({ access_token: "t", token: "t", expires_in: 3600 }));
    const request = { url: `https://auth.example.com/differs/${part}`, headers: [{ key: "X-Tenant", value: "1" }] };
    await GetAccessToken(request, connection);
    await GetAccessToken({ ...request, ...requestChange }, { ...connection, ...connectionChange });
    expect(mockedAxios).toHaveBeenCalledTimes(2);
  });

  it("is not returned after the page refused it", async () => {
    const request = { url: "https://auth.example.com/refused" };
    await GetAccessToken(request, connection);
    mockedAxios.mockResolvedValue(answer({ access_token: "t2", expires_in: 3600 }));
    expect(await GetAccessToken(request, connection, "t")).toEqual({ token: "t2", reused: false });
  });
});

describe("checks that start together", () => {
  const three = (url: string, refused?: string) =>
    Promise.all([1, 2, 3].map(() => GetAccessToken({ url }, connection, refused).catch((error) => error)));

  it("share one request, and an answer without expires_in is not kept", async () => {
    mockedAxios.mockResolvedValue(answer({ access_token: "t" }));
    const url = "https://auth.example.com/together";
    expect(await three(url)).toEqual(Array(3).fill({ token: "t", reused: false }));
    expect(mockedAxios).toHaveBeenCalledTimes(1);
    await GetAccessToken({ url }, connection);
    expect(mockedAxios).toHaveBeenCalledTimes(2);
  });

  it("share one request after the page refused the kept token", async () => {
    const url = "https://auth.example.com/together-refused";
    await GetAccessToken({ url }, connection);
    mockedAxios.mockClear();
    mockedAxios.mockResolvedValue(answer({ access_token: "t2", expires_in: 3600 }));
    expect(await three(url, "t")).toEqual(Array(3).fill({ token: "t2", reused: false }));
    expect(mockedAxios).toHaveBeenCalledTimes(1);
  });

  it("share one failure, and the next check asks again", async () => {
    mockedAxios.mockResolvedValueOnce(answer("", 500));
    const url = "https://auth.example.com/together-failed";
    const errors = await three(url);
    expect(errors.map((error) => error.message)).toEqual(Array(3).fill("Token request failed: HTTP 500"));
    expect(new Set(errors).size).toBe(1);
    expect(await GetAccessToken({ url }, connection)).toEqual({ token: "t", reused: false });
    expect(mockedAxios).toHaveBeenCalledTimes(2);
  });

  it("do not share a request when their timeouts differ", async () => {
    const request = { url: "https://auth.example.com/timeouts" };
    await Promise.all([GetAccessToken(request, { timeout: 1000 }), GetAccessToken(request, { timeout: 2000 })]);
    expect(mockedAxios).toHaveBeenCalledTimes(2);
  });
});

/** Starts a local server, and sends the next requests through the real axios. */
async function realServer(server: http.Server): Promise<number> {
  const { default: real } = await vi.importActual<{ default: typeof axios }>("axios");
  mockedAxios.mockImplementation(real as never);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

describe("the token request", () => {
  it("ends after the timeout when the server sends the answer slowly", async () => {
    // One byte every 100 ms never leaves the socket silent for 300 ms
    const server = http.createServer((_request, response) => {
      const drip = setInterval(() => response.write(" "), 100);
      const end = setTimeout(() => response.end(), 2000);
      response.on("close", () => (clearInterval(drip), clearTimeout(end)));
    });
    const port = await realServer(server);
    const error = await GetAccessToken({ url: `http://127.0.0.1:${port}/token` }, { timeout: 300 }).catch((e) => e);
    server.close();
    expect(error).toMatchObject({ message: "Token request failed: no answer after 300ms", timedOut: true });
  });

  it("is a form POST that follows no redirect", async () => {
    await GetAccessToken({ url: "https://auth.example.com/post" }, connection);
    expect(mockedAxios.mock.calls[0][1]).toMatchObject({
      method: "POST",
      maxRedirects: 0,
      timeout: 5000,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
  });

  it("percent-encodes a $NAME value in a form body, and only there", async () => {
    process.env.KENER_VAR_SEC = "a&b+c%";
    await GetAccessToken({ url: "https://auth.example.com/form", body: "s=$SEC&x=%20" }, connection);
    expect(sentBody()).toBe("s=a%26b%2Bc%25&x=%20");

    mockedAxios.mockClear();
    const headers = [{ key: "content-type", value: "application/json" }];
    await GetAccessToken({ url: "https://auth.example.com/json", headers, body: '{"s":"$SEC"}' }, connection);
    expect(sentBody()).toBe('{"s":"a&b+c%"}');
  });

  it("fills $NAME in the URL and in the headers", async () => {
    process.env.KENER_VAR_SEC = "s3";
    const headers = [{ key: "X-$SEC", value: "Bearer $SEC" }];
    await GetAccessToken({ url: "https://auth.example.com/$SEC/token", headers }, connection);
    expect(mockedAxios.mock.calls[0][0]).toBe("https://auth.example.com/s3/token");
    expect(mockedAxios.mock.calls[0][1]).toMatchObject({ headers: { "X-s3": "Bearer s3" } });
  });

  it("reads a nested token_path", async () => {
    mockedAxios.mockResolvedValue(answer({ data: { token: "nested" } }));
    const request = { url: "https://auth.example.com/nested", token_path: "data.token" };
    expect(await GetAccessToken(request, connection)).toMatchObject({ token: "nested" });
  });
});

describe("a failed token request", () => {
  const fail = (url: string) => GetAccessToken({ url }, connection).catch((error) => error);

  it("names the status and the error of the answer, in 200 characters at most", async () => {
    mockedAxios.mockResolvedValue(answer({ error: "invalid_client", error_description: "x".repeat(300) }, 401));
    const error = await fail("https://auth.example.com/denied");
    expect(error.message).toMatch(/^Token request failed: HTTP 401 invalid_client: x+$/);
    expect(error.message).toHaveLength(200);
  });

  it("never repeats the proxy password of a refused tunnel", async () => {
    const proxy = http.createServer();
    proxy.on("connect", (_request, socket) => socket.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n"));
    const port = await realServer(proxy);
    const request = { url: "https://auth.example.invalid/token" };
    const options = { timeout: 2000, proxy: `http://kener:p%40ss-word@127.0.0.1:${port}` };
    const error = await GetAccessToken(request, options).catch((e) => e);
    proxy.close();
    expect(error.message).toContain(`via http://127.0.0.1:${port}`);
    expect(error.message).not.toMatch(/kener|ss-word/);
  });

  it.each([
    ["a $NAME value", "no client a&b+c", "no client ********"],
    ["its form encoding", "got s=a%26b%2Bc", "got s=********"],
    ["a value of the monitor", "proxy login hunter22 refused", "proxy login ******** refused"],
    ["the user info of a URL", "see http://user:pw@p%40ss@host:1/x", "see http://host:1/x"],
    ["a value that the 200 characters would cut", `${"x".repeat(165)} a&b+c`, `${"x".repeat(165)} ********`],
  ])("takes %s out of the reason", async (name, description, shown) => {
    process.env.KENER_VAR_SEC = "a&b+c";
    mockedAxios.mockResolvedValue(answer({ error_description: description }, 401));
    const request = { url: `https://auth.example.com/${encodeURIComponent(name)}`, body: "s=$SEC" };
    const options = {
      ...connection,
      secrets: [{ replace: "hunter" }, { replace: "hunter22" }, { replace: "" }, { replace: undefined }],
    };
    const error = await GetAccessToken(request, options).catch((e) => e);
    expect(error.message).toBe(`Token request failed: HTTP 401 ${shown}`.slice(0, 200));
  });

  it("never repeats the password of a proxy URL that does not parse", async () => {
    mockedAxios.mockRejectedValue(
      Object.assign(new Error("Invalid proxy URL: http://user:pw@proxy:abc"), { code: "ERR_PROXY_INVALID_CONFIG" }),
    );
    expect((await fail("https://auth.example.com/proxy")).message).toBe("Token request failed: invalid proxy URL");
  });

  it("does not need a token URL to fail cleanly", async () => {
    expect((await fail(" ")).message).toBe("Token request failed: the token URL is missing");
    expect(mockedAxios).not.toHaveBeenCalled();
  });
});
