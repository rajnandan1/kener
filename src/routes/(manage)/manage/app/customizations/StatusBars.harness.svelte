<script lang="ts">
  import { createAdminI18n } from "$lib/admin-i18n/provider";
  import LanguageSwitcher from "$lib/admin-i18n/LanguageSwitcher.svelte";
  import Customizations from "./+page.svelte";
  createAdminI18n("pl");
</script>

<LanguageSwitcher />
<Customizations />
