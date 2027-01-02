---
title: User Management
description: Manage users, roles, permissions, and invitations in Kener
---

Use **Manage → Users** to invite teammates and manage account status. Use **Manage → Roles** to control access with fine-grained permissions.

## Roles and permissions {#roles-and-permissions}

Kener uses a role-based access control (RBAC) system. Each user can be assigned one or more **roles**, and each role has a set of **permissions** that determine what actions the user can perform.

### Built-in roles {#built-in-roles}

Three readonly roles are seeded automatically:

| Role     | Permissions                                       | Notes                                   |
| -------- | ------------------------------------------------- | --------------------------------------- |
| `admin`  | All permissions                                   | Full access including `api_keys.delete` |
| `editor` | All except `api_keys.delete` and `advanced.write` | Day-to-day operations                   |
| `member` | All `.read` permissions only                      | View-only access                        |

Built-in roles cannot be edited or deleted.

An editor cannot change an admin, give the `admin` role, set another user's password, change [OpenID Connect](/docs/v4/oidc) settings, or create an API key. See [Limits on user and role changes](#limits-on-user-and-role-changes).

Every dashboard user sees stored monitor and trigger secrets as `********`. A monitor or trigger URL still shows its origin. Users with `monitors.write` also see the heartbeat secret. See [Stored secrets](/docs/v4/monitors/overview#stored-secrets).

### Advanced settings {#advanced-settings}

Only `admin` has `advanced.write` by default. To let a trusted teammate make these changes, add `advanced.write` to a custom role in **Manage → Roles → Permissions**. The teammate also needs the matching write permission.

> [!IMPORTANT]
> Upgrades do not grant `advanced.write` to existing custom roles, even those that previously held every permission. Ask an admin to grant it before relying on those roles to create or reactivate API keys, change OpenID Connect settings or group mappings, test an OpenID Connect connection, or set another user's password. These actions [require every permission](#limits-on-user-and-role-changes).

| To change                                                                      | Required alongside `advanced.write` |
| ------------------------------------------------------------------------------ | ----------------------------------- |
| Site URL, navigation links, footer HTML, announcements, or analytics providers | `settings.write`                    |
| Invitation, email verification, or password reset templates                    | `email_templates.write`             |

For example, editors can rename the site, change colors and fonts, and edit subscription emails. To let an editor update the footer, assign them a custom role with `advanced.write`. This also lets them change the other settings and sign-in templates listed above because editors already have both write permissions.

### Custom roles {#custom-roles}

From **Manage → Roles**, users with the `roles.write` permission can create custom roles:

1. Click **Create Role**.
2. Enter a role ID (lowercase, numbers, underscores, hyphens) and display name.
3. Optionally clone permissions from an existing role.
4. After creation, assign permissions in the **Permissions** panel.

Custom roles can be edited, deactivated, or deleted. When deleting a custom role, you can either remove user assignments or migrate them to another role. See [Limits on user and role changes](#limits-on-user-and-role-changes).

### Permission domains {#permission-domains}

Permissions follow a `domain.action` format:

| Domain            | Actions                                               |
| ----------------- | ----------------------------------------------------- |
| `monitors`        | `read`, `write`                                       |
| `incidents`       | `read`, `write`                                       |
| `maintenances`    | `read`, `write`                                       |
| `pages`           | `read`, `write`                                       |
| `triggers`        | `read`, `write`                                       |
| `alerts`          | `read`, `write`                                       |
| `api_keys`        | `read`, `write`, `delete`                             |
| `users`           | `read`, `write`                                       |
| `advanced`        | `write`                                               |
| `settings`        | `read`, `write`                                       |
| `subscribers`     | `read`, `write`                                       |
| `email_templates` | `read`, `write`                                       |
| `images`          | `write`                                               |
| `roles`           | `read`, `write`, `assign_permissions`, `assign_users` |

> [!WARNING]
> `monitors.write` lets a user make Kener send requests to any address the server can reach, including internal addresses. Monitors also read the server's environment variables whose names start with `KENER_VAR_` through [`$SECRET` substitution](/docs/v4/monitors/api). Give `monitors.write` only to people you trust with your network and those variables. The built-in `editor` role has it.

Permissions are enforced at both the **route level** (page access) and the **action level** (API operations).

`monitors.read` also shows hidden monitors on the public site to the signed-in user. See [Monitor Visibility](/docs/v4/monitors/visibility#signed-in-viewers).

### Managing role permissions {#managing-role-permissions}

From the roles table, click **Permissions** on any role to view or edit its permissions. Permissions are grouped by domain and can be toggled individually. Readonly (built-in) roles show permissions in read-only mode.

### Managing role users {#managing-role-users}

Click **Users** on any role to see assigned users. Users with `roles.assign_users` permission can add or remove users from roles. See [Limits on user and role changes](#limits-on-user-and-role-changes).

## User management {#user-management}

Users with the `users.write` permission can:

- invite new users
- resend invitation emails
- update user roles
- activate/deactivate users
- send verification emails

Owner-specific restrictions:

- the owner must always retain the `admin` role
- the owner account cannot be deactivated
- only the owner can set the owner's password

### Limits on user and role changes {#limits-on-user-and-role-changes}

The permissions you hold limit which users and roles you can change:

- To give a role, in an invite, on the Users page, or on the Roles page, you must hold every permission the role holds.
- To change a user's roles on the Users page, remove a user from a role, change a user's account status, or resend an invitation, you must hold every permission that user's roles hold, inactive roles included.
- To change a role's permissions or status, or to delete it, you must hold every permission the role holds.
- To migrate users while deleting a role, you must also hold `roles.assign_users` and every permission the target role holds.
- To set another user's password, change OpenID Connect settings or group mappings, test an OpenID Connect connection, create an API key, or turn an API key back on, you must hold every permission. In practice, only admins can.

For example, a custom role needs `users.write` and every `.read` permission to invite or deactivate a `member`.

Your own permissions come from your active roles. The server refuses a change outside these limits with HTTP 403, and the error names the permissions you lack.

## Invite flow {#invite-flow}

> [!IMPORTANT]
> Email must be configured before invitation flow can be used.

From **Manage → Users**:

1. Click **Add User**.
2. Enter name, email, and select one or more roles.
3. Invitation email is sent with a secure token link.

Current behavior:

- the invited user is created with an active account and no password, and cannot sign in before accepting the invitation
- invitation token expires after 7 days
- deactivating the user also stops the pending invitation. If you activate the user again, the same link works until it expires
- all selected roles must be active

## How users accept invitation {#how-users-accept-invitation}

When user opens invitation link:

1. Token is validated (view + token + expiry).
2. User sets password on invitation page.
3. On success, the password is saved and the email address is marked verified.
4. User signs in normally.

If the link is invalid, expired, or already used, or the user is deactivated, the invitation page shows an error and the user cannot set a password. The invitation is the only link that sets the first password: **Forgot Password** sends no email to a user who has not accepted it yet.

## Verification emails {#verification-emails}

- Users with `users.write` permission can send verification emails to other users.
- Any user can trigger verification for their own account (if unverified).

## Password changes and resets {#password-changes-and-resets}

- Every password change signs the user out in all browsers, whether the user, an admin, or a reset link made it. A user who changes their own password from the account menu stays signed in in that browser.
- A password reset link works once, within one hour. A password change, a deactivation, or **Log out everywhere** stops older reset links.
- An [OpenID Connect](/docs/v4/oidc) user has no password in Kener, so nobody can set one for that account.
- **Forgot Password** sends a link only to an active user who signs in with a password. It sends nothing to a deactivated user, an [OpenID Connect](/docs/v4/oidc) user, or a user with a pending invitation, and the page does not say which case applies.

To sign out in all browsers without a password change, use [Log out everywhere](#log-out).

## Log out {#log-out}

The user menu at the bottom of the dashboard sidebar has two choices, for local and [OpenID Connect](/docs/v4/oidc) users:

- **Log out** signs you out in the current browser only.
- **Log out everywhere** signs you out in every browser and on every device, this one included. Use it if you stayed signed in on a computer that you no longer use, or if someone else could have a copy of your session.

API keys are not sessions, so **Log out everywhere** does not change them.

## Common tasks {#common-tasks}

- **Change user roles**: open user settings sheet, toggle roles, and click **Update Roles**. Users can be assigned multiple roles simultaneously.
- **Deactivate user**: toggle account inactive in user settings sheet. Existing sessions and a pending invitation stop working. If you activate the user again, the user must sign in again. A password reset link sent before the deactivation does not work, so request a new one.
- **Re-invite user**: resend invitation if user has not set password yet. Activate a deactivated user first.

## UI behavior notes {#ui-behavior-notes}

- The current signed-in user is highlighted in the users table.
- Users table can be filtered by active/inactive status.
- Role badges show the user's assigned role IDs.

## Requirements and dependencies {#requirements-and-dependencies}

- Email setup is required for:
    - inviting users
    - resending invitation emails
    - verification emails

See [Email Setup](/docs/v4/setup/email-setup).

## Related pages {#related-pages}

- [Site Configuration](/docs/v4/setup/site-configuration)
- [User Subscriptions](/docs/v4/subscriptions)
