<script lang="ts">
  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Textarea } from "$lib/components/ui/textarea/index.js";
  import { Spinner } from "$lib/components/ui/spinner/index.js";
  import { Badge } from "$lib/components/ui/badge/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as Dialog from "$lib/components/ui/dialog/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import * as Popover from "$lib/components/ui/popover/index.js";
  import * as Command from "$lib/components/ui/command/index.js";
  import * as Breadcrumb from "$lib/components/ui/breadcrumb/index.js";
  import * as RadioGroup from "$lib/components/ui/radio-group/index.js";
  import SaveIcon from "@lucide/svelte/icons/save";
  import Loader from "@lucide/svelte/icons/loader";
  import TrashIcon from "@lucide/svelte/icons/trash";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import CalendarIcon from "@lucide/svelte/icons/calendar";
  import RepeatIcon from "@lucide/svelte/icons/repeat";
  import InfoIcon from "@lucide/svelte/icons/info";
  import ClockIcon from "@lucide/svelte/icons/clock";
  import CheckCircleIcon from "@lucide/svelte/icons/check-circle";
  import PlayCircleIcon from "@lucide/svelte/icons/play-circle";
  import XCircleIcon from "@lucide/svelte/icons/x-circle";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import type { PageProps } from "./$types";
  import type { MaintenanceUpdateRecord, MonitorRecord } from "$lib/server/types/db.js";
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { toast } from "svelte-sonner";
  import { format, formatDistanceToNow, isPast, isFuture, isWithinInterval } from "date-fns";
  import LocalTime from "$lib/components/LocalTime.svelte";
  import { getOccurrences, isValidRrule, startToWallClock, wallClockToStart } from "$lib/maintenanceOccurrences";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { mode } from "mode-watcher";
  import { SveltePurify } from "@humanspeak/svelte-purify";
  import CodeMirror from "svelte-codemirror-editor";
  import { markdown } from "@codemirror/lang-markdown";
  import { githubLight, githubDark } from "@uiw/codemirror-theme-github";
  import mdToHTML from "$lib/marked";

  let { params }: PageProps = $props();
  const isNew = $derived(params.id === "new");

  // Types
  interface MaintenanceEvent {
    id: number;
    maintenance_id: number;
    start_date_time: number;
    end_date_time: number;
    status: string;
  }

  // Form state
  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);

  // Schedule type for UI switching
  type ScheduleType = "ONE_TIME" | "RECURRING";
  let scheduleType = $state<ScheduleType>("ONE_TIME");

  // Maintenance data
  let maintenance = $state<{
    id: number;
    title: string;
    description: string;
    start_date_time: number;
    rrule: string;
    duration_seconds: number;
    status: "ACTIVE" | "INACTIVE";
    is_global: string;
  }>({
    id: 0,
    title: "",
    description: "",
    start_date_time: Math.floor(Date.now() / 1000) + 3600, // 1 hour from now
    rrule: "FREQ=MINUTELY;COUNT=1",
    duration_seconds: 3600, // 1 hour default
    status: "ACTIVE",
    is_global: "YES"
  });

  // For datetime input
  let startDateTimeLocal = $state("");

  // Duration inputs (for easier UI)
  let durationHours = $state(1);
  let durationMinutes = $state(0);

  // Custom RRULE input for recurring
  let customRrule = $state("FREQ=WEEKLY;BYDAY=SU");

  const NO_TIMEZONE = "None (repeat in UTC)";
  const timezones = Intl.supportedValuesOf("timeZone");
  let timezone = $state("");
  let timezonePickerOpen = $state(false);
  const scheduleTimezone = $derived(scheduleType === "RECURRING" ? timezone : "");

  // Sample RRULE patterns
  const sampleRrules = [
    { label: "Every Sunday", value: "FREQ=WEEKLY;BYDAY=SU" },
    { label: "Every Day", value: "FREQ=DAILY" },
    { label: "Weekdays", value: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" },
    { label: "Every Monday", value: "FREQ=WEEKLY;BYDAY=MO" },
    { label: "Bi-weekly Monday", value: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO" },
    { label: "First of Month", value: "FREQ=MONTHLY;BYMONTHDAY=1" }
  ];

  // Monitor selection
  type MonitorStatus = "UP" | "DOWN" | "DEGRADED" | "MAINTENANCE";
  interface SelectedMonitor {
    tag: string;
    status: MonitorStatus;
  }
  let availableMonitors = $state<MonitorRecord[]>([]);
  let selectedMonitors = $state<SelectedMonitor[]>([]);

  // Derived for backward compatibility
  const selectedMonitorTags = $derived(selectedMonitors.map((m) => m.tag));

  // Events for existing maintenance
  let events = $state<MaintenanceEvent[]>([]);
  let loadingEvents = $state(false);

  // Updates of all events, newest first
  let updates = $state<MaintenanceUpdateRecord[]>([]);
  // The one open update form. updateId is null for a new update
  let updateForm = $state<{ eventId: number; updateId: number | null } | null>(null);
  let updateMessage = $state("");
  let savingUpdate = $state(false);

  // Event status confirmation dialog
  type EventActionStatus = "COMPLETED" | "CANCELLED";
  let eventStatusDialogOpen = $state(false);
  let updatingEventStatus = $state(false);
  let pendingEventStatusUpdate = $state<{ eventId: number; status: EventActionStatus } | null>(null);

  function openEventStatusDialog(eventId: number, status: EventActionStatus) {
    pendingEventStatusUpdate = { eventId, status };
    eventStatusDialogOpen = true;
  }

  function closeEventStatusDialog() {
    eventStatusDialogOpen = false;
    pendingEventStatusUpdate = null;
  }

  const eventStatusDialogCopy = $derived.by(() => {
    if (pendingEventStatusUpdate?.status === "COMPLETED") {
      return {
        title: "Complete Maintenance Event",
        description: "This will mark the event as completed and set its end time to the current time.",
        confirmLabel: "Complete Event",
        cancelLabel: "Keep Ongoing",
        confirmVariant: "default" as const
      };
    }

    return {
      title: "Cancel Maintenance Event",
      description: "This will mark the event as cancelled and remove it from active scheduling.",
      confirmLabel: "Cancel Event",
      cancelLabel: "Keep Scheduled",
      confirmVariant: "destructive" as const
    };
  });

  // Convert timestamp to local datetime string for input
  function timestampToLocalDatetime(ts: number): string {
    const date = new Date(ts * 1000);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  }

  // Convert local datetime string to timestamp
  function localDatetimeToTimestamp(datetime: string): number {
    if (!datetime) return Math.floor(Date.now() / 1000);
    const date = new Date(datetime);
    return Math.floor(date.getTime() / 1000);
  }

  function startTimestamp(): number {
    return scheduleTimezone
      ? wallClockToStart(startDateTimeLocal, scheduleTimezone)
      : localDatetimeToTimestamp(startDateTimeLocal);
  }

  function formatPreviewDate(date: Date): string {
    if (!scheduleTimezone) return format(date, "EEE, MMM d, yyyy 'at' h:mm a");
    return date.toLocaleString("en-US", {
      timeZone: scheduleTimezone,
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short"
    });
  }

  function selectTimezone(zone: string) {
    timezone = zone;
    timezonePickerOpen = false;
  }

  // Get the RRULE to use
  function getRrule(): string {
    if (scheduleType === "ONE_TIME") {
      return "FREQ=MINUTELY;COUNT=1";
    }
    return customRrule;
  }

  // Parse RRULE string for UI
  function parseRrule(rrule: string) {
    if (rrule.includes("COUNT=1")) {
      scheduleType = "ONE_TIME";
    } else {
      scheduleType = "RECURRING";
      customRrule = rrule;
    }
  }

  // Generate preview dates based on RRULE and start time
  function getPreviewDates(): string[] {
    if (scheduleType === "ONE_TIME" || !startDateTimeLocal || !customRrule.trim()) {
      return [];
    }

    try {
      const schedule = { start_date_time: startTimestamp(), rrule: customRrule, timezone: scheduleTimezone };
      return getOccurrences(schedule, new Date(), { limit: 5 }).map(formatPreviewDate);
    } catch (e) {
      return [];
    }
  }

  // Validate RRULE format
  function validateRrule(): string | null {
    if (scheduleType === "ONE_TIME" || !customRrule.trim()) {
      return null;
    }

    return isValidRrule(customRrule) ? null : "Invalid RRULE format";
  }

  // Reactive preview dates
  const previewDates = $derived.by(() => getPreviewDates());

  // Reactive RRULE error
  const rruleError = $derived.by(() => validateRrule());

  // Calculate duration_seconds from hours and minutes
  const calculatedDurationSeconds = $derived(durationHours * 3600 + durationMinutes * 60);

  // Update duration inputs when duration_seconds changes
  function updateDurationInputs(seconds: number) {
    durationHours = Math.floor(seconds / 3600);
    durationMinutes = Math.floor((seconds % 3600) / 60);
  }

  // Validation
  const isValid = $derived.by(() => {
    if (!maintenance.title.trim()) return false;
    if (!startDateTimeLocal) return false;
    if (calculatedDurationSeconds <= 0) return false;
    if (scheduleType === "RECURRING" && (!customRrule.trim() || rruleError)) return false;
    return true;
  });

  // Fetch maintenance data
  async function fetchMaintenance() {
    if (isNew) {
      // Set default start time (1 hour from now)
      startDateTimeLocal = timestampToLocalDatetime(Math.floor(Date.now() / 1000) + 3600);
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      loading = false;
      return;
    }

    loading = true;
    error = null;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getMaintenance", data: { id: parseInt(params.id) } })
      });
      const result = await response.json();
      if (result.error) {
        error = result.error;
      } else if (result) {
        maintenance = {
          id: result.id,
          title: result.title,
          description: result.description || "",
          start_date_time: result.start_date_time,
          rrule: result.rrule,
          duration_seconds: result.duration_seconds,
          status: result.status,
          is_global: result.is_global || "YES"
        };

        // Parse RRULE for UI
        parseRrule(result.rrule);
        timezone = result.timezone ?? "";

        // Set UI values
        startDateTimeLocal = scheduleTimezone
          ? startToWallClock(result.start_date_time, scheduleTimezone)
          : timestampToLocalDatetime(result.start_date_time);
        updateDurationInputs(result.duration_seconds);

        // Set monitors with their statuses
        if (result.monitors) {
          selectedMonitors = result.monitors.map((m: { monitor_tag: string; monitor_impact: MonitorStatus }) => ({
            tag: m.monitor_tag,
            status: m.monitor_impact || "MAINTENANCE"
          }));
        }

        events = result.events || [];
        await fetchUpdates();
      } else {
        error = "Maintenance not found";
      }
    } catch (e) {
      error = e instanceof Error ? e.message : "Failed to fetch maintenance";
    } finally {
      loading = false;
    }
  }

  // Fetch events
  async function fetchEvents() {
    loadingEvents = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getMaintenanceEvents", data: { maintenance_id: parseInt(params.id) } })
      });
      const result = await response.json();
      if (!result.error) {
        events = result;
      }
      await fetchUpdates();
    } catch {
      // Ignore errors
    } finally {
      loadingEvents = false;
    }
  }

  async function callApi(action: string, data: Record<string, unknown>) {
    const response = await fetch(clientResolver(resolve, "/manage/api"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, data })
    });
    const result = await response.json();
    if (result.error) throw new Error(result.error);
    return result;
  }

  let lastUpdatesRequest = 0;

  async function fetchUpdates() {
    const request = ++lastUpdatesRequest;
    try {
      const result = await callApi("getMaintenanceUpdates", { maintenance_id: parseInt(params.id) });
      // An older request can end after a newer one
      if (request === lastUpdatesRequest) updates = result;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load updates");
    }
  }

  function openUpdateForm(eventId: number, update?: MaintenanceUpdateRecord) {
    updateForm = { eventId, updateId: update?.id ?? null };
    updateMessage = update?.message ?? "";
  }

  async function saveUpdate() {
    if (!updateForm || !updateMessage.trim()) return;
    const form = updateForm;
    const { eventId, updateId } = form;
    savingUpdate = true;
    try {
      if (updateId === null) {
        await callApi("addMaintenanceUpdate", { event_id: eventId, message: updateMessage });
      } else {
        await callApi("updateMaintenanceUpdate", { event_id: eventId, id: updateId, message: updateMessage });
      }
      toast.success(updateId === null ? "Update added" : "Update saved");
      // Another form can be open by now, with a draft in it
      if (updateForm === form) updateForm = null;
      await fetchUpdates();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save update");
    } finally {
      savingUpdate = false;
    }
  }

  async function deleteUpdate(update: MaintenanceUpdateRecord) {
    if (!confirm("Are you sure you want to delete this update?")) return;
    try {
      await callApi("deleteMaintenanceUpdate", { event_id: update.event_id, id: update.id });
      toast.success("Update deleted");
      if (updateForm?.updateId === update.id) updateForm = null;
      await fetchUpdates();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to delete update");
    }
  }

  // Fetch available monitors
  async function fetchAvailableMonitors() {
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getMonitors", data: { status: "ACTIVE" } })
      });
      const result = await response.json();
      if (!result.error) {
        availableMonitors = result;
      }
    } catch {
      // Ignore errors
    }
  }

  // Save maintenance
  async function saveMaintenance() {
    if (!isValid) return;
    saving = true;
    error = null;

    try {
      const rrule = getRrule();
      const startTime = startTimestamp();

      if (isNew) {
        const createData = {
          title: maintenance.title,
          description: maintenance.description || null,
          start_date_time: startTime,
          rrule,
          timezone: scheduleTimezone || null,
          duration_seconds: calculatedDurationSeconds,
          monitors: selectedMonitors.map((m) => ({ monitor_tag: m.tag, monitor_impact: m.status })),
          is_global: maintenance.is_global
        };

        const response = await fetch(clientResolver(resolve, "/manage/api"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "createMaintenance", data: createData })
        });
        const result = await response.json();
        if (result.error) {
          toast.error(result.error);
        } else {
          toast.success("Maintenance created successfully");
          goto(clientResolver(resolve, `/manage/app/maintenances/${result.maintenance_id}`));
        }
      } else {
        const updateData = {
          id: maintenance.id,
          title: maintenance.title,
          description: maintenance.description || null,
          start_date_time: startTime,
          rrule,
          timezone: scheduleTimezone || null,
          duration_seconds: calculatedDurationSeconds,
          status: maintenance.status,
          monitors: selectedMonitors.map((m) => ({ monitor_tag: m.tag, monitor_impact: m.status })),
          is_global: maintenance.is_global
        };

        const response = await fetch(clientResolver(resolve, "/manage/api"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "updateMaintenance", data: updateData })
        });
        const result = await response.json();
        if (result.error) {
          toast.error(result.error);
        } else {
          toast.success("Maintenance updated successfully");
          // A schedule change moves or replaces events
          await fetchEvents();
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    } finally {
      saving = false;
    }
  }

  // Delete maintenance
  async function deleteMaintenance() {
    if (
      !confirm("Are you sure you want to delete this maintenance? All events and their updates will also be deleted.")
    )
      return;

    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deleteMaintenance", data: { id: maintenance.id } })
      });
      const result = await response.json();
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Maintenance deleted");
        goto(clientResolver(resolve, "/manage/app/maintenances"));
      }
    } catch {
      toast.error("Failed to delete maintenance");
    }
  }

  // Delete event
  async function deleteEvent(eventId: number) {
    if (!confirm("Are you sure you want to delete this event? Its updates will also be deleted.")) return;

    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deleteMaintenanceEvent", data: { id: eventId } })
      });
      const result = await response.json();
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Event deleted");
        await fetchEvents();
      }
    } catch {
      toast.error("Failed to delete event");
    }
  }

  // Manually transition an event to COMPLETED or CANCELLED
  async function updateEventStatus(eventId: number, status: "COMPLETED" | "CANCELLED") {
    updatingEventStatus = true;

    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "updateMaintenanceEventStatus", data: { id: eventId, status } })
      });
      const result = await response.json();
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success(status === "COMPLETED" ? "Event completed" : "Event cancelled");
        await fetchEvents();
        closeEventStatusDialog();
      }
    } catch {
      toast.error("Failed to update event status");
    } finally {
      updatingEventStatus = false;
    }
  }

  async function confirmEventStatusUpdate() {
    if (!pendingEventStatusUpdate) return;
    await updateEventStatus(pendingEventStatusUpdate.eventId, pendingEventStatusUpdate.status);
  }

  // Compute event display status based on current time
  interface EventDisplayStatus {
    label: string;
    variant: "default" | "secondary" | "destructive" | "outline";
    icon: "clock" | "play" | "check" | "x";
  }

  function getEventDisplayStatus(event: MaintenanceEvent): EventDisplayStatus {
    // Terminal statuses no longer follow time — the stored status wins
    if (event.status === "CANCELLED") {
      return {
        label: "Cancelled",
        variant: "destructive",
        icon: "x"
      };
    }
    if (event.status === "COMPLETED") {
      return {
        label: "Completed",
        variant: "secondary",
        icon: "check"
      };
    }

    const now = new Date();
    const startDate = new Date(event.start_date_time * 1000);
    const endDate = new Date(event.end_date_time * 1000);

    // Check if currently ongoing
    if (isWithinInterval(now, { start: startDate, end: endDate })) {
      return {
        label: "Ongoing",
        variant: "default",
        icon: "play"
      };
    }

    // Check if in the future (upcoming)
    if (isFuture(startDate)) {
      const distance = formatDistanceToNow(startDate, { addSuffix: false });
      return {
        label: `Upcoming • starts in ${distance}`,
        variant: "outline",
        icon: "clock"
      };
    }

    // If in the past (completed)
    if (isPast(endDate)) {
      return {
        label: "Completed",
        variant: "secondary",
        icon: "check"
      };
    }

    // Fallback
    return {
      label: "Scheduled",
      variant: "outline",
      icon: "clock"
    };
  }

  // Toggle monitor selection
  function toggleMonitor(tag: string) {
    const existing = selectedMonitors.find((m) => m.tag === tag);
    if (existing) {
      selectedMonitors = selectedMonitors.filter((m) => m.tag !== tag);
    } else {
      selectedMonitors = [...selectedMonitors, { tag, status: "MAINTENANCE" }];
    }
  }

  // Update monitor status locally
  function updateMonitorStatus(tag: string, status: MonitorStatus) {
    selectedMonitors = selectedMonitors.map((m) => (m.tag === tag ? { ...m, status } : m));
  }

  // Get monitor name by tag
  function getMonitorName(tag: string): string {
    const monitor = availableMonitors.find((m) => m.tag === tag);
    return monitor?.name || tag;
  }

  onMount(() => {
    fetchMaintenance();
    fetchAvailableMonitors();
  });
</script>

{#snippet updateEditor(help: string, submitLabel: string)}
  <div class="space-y-4">
    <div class="flex flex-col gap-2">
      <Label>Update Message</Label>
      <div class="overflow-hidden rounded-md border">
        <CodeMirror
          bind:value={updateMessage}
          nodebounce
          lang={markdown()}
          theme={mode.current === "dark" ? githubDark : githubLight}
          styles={{
            "&": {
              width: "100%",
              maxWidth: "100%",
              height: "120px"
            }
          }}
        />
      </div>
      <p class="text-muted-foreground text-xs">{help}</p>
    </div>
    <div class="flex justify-end gap-2">
      <Button variant="outline" size="sm" onclick={() => (updateForm = null)}>Cancel</Button>
      <Button size="sm" onclick={saveUpdate} disabled={!updateMessage.trim() || savingUpdate}>
        {#if savingUpdate}
          <Loader class="size-4 animate-spin" />
        {/if}
        {submitLabel}
      </Button>
    </div>
  </div>
{/snippet}

<div class="container space-y-6 py-6">
  <div class="flex justify-between gap-2">
    <!-- Breadcrumb -->
    <Breadcrumb.Root>
      <Breadcrumb.List>
        <Breadcrumb.Item>
          <Breadcrumb.Link href={clientResolver(resolve, "/manage/app/maintenances")}>Maintenances</Breadcrumb.Link>
        </Breadcrumb.Item>
        <Breadcrumb.Separator />
        <Breadcrumb.Item>
          <Breadcrumb.Page>{isNew ? "New Maintenance" : `Edit #${params.id}`}</Breadcrumb.Page>
        </Breadcrumb.Item>
      </Breadcrumb.List>
    </Breadcrumb.Root>
    <div>
      {#if !isNew}
        <Button
          variant="outline"
          target="_blank"
          size="sm"
          class="mr-2"
          href={clientResolver(resolve, `/maintenances/${maintenance.id}?type=maintenance`)}
        >
          View
        </Button>
      {/if}
    </div>
  </div>

  {#if loading}
    <div class="flex items-center justify-center py-12">
      <Spinner class="size-8" />
    </div>
  {:else if error}
    <Card.Root class="border-destructive">
      <Card.Content class="pt-6">
        <div class="flex items-center gap-2">
          <AlertTriangleIcon class="text-destructive size-5" />
          <p class="text-destructive">{error}</p>
        </div>
      </Card.Content>
    </Card.Root>
  {:else}
    <!-- Main Details Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{isNew ? "Create New Maintenance" : "Maintenance Details"}</Card.Title>
        <Card.Description>
          {#if isNew}
            Schedule a new maintenance window using iCalendar RRULE format
          {:else}
            Edit maintenance details
          {/if}
        </Card.Description>
      </Card.Header>
      <Card.Content class="space-y-6">
        <!-- Schedule Type Selection -->
        <div class="flex flex-col gap-3">
          <Label>Schedule Type <span class="text-destructive">*</span></Label>
          <RadioGroup.Root bind:value={scheduleType} class="flex gap-6">
            <div class="flex items-center gap-2">
              <RadioGroup.Item value="ONE_TIME" id="type-onetime" />
              <Label for="type-onetime" class="flex cursor-pointer items-center gap-2 font-normal">
                <CalendarIcon class="size-4" />
                One-Time
              </Label>
            </div>
            <div class="flex items-center gap-2">
              <RadioGroup.Item value="RECURRING" id="type-recurring" />
              <Label for="type-recurring" class="flex cursor-pointer items-center gap-2 font-normal">
                <RepeatIcon class="size-4" />
                Recurring
              </Label>
            </div>
          </RadioGroup.Root>
        </div>

        <!-- Title -->
        <div class="flex flex-col gap-2">
          <Label for="title">Title <span class="text-destructive">*</span></Label>
          <Input id="title" bind:value={maintenance.title} placeholder="Scheduled maintenance window" />
        </div>

        <!-- Description -->
        <div class="flex flex-col gap-2">
          <Label for="description">Description</Label>
          <Textarea
            id="description"
            bind:value={maintenance.description}
            placeholder="Details about the maintenance..."
            rows={3}
          />
        </div>

        <!-- Global Visibility -->
        <div class="flex items-center justify-between rounded-md border p-3">
          <div class="flex flex-col gap-1">
            <Label for="is-global">Global Maintenance</Label>
            <p class="text-muted-foreground text-xs">
              When enabled, this maintenance will be visible on all status pages
            </p>
          </div>
          <Switch
            id="is-global"
            checked={maintenance.is_global === "YES"}
            onCheckedChange={(checked) => {
              maintenance.is_global = checked ? "YES" : "NO";
            }}
          />
        </div>

        <!-- Start Date/Time -->
        <div class="flex flex-col gap-2">
          <Label for="start-time">
            {scheduleType === "ONE_TIME" ? "Start Date/Time" : "First Occurrence Date/Time"}
            <span class="text-destructive">*</span>
          </Label>
          <Input id="start-time" type="datetime-local" bind:value={startDateTimeLocal} />
          {#if scheduleType === "RECURRING"}
            <p class="text-muted-foreground text-xs">
              {#if timezone}
                Recurring maintenances run at this local time in {timezone} all year, also after a daylight saving change.
                The date pattern is configured below.
              {:else}
                This is your browser time. Without a timezone the maintenance repeats in UTC, so its local time moves by
                1 hour after a daylight saving change. The date pattern is configured below.
              {/if}
            </p>
          {/if}
        </div>

        <!-- Timezone -->
        {#if scheduleType === "RECURRING"}
          <div class="flex flex-col gap-2">
            <Label for="timezone">Timezone</Label>
            <Popover.Root bind:open={timezonePickerOpen}>
              <Popover.Trigger>
                {#snippet child({ props })}
                  <Button
                    {...props}
                    id="timezone"
                    variant="outline"
                    role="combobox"
                    aria-expanded={timezonePickerOpen}
                    class="w-full justify-between font-normal"
                  >
                    <span class="truncate">{timezone || NO_TIMEZONE}</span>
                    <ChevronsUpDownIcon class="text-muted-foreground size-4 shrink-0" />
                  </Button>
                {/snippet}
              </Popover.Trigger>
              <Popover.Content class="w-[var(--bits-popover-trigger-width)] p-0" align="start">
                <Command.Root>
                  <Command.Input placeholder="Search timezone..." />
                  <Command.List class="max-h-60">
                    <Command.Empty>No timezone found.</Command.Empty>
                    <Command.Group>
                      {#each ["", ...timezones] as zone (zone)}
                        <Command.Item value={zone || NO_TIMEZONE} onSelect={() => selectTimezone(zone)}>
                          <CheckIcon class="size-4 {timezone === zone ? 'opacity-100' : 'opacity-0'}" />
                          {zone || NO_TIMEZONE}
                        </Command.Item>
                      {/each}
                    </Command.Group>
                  </Command.List>
                </Command.Root>
              </Popover.Content>
            </Popover.Root>
          </div>
        {/if}

        <!-- Duration -->
        <div class="flex flex-col gap-2">
          <Label>Duration <span class="text-destructive">*</span></Label>
          <div class="flex items-center gap-2">
            <div class="flex items-center gap-1">
              <Input type="number" min={0} max={72} class="w-20" bind:value={durationHours} />
              <span class="text-muted-foreground text-sm">hours</span>
            </div>
            <div class="flex items-center gap-1">
              <Input type="number" min={0} max={59} class="w-20" bind:value={durationMinutes} />
              <span class="text-muted-foreground text-sm">minutes</span>
            </div>
          </div>
          <p class="text-muted-foreground text-xs">
            Total: {calculatedDurationSeconds} seconds ({Math.floor(calculatedDurationSeconds / 60)} minutes)
          </p>
        </div>

        <!-- RRULE Configuration -->
        <Card.Root class="bg-muted/50">
          <Card.Header class="pb-3">
            <Card.Title class="flex items-center gap-2 text-base">
              <InfoIcon class="size-4" />
              {scheduleType === "ONE_TIME" ? "Schedule Pattern" : "Recurrence Pattern (RRULE)"}
            </Card.Title>
          </Card.Header>
          <Card.Content class="space-y-4">
            {#if scheduleType === "ONE_TIME"}
              <!-- One-time: Show readonly RRULE -->
              <div class="flex flex-col gap-2">
                <Label class="text-muted-foreground text-xs">iCalendar RRULE (auto-generated)</Label>
                <Input value="FREQ=MINUTELY;COUNT=1" disabled class="bg-muted font-mono text-sm" />
                <p class="text-muted-foreground text-xs">
                  One-time maintenance uses a fixed RRULE that triggers only once.
                </p>
              </div>
            {:else}
              <!-- Recurring: Editable RRULE -->
              <div class="flex flex-col gap-2">
                <Label for="rrule">iCalendar RRULE <span class="text-destructive">*</span></Label>
                <Input
                  id="rrule"
                  bind:value={customRrule}
                  placeholder="FREQ=WEEKLY;BYDAY=SU"
                  class={rruleError ? "border-destructive" : ""}
                />
                {#if rruleError}
                  <p class="text-destructive text-xs">{rruleError}</p>
                {/if}
              </div>

              <!-- Sample Patterns -->
              {#if isNew}
                <div class="flex flex-col gap-2">
                  <Label class="text-muted-foreground text-xs">Quick Patterns:</Label>
                  <div class="flex flex-wrap gap-2">
                    {#each sampleRrules as sample (sample.value)}
                      <Button
                        variant={customRrule === sample.value ? "default" : "outline"}
                        size="sm"
                        onclick={() => (customRrule = sample.value)}
                      >
                        {sample.label}
                      </Button>
                    {/each}
                  </div>
                </div>
              {/if}

              <!-- Preview Dates -->
              {#if previewDates.length > 0}
                <div class="bg-background rounded-md border p-3">
                  <Label class="text-muted-foreground text-xs">Upcoming Occurrences:</Label>
                  <ul class="mt-2 space-y-1 text-sm">
                    {#each previewDates as date (date)}
                      <li class="flex items-center gap-2">
                        <CalendarIcon class="text-muted-foreground size-3" />
                        {date}
                      </li>
                    {/each}
                  </ul>
                </div>
              {/if}
            {/if}
          </Card.Content>
        </Card.Root>

        <!-- Monitor Selection -->
        <div class="flex flex-col gap-3">
          <Label>Affected Monitors</Label>

          <!-- Available monitors to add -->
          <div class="rounded-md border p-3">
            <Label class="text-muted-foreground mb-2 block text-xs">Select monitors to add:</Label>
            <div class="grid max-h-32 grid-cols-2 gap-2 overflow-y-auto">
              {#each availableMonitors as monitor (monitor.tag)}
                <div class="flex items-center gap-2">
                  <Checkbox
                    id="monitor-{monitor.tag}"
                    checked={selectedMonitorTags.includes(monitor.tag)}
                    onCheckedChange={() => toggleMonitor(monitor.tag)}
                  />
                  <Label for="monitor-{monitor.tag}" class="cursor-pointer text-sm font-normal">
                    {monitor.name}
                  </Label>
                </div>
              {/each}
              {#if availableMonitors.length === 0}
                <p class="text-muted-foreground col-span-2 text-sm">No monitors available</p>
              {/if}
            </div>
          </div>

          <!-- Selected monitors with status -->
          {#if selectedMonitors.length > 0}
            <div class="rounded-md border p-3">
              <Label class="text-muted-foreground mb-2 block text-xs">Monitor status during maintenance:</Label>
              <div class="space-y-2">
                {#each selectedMonitors as selectedMonitor, index (selectedMonitor.tag)}
                  {@const currentStatus = selectedMonitor.status}
                  <div class="bg-muted/30 flex items-center justify-between gap-3 rounded border p-2">
                    <span class="text-sm font-medium">{getMonitorName(selectedMonitor.tag)}</span>
                    <Select.Root
                      type="single"
                      value={currentStatus}
                      onValueChange={(value) => {
                        if (value) {
                          selectedMonitors[index].status = value as MonitorStatus;
                          selectedMonitors = [...selectedMonitors];
                        }
                      }}
                    >
                      <Select.Trigger class="h-8 w-36 text-xs">
                        {currentStatus}
                      </Select.Trigger>
                      <Select.Content>
                        <Select.Item value="UP">UP</Select.Item>
                        <Select.Item value="DOWN">DOWN</Select.Item>
                        <Select.Item value="DEGRADED">DEGRADED</Select.Item>
                        <Select.Item value="MAINTENANCE">MAINTENANCE</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  </div>
                {/each}
              </div>
            </div>
          {/if}
          <p class="text-muted-foreground text-xs">
            Select monitors and set their status during the maintenance window
          </p>
        </div>

        <!-- Status Toggle (only for existing) -->
        {#if !isNew}
          <div class="flex flex-col gap-2">
            <Label>Status</Label>
            <div class="flex gap-2">
              <Button
                variant={maintenance.status === "ACTIVE" ? "default" : "outline"}
                size="sm"
                onclick={() => (maintenance.status = "ACTIVE")}
              >
                Active
              </Button>
              <Button
                variant={maintenance.status === "INACTIVE" ? "default" : "outline"}
                size="sm"
                onclick={() => (maintenance.status = "INACTIVE")}
              >
                Inactive
              </Button>
            </div>
          </div>
        {/if}
      </Card.Content>
      <Card.Footer class="flex justify-end gap-2">
        {#if !isNew}
          <Button variant="destructive" onclick={deleteMaintenance}>
            <TrashIcon class="size-4" />
            Delete
          </Button>
        {/if}
        <Button onclick={saveMaintenance} disabled={saving || !isValid}>
          {#if saving}
            <Loader class="size-4 animate-spin" />
          {:else}
            <SaveIcon class="size-4" />
          {/if}
          {isNew ? "Create Maintenance" : "Save Changes"}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Events Section (only for existing) -->
    {#if !isNew}
      <Card.Root>
        <Card.Header>
          <div>
            <Card.Title>Maintenance Events</Card.Title>
            <Card.Description>Pre-generated maintenance windows for the next 7 days</Card.Description>
          </div>
        </Card.Header>
        <Card.Content>
          {#if loadingEvents}
            <div class="flex justify-center py-4">
              <Spinner class="size-6" />
            </div>
          {:else if events.length === 0}
            <p class="text-muted-foreground py-4 text-center text-sm">
              No events scheduled. Events are generated automatically when maintenance is created or updated.
            </p>
          {:else}
            <div class="space-y-3">
              {#each events as event (event.id)}
                {@const displayStatus = getEventDisplayStatus(event)}
                {@const eventUpdates = updates.filter((update) => update.event_id === event.id)}
                <div class="space-y-4 rounded-md border p-4">
                  <div class="flex flex-wrap items-center justify-between gap-3">
                    <div class="flex items-center gap-3">
                      <div class="bg-muted flex size-8 items-center justify-center rounded-full">
                        {#if displayStatus.icon === "play"}
                          <PlayCircleIcon class="text-primary size-4" />
                        {:else if displayStatus.icon === "check"}
                          <CheckCircleIcon class="text-muted-foreground size-4" />
                        {:else if displayStatus.icon === "x"}
                          <XCircleIcon class="text-muted-foreground size-4" />
                        {:else}
                          <ClockIcon class="text-muted-foreground size-4" />
                        {/if}
                      </div>
                      <div class="space-y-1">
                        <div class="flex items-center gap-2">
                          <Badge variant={displayStatus.variant}>{displayStatus.label}</Badge>
                        </div>
                        <p class="text-muted-foreground text-sm">
                          <LocalTime value={event.start_date_time} format="MMM d, yyyy HH:mm" />
                          →
                          <LocalTime value={event.end_date_time} format="MMM d, yyyy HH:mm" />
                        </p>
                      </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                      <Button variant="outline" size="sm" onclick={() => openUpdateForm(event.id)}>
                        <PlusIcon class="size-4" />
                        Add Update
                      </Button>
                      {#if event.status === "ONGOING"}
                        <Button
                          variant="outline"
                          size="sm"
                          onclick={() => openEventStatusDialog(event.id, "COMPLETED")}
                        >
                          <CheckCircleIcon class="size-4" />
                          Complete
                        </Button>
                      {/if}
                      {#if event.status === "SCHEDULED" || event.status === "READY" || event.status === "ONGOING"}
                        <Button
                          variant="outline"
                          size="sm"
                          onclick={() => openEventStatusDialog(event.id, "CANCELLED")}
                        >
                          <XCircleIcon class="size-4" />
                          Cancel
                        </Button>
                      {/if}
                      <Button variant="ghost" size="icon" onclick={() => deleteEvent(event.id)}>
                        <TrashIcon class="size-4" />
                      </Button>
                    </div>
                  </div>
                  {#if updateForm?.eventId === event.id && updateForm.updateId === null}
                    <div class="border-t pt-4">
                      {@render updateEditor(
                        "Supports Markdown formatting. Subscribers to maintenance updates get an email.",
                        "Add Update"
                      )}
                    </div>
                  {/if}
                  {#each eventUpdates as update (update.id)}
                    <div class="border-t pt-4">
                      {#if updateForm?.updateId === update.id}
                        {@render updateEditor("Supports Markdown formatting", "Save")}
                      {:else}
                        <div class="flex items-start justify-between">
                          <div class="min-w-0 flex-1 space-y-2">
                            <span class="text-muted-foreground text-sm">
                              <LocalTime value={update.posted_at} format="MMM d, yyyy HH:mm" />
                            </span>
                            <div
                              class="kener-md prose prose-neutral dark:prose-invert prose-code:rounded prose-code:py-[0.2rem] prose-code:font-mono prose-code:text-sm prose-code:font-normal prose-pre:bg-opacity-0 dark:prose-pre:bg-neutral-800 max-w-none overflow-x-auto wrap-break-word"
                            >
                              <SveltePurify html={mdToHTML(update.message)} />
                            </div>
                          </div>
                          <div class="ml-4 flex gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Edit update"
                              onclick={() => openUpdateForm(event.id, update)}
                            >
                              <PencilIcon class="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Delete update"
                              onclick={() => deleteUpdate(update)}
                            >
                              <TrashIcon class="size-4" />
                            </Button>
                          </div>
                        </div>
                      {/if}
                    </div>
                  {/each}
                </div>
              {/each}
            </div>
          {/if}
        </Card.Content>
      </Card.Root>
    {/if}
  {/if}
</div>

<Dialog.Root bind:open={eventStatusDialogOpen}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>{eventStatusDialogCopy.title}</Dialog.Title>
      <Dialog.Description>{eventStatusDialogCopy.description}</Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button variant="outline" onclick={closeEventStatusDialog} disabled={updatingEventStatus}>
        {eventStatusDialogCopy.cancelLabel}
      </Button>
      <Button
        variant={eventStatusDialogCopy.confirmVariant}
        onclick={confirmEventStatusUpdate}
        disabled={updatingEventStatus || !pendingEventStatusUpdate}
      >
        {#if updatingEventStatus}
          <Loader class="size-4 animate-spin" />
        {/if}
        {eventStatusDialogCopy.confirmLabel}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
