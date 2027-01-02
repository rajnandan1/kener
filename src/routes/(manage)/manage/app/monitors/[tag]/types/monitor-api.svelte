<script lang="ts">
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Textarea } from "$lib/components/ui/textarea/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import Plus from "@lucide/svelte/icons/plus";
  import X from "@lucide/svelte/icons/x";
  import { DefaultAPIEval } from "$lib/anywhere.js";
  import CodeMirror from "svelte-codemirror-editor";
  import { javascript } from "@codemirror/lang-javascript";
  import { githubLight, githubDark } from "@uiw/codemirror-theme-github";
  import { mode } from "mode-watcher";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let { data = $bindable() }: { data: any } = $props();

  // Initialize defaults if not set
  if (!data.url) data.url = "";
  if (!data.method) data.method = "GET";
  if (!data.headers) data.headers = [];
  if (!data.body) data.body = "";
  if (!data.timeout) data.timeout = 10000;
  if (!data.eval) data.eval = DefaultAPIEval;
  if (data.allowSelfSignedCert === undefined) data.allowSelfSignedCert = false;

  if (data.follow_redirects === undefined) data.follow_redirects = true;
  if (data.max_redirects === undefined) data.max_redirects = 5;

  const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

  type Headers = Array<{ key: string; value: string }>;
  type HeaderOwner = { headers?: Headers };

  function addHeader(request: HeaderOwner) {
    request.headers = [...(request.headers || []), { key: "", value: "" }];
  }

  function removeHeader(request: HeaderOwner, index: number) {
    request.headers = request.headers?.filter((_, i) => i !== index);
  }

  // Off removes the key: the server refuses a token request without a url
  function setTokenRequest(on: boolean) {
    if (!on) {
      delete data.token_request;
      return;
    }
    data.token_request = {
      url: "",
      headers: [],
      body: "grant_type=client_credentials&client_id=$OAUTH_CLIENT_ID&client_secret=$OAUTH_CLIENT_SECRET",
      token_path: "access_token"
    };
  }

  const isPlainHttp = (url: string | undefined) => /^http:\/\//i.test(url ?? "");
  const hasReference = (request: HeaderOwner & { url?: string; body?: string }) =>
    /\$\w+/.test(`${request.url} ${request.body || ""} ${JSON.stringify(request.headers || [])}`);

  // Warn when a $SECRET env reference or an access token would travel over plain http: to an http:// target, an
  // http:// token URL, or an http:// proxy (credentials embedded in the proxy url).
  const secretsOverHttp = $derived(
    (isPlainHttp(data.url) && (!!data.token_request || hasReference(data))) ||
      (isPlainHttp(data.token_request?.url) && hasReference(data.token_request)) ||
      (isPlainHttp(data.proxy) && /\$\w+/.test(data.proxy))
  );
</script>

{#snippet headerRows(request: HeaderOwner, title: string, name: string)}
  <div>
    <div class="mb-2 flex items-center justify-between">
      <Label>{title}</Label>
      <Button variant="outline" size="sm" onclick={() => addHeader(request)} aria-label="Add {name}">
        <Plus class="mr-1 size-4" />
        Add Header
      </Button>
    </div>
    {#if request.headers && request.headers.length > 0}
      <div class="space-y-2">
        {#each request.headers as header, index (index)}
          <div class="flex items-center gap-2">
            <Input bind:value={header.key} placeholder="Header Key" aria-label="{name} key" class="flex-1" />
            <Input bind:value={header.value} placeholder="Header Value" aria-label="{name} value" class="flex-1" />
            <Button variant="ghost" size="icon" onclick={() => removeHeader(request, index)} aria-label="Remove {name}">
              <X class="size-4" />
            </Button>
          </div>
        {/each}
      </div>
    {/if}
  </div>
{/snippet}

<div class="space-y-4">
  <div class="grid grid-cols-4 gap-4">
    <div class="col-span-3 flex flex-col gap-2">
      <Label for="api-url">URL <span class="text-destructive">*</span></Label>
      <Input id="api-url" bind:value={data.url} placeholder="https://api.example.com/health" />
      {#if secretsOverHttp}
        <p class="text-xs text-amber-600 dark:text-amber-400">
          $SECRET values or the access token are sent in cleartext — the URL, token URL or proxy uses plain http://. Use
          https:// unless the endpoint is on a trusted network.
        </p>
      {/if}
    </div>
    <div class="col-span-1 flex flex-col gap-2">
      <Label for="api-method">Method</Label>
      <Select.Root
        type="single"
        value={data.method}
        onValueChange={(v) => {
          if (v) data.method = v;
        }}
      >
        <Select.Trigger id="api-method" class="w-full">
          {data.method}
        </Select.Trigger>
        <Select.Content>
          {#each methods as method (method)}
            <Select.Item value={method}>{method}</Select.Item>
          {/each}
        </Select.Content>
      </Select.Root>
    </div>
  </div>

  <div class="flex flex-col gap-2">
    <Label for="api-timeout">Timeout (ms)</Label>
    <Input id="api-timeout" type="number" bind:value={data.timeout} placeholder="10000" />
  </div>

  <div class="flex flex-col gap-2">
    <Label for="api-proxy">Proxy URL</Label>
    <Input id="api-proxy" bind:value={data.proxy} placeholder="http://user:$PROXY_PASS@proxy.internal:3128" />
    <p class="text-muted-foreground text-xs">Leave empty to use HTTP_PROXY / HTTPS_PROXY from the environment.</p>
  </div>

  {@render headerRows(data, "Headers", "header")}

  {#if data.method !== "GET" && data.method !== "HEAD"}
    <div class="flex flex-col gap-2">
      <Label for="api-body">Request Body</Label>
      <Textarea id="api-body" bind:value={data.body} placeholder={'{"key": "value"}'} rows={4} />
    </div>
  {/if}

  <div class="flex flex-col gap-2">
    <div class="flex items-center space-x-2">
      <Switch id="api-token-request" bind:checked={() => !!data.token_request, setTokenRequest} />
      <Label for="api-token-request">Get an access token first</Label>
    </div>
    <p class="text-muted-foreground text-xs">
      Kener sends this request before each check that needs a new token, and adds the token to the check as
      "Authorization: Bearer &lt;token&gt;". To put the token in a different place, write {"{{token}}"} in the URL, a header
      or the body above.
    </p>
  </div>

  {#if data.token_request}
    <div class="space-y-4 rounded-md border p-4">
      <div class="flex flex-col gap-2">
        <Label for="api-token-url">Token URL <span class="text-destructive">*</span></Label>
        <Input
          id="api-token-url"
          bind:value={data.token_request.url}
          placeholder="https://auth.example.com/oauth/token"
        />
      </div>

      {@render headerRows(data.token_request, "Token Request Headers", "token request header")}

      <div class="flex flex-col gap-2">
        <Label for="api-token-body">Token Request Body</Label>
        <Textarea id="api-token-body" bind:value={data.token_request.body} rows={3} />
        <p class="text-muted-foreground text-xs">
          $NAME reads the environment variable KENER_VAR_NAME. For a JSON body, add the header Content-Type:
          application/json.
        </p>
      </div>

      <div class="flex flex-col gap-2">
        <Label for="api-token-path">Token Field</Label>
        <Input id="api-token-path" bind:value={data.token_request.token_path} placeholder="access_token" />
        <p class="text-muted-foreground text-xs">
          Where the token is in the JSON answer. Use dots for nested keys, for example data.token.
        </p>
      </div>
    </div>
  {/if}

  <div class="flex items-center space-x-2">
    <Switch id="api-self-signed" bind:checked={data.allowSelfSignedCert} />
    <Label for="api-self-signed">Allow Self-Signed Certificates</Label>
  </div>

  <div class="flex items-center space-x-2">
    <Switch id="api-follow-redirects" bind:checked={data.follow_redirects} />
    <Label for="api-follow-redirects">Follow Redirects</Label>
  </div>

  <div class="flex flex-col gap-2">
    <Label for="api-max-redirects">Max Redirects</Label>
    <Input
      id="api-max-redirects"
      type="number"
      min="0"
      max="20"
      step="1"
      bind:value={data.max_redirects}
      disabled={!data.follow_redirects}
    />
  </div>

  <div class="flex flex-col gap-2">
    <Label for="api-eval">Custom Eval Function</Label>
    <div class="rounded-md border">
      <CodeMirror
        bind:value={data.eval}
        lang={javascript()}
        theme={mode.current === "dark" ? githubDark : githubLight}
        styles={{
          "&": {
            fontSize: "14px",
            height: "300px"
          }
        }}
      />
    </div>
    <p class="text-muted-foreground mt-1 text-xs">
      Function receives (statusCode, responseTime, responseRaw, modules) and should return {`{ status, latency }`}. A
      changed function runs in a sandbox with no Node.js features such as fetch or process.
    </p>
  </div>
</div>
