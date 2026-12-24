---
title: Site Customizations
description: Configure footer, colors, fonts, theme, announcements, and custom CSS behavior
---

Use **Manage → Customizations** to control visual behavior of the public status page.

Changing footer HTML or announcements requires `settings.write` and [`advanced.write`](/docs/v4/user-management#advanced-settings). Editors can still change colors, fonts, and CSS.

## What you can customize {#what-you-can-customize}

- Site footer HTML
- Status colors (light + dark)
- Status bar layout (joined or separated) and bar color
- Font source and font family
- Default theme and theme toggle
- Site-wide announcement banner
- Custom CSS
- Page ordering in the page switcher

## Runtime impact map {#runtime-impact-map}

| Customization  | Stored key                  | Runtime impact                                                |
| -------------- | --------------------------- | ------------------------------------------------------------- |
| Footer         | `footerHTML`                | Rendered by public footer component                           |
| Status colors  | `colors`, `colorsDark`      | Injected as CSS variables in public layout `<head>`           |
| Status bars    | `barLayout`, `barStyle`     | Sets the shape and the coloring of the daily uptime bars      |
| Font           | `font` (`cssSrc`, `family`) | Loads font stylesheet and applies global `--font-family`      |
| Theme defaults | `theme`, `themeToggle`      | Sets initial mode and controls whether users can toggle theme |
| Announcement   | `announcement`              | Renders site banner when title + message are present          |
| Custom CSS     | `customCSS`                 | Injected as `<style>` block in public layout `<head>`         |
| Page ordering  | `pageOrderingSettings`      | Controls page display order in the public page switcher       |

## Footer HTML {#footer-html}

Footer content is rendered as HTML on the public page.

> [!CAUTION]
> Keep footer HTML trusted and minimal. It is rendered directly.

## Colors and fonts {#colors-and-fonts}

Color settings feed CSS variables for status/accent colors in the public layout.

Status bars and per-minute squares are drawn on a canvas, so they do not use CSS variables: in dark mode they use the dark status colors, or the light ones when no dark set is saved.

Choose a Google Fonts or Bunny Fonts stylesheet and enter the family name. For other font hosts, use [Custom CSS with `@font-face`](/docs/v4/guides/custom-fonts#use-a-self-hosted-font).

## Status bars {#status-bars}

`barLayout` sets how the daily uptime bars look on the status page, monitor pages, and embeds:

- `JOINED` (default): the days form one continuous strip.
- `SEPARATED`: each day is its own bar with a small gap and rounded corners. The gap shrinks on narrow screens.

`barStyle` sets how a day with more than one status is colored. In **Manage → Customizations → Status Bars** it is called **Bar Color**:

- `PARTIAL` (default), **Share of the day**: each status fills a part of the bar that matches its share of the day. Down, degraded, and maintenance each get at least 5% of the bar height, so a short outage is a thin line.
- `FULL`, **Worst status of the day**: the whole bar has one color. Down wins over degraded, degraded wins over maintenance, and maintenance wins over up. A day with one minute of downtime is a full down-colored bar. The tooltip text has the same color.

A day with no data stays gray with either value. A site upgraded from v3 with `FULL` already chosen shows one-color bars.

The card shows a live preview before you save. It uses the number of days set for the selected page, on desktop or mobile.

## Theme and announcement {#theme-and-announcement}

- `theme` sets default mode (`light`, `dark`, `system`)
- `themeToggle` controls whether users can switch theme in UI
- announcement banner appears when both `title` and `message` are set

## Custom CSS {#custom-css-status}

`customCSS` is injected as a `<style>` block in the public layout `<head>`. Do not include `<style>` tags — only raw CSS.

Kener skips invalid font family names and custom CSS containing a closing style tag when it renders a page. You can still review and correct the saved values in **Manage → Customizations**.

Use Custom CSS to override styles, add `@font-face` rules for self-hosted fonts, or customize the status page appearance beyond the built-in settings.

See [Custom Fonts guide](/docs/v4/guides/custom-fonts) for font-specific examples.

## Page ordering {#page-ordering}

Control the display order of pages in the public page switcher.

- **Enable custom page ordering** — when enabled, pages appear in the saved order instead of creation order.
- Use the up/down arrows to reorder pages.
- New pages added after saving will appear at the end of the list automatically.
- Disabling ordering reverts the public display to default (creation order) but preserves your saved order for later re-enabling.

Stored as `pageOrderingSettings` with `enabled` (boolean) and `order` (array of page IDs).

## Verify changes {#verify-changes}

- Update footer and refresh page.
- Change color values and confirm status/accent colors update.
- Switch the status bar layout or bar color and confirm the monitor bars change.
- Set font URL/family and confirm typography changes.
- Toggle theme settings and verify theme toggle visibility.
- Create announcement and verify banner appears.
- Enable page ordering, reorder pages, and verify the page switcher reflects the new order.
