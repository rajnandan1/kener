<script lang="ts">
  import { getAdminI18n } from "$lib/admin-i18n/context";
  const { t: adminT } = getAdminI18n();

  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import { Spinner } from "$lib/components/ui/spinner/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as Dialog from "$lib/components/ui/dialog/index.js";
  import * as AlertDialog from "$lib/components/ui/alert-dialog/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import Plus from "@lucide/svelte/icons/plus";
  import Loader from "@lucide/svelte/icons/loader";
  import Copy from "@lucide/svelte/icons/copy";
  import Check from "@lucide/svelte/icons/check";
  import KeyIcon from "@lucide/svelte/icons/key";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { toast } from "svelte-sonner";
  import LocalTime from "$lib/components/LocalTime.svelte";
  import { onMount } from "svelte";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { permissions } from "$lib/allPerms.js";
  import { page } from "$app/state";
  interface ApiKey {
    id: number;
    name: string;
    masked_key: string;
    status: string;
    created_at: string;
  }

  let canIssueKeys = $derived(permissions.every((p) => page.data.userPermissions?.includes(p.id)));

  // State
  let apiKeys = $state<ApiKey[]>([]);
  let loading = $state(true);
  let creating = $state(false);
  let showCreateDialog = $state(false);
  let newAPIKeyName = $state("");
  let newKeyResp = $state<{ apiKey?: string }>({});
  let copied = $state(false);
  let deleteDialogOpen = $state(false);
  let keyToDelete = $state<ApiKey | null>(null);
  let deleting = $state(false);

  async function loadAPIKeys() {
    loading = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getAPIKeys", data: {} })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        apiKeys = result;
      }
    } catch (e) {
      toast.error($adminT("Failed to load API keys"));
    } finally {
      loading = false;
    }
  }

  async function createNewAPIKey() {
    if (!newAPIKeyName.trim()) {
      toast.error($adminT("Please enter a name for the API key"));
      return;
    }

    creating = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "createNewApiKey",
          data: { name: newAPIKeyName }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        newKeyResp = result;
        toast.success($adminT("API key created successfully"));
        loadAPIKeys();
        showCreateDialog = false;
        newAPIKeyName = "";
      }
    } catch (e) {
      toast.error($adminT("Failed to create API key"));
    } finally {
      creating = false;
    }
  }

  async function updateStatus(apiKey: ApiKey) {
    const newStatus = apiKey.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateApiKeyStatus",
          data: { id: apiKey.id, status: newStatus }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        apiKey.status = newStatus;
        apiKeys = [...apiKeys];
        toast.success(
          $adminT("API key {value1}", { value1: $adminT(newStatus === "ACTIVE" ? "activated" : "deactivated") })
        );
      }
    } catch (e) {
      toast.error($adminT("Failed to update API key status"));
    }
  }

  function openDeleteDialog(apiKey: ApiKey) {
    keyToDelete = apiKey;
    deleteDialogOpen = true;
  }

  async function deleteApiKey() {
    if (!keyToDelete) return;

    deleting = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "deleteApiKey",
          data: { id: keyToDelete.id }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("API key deleted successfully"));
        await loadAPIKeys();
      }
    } catch (e) {
      toast.error($adminT("Failed to delete API key"));
    } finally {
      deleting = false;
      deleteDialogOpen = false;
      keyToDelete = null;
    }
  }

  function copyKey() {
    if (newKeyResp.apiKey) {
      navigator.clipboard.writeText(newKeyResp.apiKey);
      copied = true;
      toast.success($adminT("API key copied to clipboard"));
      setTimeout(() => {
        copied = false;
      }, 2000);
    }
  }

  function dismissNewKey() {
    newKeyResp = {};
  }

  onMount(() => {
    loadAPIKeys();
  });
</script>

<div class="flex w-full flex-col gap-4 p-4">
  <!-- Breadcrumb -->

  <!-- Header with Create Button -->
  <div class="flex items-center justify-end gap-4">
    {#if !canIssueKeys}
      <p class="text-muted-foreground text-sm">
        {$adminT("To create a key or turn one back on, you must hold every permission, as the admin role does.")}
      </p>
    {/if}
    <Button disabled={!canIssueKeys} onclick={() => (showCreateDialog = true)}>
      <Plus class="h-4 w-4" />
      {$adminT("Create New API Key")}
    </Button>
  </div>

  <!-- New Key Alert -->
  {#if newKeyResp.apiKey}
    <Card.Root class="border-green-600 bg-green-50 dark:bg-green-950/20">
      <Card.Content class="">
        <div class="flex items-start gap-3">
          <div class="flex-1">
            <p class="font-medium text-green-800 dark:text-green-200">{$adminT("🎉 API Key Created Successfully")}</p>
            <div class="relative mt-2">
              <code class="bg-background block rounded-md border px-4 py-2 pr-12 font-mono text-sm">
                {newKeyResp.apiKey}
              </code>
              <Button
                aria-label={copied ? $adminT("Copied") : $adminT("Copy API key")}
                size="icon"
                variant="ghost"
                class="absolute top-1/2 right-2 h-7 w-7 -translate-y-1/2"
                onclick={copyKey}
              >
                {#if copied}
                  <Check class="h-4 w-4 text-green-500" />
                {:else}
                  <Copy class="h-4 w-4" />
                {/if}
              </Button>
            </div>
            <p class="text-muted-foreground mt-2 text-xs">
              {$adminT("Your new API key has been created. It will")}
              <strong class="uppercase underline">{$adminT("not be shown again")}</strong>{$adminT(
                ", so make sure to save it."
              )}
            </p>
          </div>
          <Button size="sm" variant="ghost" onclick={dismissNewKey}>{$adminT("Dismiss")}</Button>
        </div>
      </Card.Content>
    </Card.Root>
  {/if}

  <!-- API Keys Table -->
  <Card.Root>
    <Card.Content class="p-0">
      {#if loading}
        <div class="flex items-center justify-center py-12">
          <Spinner class="h-6 w-6" />
        </div>
      {:else if apiKeys.length === 0}
        <div class="text-muted-foreground py-12 text-center">
          <KeyIcon class="mx-auto mb-4 h-12 w-12 opacity-50" />
          <p>{$adminT("No API keys found")}</p>
          <p class="text-sm">{$adminT("Create your first API key to get started")}</p>
        </div>
      {:else}
        <Table.Root class="p-4">
          <Table.Header>
            <Table.Row>
              <Table.Head class="pl-4">{$adminT("Name")}</Table.Head>
              <Table.Head>{$adminT("Key")}</Table.Head>
              <Table.Head>{$adminT("Created At")}</Table.Head>
              <Table.Head class="pr-4 text-right">{$adminT("Status")}</Table.Head>
              <Table.Head class="pr-4 text-right">{$adminT("Actions")}</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each apiKeys as apiKey (apiKey.id)}
              <Table.Row>
                <Table.Cell class="pl-4 font-medium">{apiKey.name}</Table.Cell>
                <Table.Cell>
                  <code class="text-muted-foreground text-xs">
                    {apiKey.masked_key.slice(-32)}
                  </code>
                </Table.Cell>
                <Table.Cell class="text-muted-foreground text-sm">
                  <LocalTime value={apiKey.created_at} format="MMM d, yyyy HH:mm" />
                </Table.Cell>
                <Table.Cell class="pr-4 text-right">
                  <div class="flex items-center justify-end gap-2">
                    <span class="text-muted-foreground text-xs">
                      {apiKey.status === "ACTIVE" ? $adminT("Active") : $adminT("Inactive")}
                    </span>
                    <Switch
                      checked={apiKey.status === "ACTIVE"}
                      disabled={apiKey.status !== "ACTIVE" && !canIssueKeys}
                      onCheckedChange={() => updateStatus(apiKey)}
                    />
                  </div>
                </Table.Cell>
                <Table.Cell class="pr-4 text-right">
                  <Button
                    variant="destructive"
                    disabled={!page.data.userPermissions?.includes("api_keys.delete")}
                    size="sm"
                    onclick={() => openDeleteDialog(apiKey)}
                  >
                    <Trash2 class="h-4 w-4" />
                    {$adminT("Delete")}
                  </Button>
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      {/if}
    </Card.Content>
  </Card.Root>
</div>
<Dialog.Root bind:open={showCreateDialog}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>{$adminT("Create a new API Key")}</Dialog.Title>
      <Dialog.Description>
        {$adminT(
          "API keys are used to authenticate your requests to the API. They are unique to your account and should be kept secret."
        )}
      </Dialog.Description>
    </Dialog.Header>
    <form
      onsubmit={(e) => {
        e.preventDefault();
        createNewAPIKey();
      }}
    >
      <div class="grid gap-4 py-4">
        <div class="grid gap-2">
          <Label for="newAPIKeyName">{$adminT("Name")}</Label>
          <Input id="newAPIKeyName" bind:value={newAPIKeyName} placeholder={$adminT("eg. My API Key")} required />
        </div>
      </div>
      <Dialog.Footer>
        <Button type="button" variant="outline" onclick={() => (showCreateDialog = false)}>{$adminT("Cancel")}</Button>
        <Button type="submit" disabled={creating}>
          {#if creating}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Create")}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={deleteDialogOpen}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>{$adminT("Delete API Key")}</AlertDialog.Title>
      <AlertDialog.Description>
        {$adminT('Are you sure you want to delete API key "{value1}"? This action cannot be undone.', {
          value1: keyToDelete?.name ?? ""
        })}
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel disabled={deleting}>{$adminT("Cancel")}</AlertDialog.Cancel>
      <AlertDialog.Action onclick={deleteApiKey} disabled={deleting}>
        {#if deleting}
          <Spinner class="h-4 w-4" />
        {/if}
        {$adminT("Delete")}
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
