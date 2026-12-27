<script lang="ts">
  import { getAdminI18n } from "$lib/admin-i18n/context";
  const { t: adminT } = getAdminI18n();

  import * as Card from "$lib/components/ui/card/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import * as Dialog from "$lib/components/ui/dialog/index.js";
  import * as Sheet from "$lib/components/ui/sheet/index.js";
  import * as Alert from "$lib/components/ui/alert/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { buttonVariants } from "$lib/components/ui/button/index.js";
  import GC from "$lib/global-constants";

  import { Badge } from "$lib/components/ui/badge/index.js";
  import { Spinner } from "$lib/components/ui/spinner/index.js";
  import UsersIcon from "@lucide/svelte/icons/users";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SettingsIcon from "@lucide/svelte/icons/settings";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import CheckCheckIcon from "@lucide/svelte/icons/check-check";
  import MailWarningIcon from "@lucide/svelte/icons/mail-warning";
  import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import EyeClosedIcon from "@lucide/svelte/icons/eye-closed";
  import EyeOpenIcon from "@lucide/svelte/icons/eye";
  import * as Tooltip from "$lib/components/ui/tooltip/index.js";
  import { toast } from "svelte-sonner";
  import LocalTime from "$lib/components/LocalTime.svelte";
  import { onMount } from "svelte";
  import type { UserRecordDashboard, UserRecordPublic, RoleRecord } from "$lib/server/types/db.js";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";

  // Types
  interface NewUser {
    name: string;
    email: string;
    role_ids: string[];
  }

  interface EditUser extends UserRecordDashboard {
    actions: {
      sendingVerificationEmail: boolean;
      resendingInvitation: boolean;
      updatingRole: boolean;
      deactivatingUser: boolean;
      activatingUser: boolean;
    };
  }

  interface PageData {
    userDb: UserRecordPublic;
    userPermissions: string[];
    canSendEmail: boolean;
  }

  let { data }: { data: PageData } = $props();

  // Derived from data
  let currentUser = $derived(data.userDb);
  let userPermissions = $derived(data.userPermissions);
  let canSendEmail = $derived(data.canSendEmail);

  function hasPermission(perm: string): boolean {
    return userPermissions.includes(perm);
  }

  // State
  let loading = $state(true);
  let users = $state<UserRecordDashboard[]>([]);
  let roles = $state<RoleRecord[]>([]);
  let page = $state(1);
  let limit = $state(10);
  let total = $state(0);
  let totalPages = $state(0);
  let statusFilter = $state<"ACTIVE" | "INACTIVE">("ACTIVE");

  // Add user modal state
  let showAddUserDialog = $state(false);
  let creatingUser = $state(false);
  let creatingUserError = $state("");
  let newUser = $state<NewUser>({
    name: "",
    email: "",
    role_ids: []
  });

  // Edit user sheet state
  let showSettingsSheet = $state(false);
  let toEditUser = $state<EditUser | null>(null);
  let manualUpdateError = $state("");
  let manualSuccess = $state("");
  let sendingSelfVerification = $state(false);

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  function normalizeName(name: string): string {
    return name.trim().replace(/\s+/g, " ");
  }

  // Fetch users
  async function fetchUsers() {
    loading = true;
    try {
      const res = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "getUsers",
          data: { page, limit, is_active: statusFilter === "ACTIVE" ? 1 : 0 }
        })
      });
      const result = await res.json();
      if (!result.error) {
        users = result.users || [];
        total = result.total || 0;
        totalPages = Math.ceil(total / limit);
      }
    } catch (error) {
      console.error("Error fetching users:", error);
      toast.error($adminT("Failed to load users"));
    } finally {
      loading = false;
    }
  }

  // Create new user
  async function createNewUser() {
    creatingUserError = "";

    const normalizedName = normalizeName(newUser.name);
    const normalizedEmail = normalizeEmail(newUser.email);

    if (!normalizedName) {
      creatingUserError = "Name cannot be empty";
      return;
    }
    if (normalizedName.length < 2) {
      creatingUserError = "Name must be at least 2 characters";
      return;
    }
    if (normalizedName.length > 100) {
      creatingUserError = "Name must be less than 100 characters";
      return;
    }
    if (!normalizedEmail) {
      creatingUserError = "Email cannot be empty";
      return;
    }
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      creatingUserError = "Please enter a valid email address";
      return;
    }
    if (newUser.role_ids.length === 0) {
      creatingUserError = "At least one role must be selected";
      return;
    }

    creatingUser = true;

    try {
      const res = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "createNewUser",
          data: {
            ...newUser,
            name: normalizedName,
            email: normalizedEmail
          }
        })
      });
      const result = await res.json();

      if (result.error) {
        creatingUserError = result.error;
        // The user can exist even though the request failed, when only the invitation email failed.
        await fetchUsers();
      } else {
        users = [...users, result];
        showAddUserDialog = false;
        resetNewUser();
        toast.success($adminT("User invited successfully"));
      }
    } catch (error) {
      creatingUserError = "Error while creating user";
    } finally {
      creatingUser = false;
    }
  }

  function resetNewUser() {
    newUser = {
      name: "",
      email: "",
      role_ids: []
    };
  }

  // Open settings for a user
  function openSettingsSheet(user: UserRecordDashboard) {
    toEditUser = {
      ...JSON.parse(JSON.stringify(user)),
      actions: {
        sendingVerificationEmail: false,
        resendingInvitation: false,
        updatingRole: false,
        deactivatingUser: false,
        activatingUser: false
      }
    };
    manualUpdateError = "";
    manualSuccess = "";
    showSettingsSheet = true;
  }

  // Resend invitation email
  async function resendInvitationEmail(email: string): Promise<boolean> {
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resendInvitation",
          data: { email }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
        return false;
      }
      toast.success($adminT("Invitation email resent"));
      return true;
    } catch (error) {
      toast.error($adminT("Failed to resend invitation email"));
      return false;
    }
  }

  // Send verification email
  async function sendVerificationEmail(id: number) {
    sendingSelfVerification = true;
    try {
      const res = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sendVerificationEmail",
          data: { toId: id }
        })
      });
      const result = await res.json();
      if (!res.ok || result.error) {
        throw new Error(result.error || "Failed to send verification email");
      }
      toast.success($adminT("Verification email sent"));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to send verification email";
      toast.error($adminT(message));
    } finally {
      sendingSelfVerification = false;
    }
  }

  // Manual update user data
  async function manualUpdateData(updateType: string, changes: { is_active?: number } = {}) {
    if (!toEditUser) return;

    manualUpdateError = "";
    manualSuccess = "";

    try {
      const res = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "manualUpdate",
          data: { ...toEditUser, ...changes, updateType }
        })
      });
      const result = await res.json();

      if (result.error) {
        manualUpdateError = result.error;
      } else {
        users = users.map((user) => (user.id === toEditUser!.id ? result : user));
        manualSuccess = "User details updated successfully";

        // Update toEditUser with the result
        toEditUser = {
          ...result,

          actions: toEditUser.actions
        };
      }
    } catch (error) {
      manualUpdateError = "Error while updating user";
    }
  }

  // Pagination
  function goToPage(newPage: number) {
    page = newPage;
    fetchUsers();
  }

  // Role badge variant by precedence: admin > editor > others
  function getRoleBadgeVariant(roleIds: string[]): "default" | "secondary" | "outline" {
    if (roleIds.includes("admin")) return "default";
    if (roleIds.includes("editor")) return "secondary";
    return "outline";
  }

  let activeRoles = $derived(roles.filter((r) => r.status === "ACTIVE"));

  // Fetch roles
  async function fetchRoles() {
    try {
      const res = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getRoles", data: {} })
      });
      const result = await res.json();
      if (!result.error) {
        roles = result;
      }
    } catch {
      toast.error($adminT("Failed to load roles"));
    }
  }

  function toggleRole(roleId: string, currentList: string[]): string[] {
    if (currentList.includes(roleId)) {
      return currentList.filter((r) => r !== roleId);
    } else {
      return [...currentList, roleId];
    }
  }

  // Initial load
  onMount(() => {
    fetchUsers();
    fetchRoles();
  });
</script>

<div class="container mx-auto space-y-6 py-6">
  <!-- Header -->
  <div class="flex items-center justify-between">
    <div class="flex items-center gap-1">
      <Button
        variant={statusFilter === "ACTIVE" ? "default" : "outline"}
        size="sm"
        onclick={() => {
          statusFilter = "ACTIVE";
          page = 1;
          fetchUsers();
        }}
      >
        {$adminT("Active")}
      </Button>
      <Button
        variant={statusFilter === "INACTIVE" ? "default" : "outline"}
        size="sm"
        onclick={() => {
          statusFilter = "INACTIVE";
          page = 1;
          fetchUsers();
        }}
      >
        {$adminT("Inactive")}
      </Button>
    </div>
    <div class="flex items-center gap-2">
      {#if loading}
        <Spinner class="size-5" />
      {/if}
      {#if hasPermission("users.write")}
        {#if !canSendEmail}
          <p class="text-muted-foreground max-w-xs text-xs">
            {$adminT("Email service not configured. Cannot invite new users.")}
            <a href={`${GC.DOCS_URL}/v4/setup/email-setup`} target="_blank" class="text-blue-500 underline">
              {$adminT("Read the email setup documentation")}</a
            >.
          </p>
        {/if}
        <Button onclick={() => (showAddUserDialog = true)} disabled={!canSendEmail}>
          <PlusIcon class="h-4 w-4" />
          {$adminT("Add User")}
        </Button>
      {/if}
    </div>
  </div>

  <!-- Users Table -->
  <div class="ktable rounded-xl border">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>{$adminT("Name")}</Table.Head>
          <Table.Head>{$adminT("Email")}</Table.Head>
          <Table.Head class="text-center">{$adminT("Auth")}</Table.Head>
          <Table.Head class="text-center">{$adminT("Verified")}</Table.Head>
          <Table.Head>{$adminT("Role")}</Table.Head>
          <Table.Head>{$adminT("Status")}</Table.Head>
          <Table.Head class="w-20 text-center">{$adminT("Actions")}</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#if loading && users.length === 0}
          <Table.Row>
            <Table.Cell colspan={7} class="py-8 text-center">
              <div class="flex items-center justify-center gap-2">
                <Spinner class="size-4" />
                <span class="text-muted-foreground text-sm">{$adminT("Loading users...")}</span>
              </div>
            </Table.Cell>
          </Table.Row>
        {:else if users.length === 0}
          <Table.Row>
            <Table.Cell colspan={7} class="text-muted-foreground py-8 text-center"
              >{$adminT("No users found.")}</Table.Cell
            >
          </Table.Row>
        {:else}
          {#each users as user (user.id)}
            <Table.Row class={currentUser.id === user.id ? "bg-muted/50" : ""}>
              <Table.Cell class="font-medium"
                >{user.name}{#if currentUser.id === user.id}
                  <Badge variant="outline" class="ml-1 text-[10px]">{$adminT("You")}</Badge>{/if}</Table.Cell
              >
              <Table.Cell>{user.email}</Table.Cell>
              <Table.Cell class="text-center">
                <Badge variant={user.auth_provider === GC.AUTH_PROVIDER_OIDC ? "default" : "outline"}>
                  {user.auth_provider === GC.AUTH_PROVIDER_OIDC ? "OIDC" : $adminT("Local")}
                </Badge>
              </Table.Cell>
              <Table.Cell class="text-center">
                {#if user.is_verified || user.auth_provider === GC.AUTH_PROVIDER_OIDC}
                  <CheckCheckIcon class="mx-auto h-4 w-4 text-blue-500" />
                {:else}
                  <MailWarningIcon class="mx-auto h-4 w-4 text-yellow-500" />
                {/if}
              </Table.Cell>
              <Table.Cell>
                <Badge variant={getRoleBadgeVariant(user.role_ids)} class="uppercase">
                  {user.role_ids.join(", ")}
                </Badge>
              </Table.Cell>
              <Table.Cell>
                {#if user.is_active}
                  <span class="text-sm font-semibold text-green-500">{$adminT("ACTIVE")}</span>
                {:else}
                  <span class="text-sm font-semibold text-pink-500">{$adminT("INACTIVE")}</span>
                {/if}
              </Table.Cell>
              <Table.Cell class="text-center">
                {#if hasPermission("users.write") && currentUser.id !== user.id}
                  <Button
                    aria-label={$adminT("Open user settings")}
                    variant="ghost"
                    size="icon"
                    class="h-8 w-8"
                    onclick={() => openSettingsSheet(user)}
                  >
                    <SettingsIcon class="h-4 w-4" />
                  </Button>
                {:else if currentUser.id === user.id && !!!currentUser.is_verified}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={sendingSelfVerification}
                    onclick={() => sendVerificationEmail(user.id)}
                  >
                    {#if sendingSelfVerification}
                      <Spinner class="size-4" />
                    {/if}
                    {$adminT("Verify Email")}
                  </Button>
                {/if}
              </Table.Cell>
            </Table.Row>
          {/each}
        {/if}
      </Table.Body>
    </Table.Root>
  </div>

  <!-- Pagination -->
  {#if total > 0}
    {@const startItem = (page - 1) * limit + 1}
    {@const endItem = Math.min(page * limit, total)}
    <div class="flex items-center justify-between">
      <span class="text-muted-foreground text-sm"
        >{$adminT("Showing {startItem}-{endItem} of {total}", {
          startItem: startItem,
          endItem: endItem,
          total: total
        })}</span
      >
      {#if totalPages > 1}
        <div class="flex items-center gap-2">
          <Button
            aria-label={$adminT("Previous page")}
            variant="outline"
            size="icon"
            disabled={page === 1}
            onclick={() => goToPage(page - 1)}
          >
            <ChevronLeftIcon class="size-4" />
          </Button>
          <div class="flex items-center gap-1">
            {#each Array.from({ length: totalPages }, (_, i) => i + 1) as pageNum (pageNum)}
              {#if pageNum === 1 || pageNum === totalPages || (pageNum >= page - 1 && pageNum <= page + 1)}
                <Button variant={pageNum === page ? "default" : "ghost"} size="sm" onclick={() => goToPage(pageNum)}>
                  {pageNum}
                </Button>
              {:else if pageNum === page - 2 || pageNum === page + 2}
                <span class="text-muted-foreground px-1">...</span>
              {/if}
            {/each}
          </div>
          <Button
            aria-label={$adminT("Next page")}
            variant="outline"
            size="icon"
            disabled={page === totalPages}
            onclick={() => goToPage(page + 1)}
          >
            <ChevronRightIcon class="size-4" />
          </Button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<!-- Add User Dialog -->
<Dialog.Root bind:open={showAddUserDialog}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>{$adminT("Add New User")}</Dialog.Title>
      <Dialog.Description>{$adminT("Add a new user to your project")}</Dialog.Description>
    </Dialog.Header>
    <form
      onsubmit={(e) => {
        e.preventDefault();
        createNewUser();
      }}
    >
      <div class="space-y-4 py-4">
        <div class="space-y-2">
          <Label for="name">{$adminT("Name")}</Label>
          <Input id="name" type="text" placeholder={$adminT("John Doe")} bind:value={newUser.name} required />
        </div>
        <div class="space-y-2">
          <Label for="email">{$adminT("Email")}</Label>
          <Input
            id="email"
            type="email"
            placeholder={$adminT("email@example.com")}
            bind:value={newUser.email}
            required
          />
        </div>

        <div class="space-y-2">
          <Label>{$adminT("Roles")}</Label>
          <div class="space-y-2">
            {#each activeRoles as role (role.id)}
              <label class="flex items-center gap-2">
                <Checkbox
                  checked={newUser.role_ids.includes(role.id)}
                  onCheckedChange={() => {
                    newUser.role_ids = toggleRole(role.id, newUser.role_ids);
                  }}
                />
                <span class="text-sm uppercase">{role.readonly === 1 ? $adminT(role.role_name) : role.role_name}</span>
              </label>
            {/each}
            {#if activeRoles.length === 0}
              <p class="text-muted-foreground text-sm">{$adminT("No roles available")}</p>
            {/if}
          </div>
        </div>
        {#if creatingUserError}
          <p class="text-destructive text-sm font-medium">{$adminT(String(creatingUserError ?? ""))}</p>
        {/if}
      </div>
      <Dialog.Footer>
        <Button type="button" variant="outline" onclick={() => (showAddUserDialog = false)}>{$adminT("Cancel")}</Button>
        <Button type="submit" disabled={creatingUser}>
          {#if creatingUser}
            <Spinner class="size-4" />
          {/if}
          {$adminT("Add User")}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

<!-- Edit User Sheet -->
<Sheet.Root bind:open={showSettingsSheet}>
  <Sheet.Content side="right" class="w-full overflow-y-auto sm:max-w-xl">
    <Sheet.Header>
      <Sheet.Title>{$adminT("Settings - {value1}", { value1: toEditUser?.name ?? "" })}</Sheet.Title>
      <Sheet.Description>{$adminT("Manage user settings and permissions")}</Sheet.Description>
    </Sheet.Header>
    <div class="px-4">
      {#if toEditUser}
        <div class="space-y-6 py-6">
          <!-- User Info -->
          <div class="space-y-2 text-sm">
            <p>
              <strong>{$adminT("Created At:")}</strong>
              <LocalTime value={toEditUser.created_at} format="MMM dd, yyyy HH:mm" />
            </p>
            <p>
              <strong>{$adminT("Updated At:")}</strong>
              <LocalTime value={toEditUser.updated_at} format="MMM dd, yyyy HH:mm" />
            </p>
            <p>
              <strong>{$adminT("Name:")}</strong>
              {toEditUser.name}
            </p>
          </div>
          <!-- Resend Invitation -->
          {#if !toEditUser.has_password && toEditUser.auth_provider !== GC.AUTH_PROVIDER_OIDC}
            <Card.Root>
              <Card.Content class="">
                <p class="mb-3 text-sm">
                  {#if toEditUser.is_active}
                    {$adminT("This user hasn't set their password yet. Resend the invitation email to {email}.", {
                      email: toEditUser.email
                    })}
                  {:else}
                    {$adminT(
                      "This user is deactivated, so their invitation does not work. Activate the user before you resend it."
                    )}
                  {/if}
                </p>
                {#if !canSendEmail}
                  <Alert.Root variant="destructive" class="mb-4">
                    <Alert.Description
                      >{$adminT("Email service not configured. Cannot resend invitation email.")}</Alert.Description
                    >
                  </Alert.Root>
                {/if}
                <Button
                  variant="secondary"
                  disabled={toEditUser.actions.resendingInvitation || !canSendEmail || !toEditUser.is_active}
                  onclick={async () => {
                    toEditUser!.actions.resendingInvitation = true;
                    manualSuccess = "";
                    if (await resendInvitationEmail(toEditUser!.email)) {
                      manualSuccess = "Invitation email resent successfully";
                    }
                    toEditUser!.actions.resendingInvitation = false;
                  }}
                >
                  {#if toEditUser.actions.resendingInvitation}
                    <Spinner class="size-4" />
                  {/if}
                  {$adminT("Resend Invitation")}
                </Button>
              </Card.Content>
            </Card.Root>
          {/if}

          <!-- Update Role -->
          <Card.Root>
            <Card.Content class="p-4">
              <p class="mb-3 text-sm">
                {$adminT(
                  "Change the roles of the user. The user will have different permissions based on assigned roles."
                )}
              </p>
              <div class="space-y-2">
                {#each activeRoles as role (role.id)}
                  <label class="flex items-center gap-2">
                    <Checkbox
                      checked={toEditUser.role_ids.includes(role.id)}
                      disabled={toEditUser.actions.updatingRole}
                      onCheckedChange={() => {
                        toEditUser!.role_ids = toggleRole(role.id, toEditUser!.role_ids);
                      }}
                    />
                    <span class="text-sm uppercase"
                      >{role.readonly === 1 ? $adminT(role.role_name) : role.role_name}</span
                    >
                  </label>
                {/each}
                {#if activeRoles.length === 0}
                  <p class="text-muted-foreground text-sm">{$adminT("No roles available")}</p>
                {/if}
              </div>
              <Button
                variant="secondary"
                class="mt-3"
                disabled={toEditUser.actions.updatingRole || toEditUser.role_ids.length === 0}
                onclick={() => {
                  toEditUser!.actions.updatingRole = true;
                  manualUpdateData("role").then(() => {
                    toEditUser!.actions.updatingRole = false;
                  });
                }}
              >
                {#if toEditUser.actions.updatingRole}
                  <Spinner class="size-4" />
                {/if}
                {$adminT("Update Roles")}
              </Button>
            </Card.Content>
          </Card.Root>

          <!-- Activate/Deactivate User -->
          {#if toEditUser.is_active}
            <Card.Root class="border-destructive">
              <Card.Content class="p-4">
                <p class="mb-3 text-sm">
                  {$adminT(
                    "Deactivate User. The user will not be able to login. Existing session will get invalidated, and a pending invitation will stop working."
                  )}
                </p>
                <Button
                  variant="destructive"
                  disabled={toEditUser.actions.deactivatingUser}
                  onclick={() => {
                    toEditUser!.actions.deactivatingUser = true;
                    manualUpdateData("is_active", { is_active: 0 }).then(() => {
                      toEditUser!.actions.deactivatingUser = false;
                    });
                  }}
                >
                  {#if toEditUser.actions.deactivatingUser}
                    <Spinner class="size-4" />
                  {/if}
                  {$adminT("Deactivate User")}
                </Button>
              </Card.Content>
            </Card.Root>
          {:else}
            <Card.Root>
              <Card.Content class="p-4">
                <p class="mb-3 text-sm">{$adminT("Activate User. The user will be able to login.")}</p>
                <Button
                  variant="secondary"
                  disabled={toEditUser.actions.activatingUser}
                  onclick={() => {
                    toEditUser!.actions.activatingUser = true;
                    manualUpdateData("is_active", { is_active: 1 }).then(() => {
                      toEditUser!.actions.activatingUser = false;
                    });
                  }}
                >
                  {#if toEditUser.actions.activatingUser}
                    <Spinner class="size-4" />
                  {/if}
                  {$adminT("Activate User")}
                </Button>
              </Card.Content>
            </Card.Root>
          {/if}

          <!-- Status Messages -->
          {#if manualUpdateError}
            <Alert.Root variant="destructive">
              <Alert.Description>{$adminT(String(manualUpdateError ?? ""))}</Alert.Description>
            </Alert.Root>
          {/if}
          {#if manualSuccess}
            <Alert.Root class="border-green-500 text-green-500">
              <Alert.Description>{$adminT(String(manualSuccess ?? ""))}</Alert.Description>
            </Alert.Root>
          {/if}
        </div>
      {/if}
    </div>
  </Sheet.Content>
</Sheet.Root>
