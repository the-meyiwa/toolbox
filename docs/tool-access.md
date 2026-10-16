# Tool visibility and individual access

Toolbox Admin → **Tool access** manages all registered tools except Toolbox Admin,
which remains owner-only. Choose a tool, select **Public** or **Private**, and save.
Select a verified Toolbox account from the people suggestions, or enter its email
or @username, to save private access. The × beside a person removes that access.

Public means everyone can discover and open the tool; existing sign-in requirements
still apply. It does not publish anyone's documents, lessons, history or files.
Saved individual grants remain when a tool becomes public and apply again when
it becomes private. Removing a saved grant does not exclude someone from a public
tool. On a private tool, removal also overrides trusted-user access to that tool;
granting the tool again clears the exception. The owner cannot revoke owner access.

## One-time database setup

Run **supabase/tool-access.sql** after the existing **supabase/admin.sql**. If it is
missing, Tool access offers **Copy setup SQL** and a link to the configured
Supabase project's SQL Editor. Paste, Run, then refresh Toolbox Admin. Existing
individual grants keep working while setup is pending. No tool is published by
installing the migration, and no existing work or grant is deleted.

The migration is additive and rerunnable. `admin.sql`,
`assistant-provider-policy.sql`, and `study-curriculum.sql` also preserve the new
access helpers when reapplied later. Existing private defaults stay private;
ordinary tool defaults stay public until the owner explicitly overrides them.

## Architecture and enforcement

The shared registry gate applies publishing rules to catalogue listings, search,
Assistant tool discovery, preferences and direct tool routes. Direct navigation
waits for the initial access check, and a tool that becomes unavailable closes on
refresh. Snapshots refresh on account changes, returning to the tab, cross-tab
access changes and every minute while visible. Delayed requests cannot install
another account's grants. A failed private grant refresh clears cached authority.

Anonymous clients may read only the small tool-ID/visibility snapshot. Owner-only
RPCs set visibility and list/edit people. Private grant/denial tables have RLS and
no browser table privileges. Study's existing server RPCs, workspace policies and
learning RLS use the same access helper and still constrain records to their
owner, even when Study is public. Study requires a verified signed-in account.

Visibility controls access through Toolbox's interfaces; they do not turn shipped
browser code or static assets into server-side secrets, alter other products'
own data permissions, or remove normal account/credit requirements.

Validation covers real PostgreSQL-compatible owner checks, public/private changes,
verified accounts, explicit/trusted revocation, saved-work preservation, migration
order/reruns, account races, failed checks, and real browser controls at 320, 390
and 1024 pixels. These tests do not apply the migration to a live Supabase project.
