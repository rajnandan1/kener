<script lang="ts">
  import type { DocsConfig } from "$lib/types/docs";
  import { base, resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import Check from "@lucide/svelte/icons/check";
  import Copy from "@lucide/svelte/icons/copy";
  import Search from "@lucide/svelte/icons/search";
  import { docsHref, docsTabHref } from "./docs-links";
  import DocsNavbar from "./DocsNavbar.svelte";
  import LandingIncidentDemo, { type DemoMonitor, type DemoScreen } from "./LandingIncidentDemo.svelte";

  interface Props {
    data: {
      config: DocsConfig;
      languageCount: number;
    };
  }

  let { data }: Props = $props();

  const GITHUB_URL = "https://github.com/rajnandan1/kener";

  let searchOpen = $state(false);
  let copied = $state("");

  function getHref(path: string): string {
    return docsHref(data.config, path);
  }

  async function copy(command: string) {
    await navigator.clipboard.writeText(command);
    copied = command;
    setTimeout(() => (copied = ""), 1600);
  }

  const tabs = $derived(data.config.navigation?.tabs ?? []);
  const discordUrl = $derived(data.config.footerLinks?.find((link) => link.name === "Discord")?.url);
  const quickStartHref = $derived(getHref("/docs/getting-started/quick-start"));

  const monitors: DemoMonitor[] = $derived(
    [
      { name: "API", page: "api", ok: "200 in 142 ms", fail: "503 in 1204 ms" },
      { name: "Ping", page: "ping", ok: "reply in 18 ms", fail: "no reply" },
      { name: "TCP", page: "tcp", ok: "port 5432 open", fail: "port 5432 closed" },
      { name: "DNS", page: "dns", ok: "A record matches", fail: "A record missing" },
      { name: "SSL", page: "ssl", ok: "61 days left", fail: "expires tomorrow" },
      { name: "SQL", page: "sql", ok: "query in 9 ms", fail: "query timed out" },
      { name: "Heartbeat", page: "heartbeat", ok: "ping 40 s ago", fail: "ping 12 min ago" },
      { name: "GameDig", page: "gamedig", ok: "server answers", fail: "server offline" },
      { name: "gRPC", page: "grpc", ok: "SERVING", fail: "NOT_SERVING" },
      { name: "Prometheus", page: "prometheus", ok: "0.2 below limit", fail: "0.9 over limit" },
      { name: "Docker", page: "docker", ok: "container healthy", fail: "container exited" },
      { name: "Group", page: "group", ok: "4 of 4 up", fail: "2 of 4 up" }
    ].map(({ page, ...monitor }) => ({ ...monitor, href: getHref(`/docs/monitors/${page}`) }))
  );

  const screens: DemoScreen[] = $derived([
    {
      label: "Alert",
      image: "alert",
      alt: "The Kener alert form: alert when the status is DOWN, after 3 failures, with severity CRITICAL",
      title: "The third failed check sends an alert",
      text: "This alert waits for three failures in a row, so one slow response wakes no one. Then it posts to Slack and email, and opens an incident.",
      link: "Alerting guide",
      href: getHref("/docs/alerting/overview"),
      tone: "down"
    },
    {
      label: "Status",
      image: "status",
      alt: "A Kener status page that shows Partial System Outage and a failing Checkout API",
      title: "Your users see it on your status page",
      text: `The page shows what is down and what still works. Give each product its own page, in any of ${data.languageCount} languages.`,
      link: "Pages guide",
      href: getHref("/docs/pages"),
      tone: "down"
    },
    {
      label: "Incident",
      image: "incident",
      alt: "A Kener incident page with an INVESTIGATING update and an IDENTIFIED update",
      title: "Your team posts what it knows",
      text: "Subscribers get each update by email. There is no limit on how many people can subscribe.",
      link: "Incident guide",
      href: getHref("/docs/incidents/overview"),
      tone: "down"
    },
    {
      label: "Resolved",
      image: "resolved",
      alt: "The same incident with four updates, from INVESTIGATING at 2:41 PM to RESOLVED at 3:24 PM",
      title: "Resolved, and the record stays",
      text: "The timeline stays on your status page, so nobody has to ask what happened.",
      link: "Incident updates",
      href: getHref("/docs/incidents/updates"),
      tone: "up"
    }
  ]);

  const steps = [
    {
      title: "Clone the repository",
      code: "git clone \\\nhttps://github.com/rajnandan1/kener.git\ncd kener",
      copy: true
    },
    {
      title: "Set a secret and your URL in docker-compose.yml",
      code: "KENER_SECRET_KEY: a_random_string\nORIGIN: https://status.example.com",
      copy: false
    },
    { title: "Start Kener and Redis", code: "docker compose up -d", copy: true },
    { title: "Open it and create your account", code: "http://localhost:3000", copy: false }
  ];

  const features = $derived([
    { title: "Maintenance", text: "Plan one window, or repeat it with a rule.", href: "/docs/maintenances/overview" },
    {
      title: "Subscribers",
      text: "Let people follow incidents and maintenance by email.",
      href: "/docs/subscriptions"
    },
    { title: "Roles", text: "Start with admin, editor, and member. Then add your own.", href: "/docs/user-management" },
    { title: "Sign-in", text: "Let your team log in through your OpenID Connect provider.", href: "/docs/oidc" },
    {
      title: "Languages",
      text: `Show the page in ${data.languageCount} languages.`,
      href: "/docs/internationalization"
    },
    { title: "Branding", text: "Set the logo, colors, fonts, CSS, and JS.", href: "/docs/setup/customizations" },
    { title: "Badges and embeds", text: "Put live status in a README or an app.", href: "/docs/sharing" },
    { title: "RSS", text: "Publish incidents and maintenance as a feed.", href: "/docs/rss-feed" },
    { title: "REST API", text: "Read and write monitors, incidents, and maintenance.", href: "/docs/spec/v4/" },
    { title: "Secrets", text: "Keep tokens in environment variables.", href: "/docs/setup/environment-variables" }
  ]);

  const comparisonRows: { feature: string; kener: string; others: [string, string, string] }[] = $derived([
    { feature: "Self-hosted", kener: "Yes", others: ["GitHub only", "Yes", "No"] },
    { feature: "Monitor types", kener: String(monitors.length), others: ["1", "10+", "External"] },
    { feature: "Incident management", kener: "Full lifecycle", others: ["GitHub Issues", "No", "Yes"] },
    { feature: "Recurring maintenance", kener: "RRULE", others: ["Basic", "Basic", "Basic"] },
    { feature: "Subscriber notifications", kener: "Unlimited", others: ["No", "No", "Capped"] },
    { feature: "Roles", kener: "3 built in, plus custom", others: ["No", "No", "Paid tiers"] },
    { feature: "REST API", kener: "Read and write", others: ["Read-only", "Yes", "Yes"] },
    { feature: "Cost", kener: "Free", others: ["Free", "Free", "$29–1,499/mo"] }
  ]);
</script>

<svelte:head>
  <title>{data.config.name} - Open Source Status Page | Self-Hosted Docker Status Page & Uptime Monitor</title>
  <meta
    name="description"
    content="{data.config
      .name} is a free, open-source status page system you can self-host with Docker. Monitor APIs, Ping, TCP, DNS, SSL, and SQL services. Features incident management, maintenance scheduling, real-time notifications, embeddable widgets, and a REST API. Supports {monitors.length} monitor types and {data.languageCount} languages."
  />
  <meta
    name="keywords"
    content="open source status page, docker status page, self-hosted status page, uptime monitor, incident management, status page tool, free status page, kener, status page docker compose, open source uptime monitoring"
  />
  <link rel="icon" href={data.config.favicon ? clientResolver(resolve, data.config.favicon) : data.config.favicon} />
  <link rel="canonical" href="https://kener.ing/docs" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="https://kener.ing/docs" />
  <meta property="og:title" content="{data.config.name} - Open Source Status Page | Self-Hosted with Docker" />
  <meta
    property="og:description"
    content="Free, open-source status page you can self-host with Docker. Monitor {monitors.length} service types, manage incidents, schedule maintenance, and notify subscribers. Deploy with Docker Compose."
  />
  <meta property="og:image" content="https://kener.ing/og.jpg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta
    property="og:image:alt"
    content="Kener: open source status page, running on your own server, above a wall of uptime bars"
  />
  <meta property="og:site_name" content={data.config.name} />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{data.config.name} - Open Source Status Page & Docker Uptime Monitor" />
  <meta
    name="twitter:description"
    content="Free, self-hosted status page with Docker support. Monitor APIs, DNS, SSL, and more. Incident management, maintenance scheduling, and real-time notifications out of the box."
  />
  <meta name="twitter:image" content="https://kener.ing/og.jpg" />
  <meta
    name="twitter:image:alt"
    content="Kener: open source status page, running on your own server, above a wall of uptime bars"
  />
  {@html `<script type="application/ld+json">${JSON.stringify([
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Kener",
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Linux, macOS, Windows, Docker",
      description:
        "Kener is a free, open-source status page system and uptime monitor. Self-host with Docker or deploy to Railway and Render. Supports 12 monitor types including API, Ping, TCP, DNS, SSL, SQL, gRPC, Prometheus, and Docker.",
      url: "https://kener.ing",
      downloadUrl: "https://github.com/rajnandan1/kener",
      softwareVersion: "latest",
      license: "https://opensource.org/licenses/MIT",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD"
      },
      author: {
        "@type": "Person",
        name: "Raj Nandan Sharma",
        url: "https://github.com/rajnandan1"
      },
      aggregateRating: {
        "@type": "AggregateRating",
        ratingValue: "5",
        ratingCount: "1",
        bestRating: "5"
      },
      featureList:
        "Uptime Monitoring, Incident Management, Maintenance Scheduling, Status Page, Docker Deployment, REST API, Email Notifications, Slack Integration, Discord Integration, Webhook Alerts, Embeddable Widgets, Multi-language Support, Dark Mode"
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is Kener?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Kener is a free, open-source status page system built with SvelteKit and Node.js. It provides real-time uptime monitoring across 12 service types, incident management, maintenance scheduling, and customizable dashboards. You can self-host it with Docker, or one-click deploy to Railway and Render."
          }
        },
        {
          "@type": "Question",
          name: "How do I deploy Kener with Docker?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Kener can be deployed with a single docker-compose.yml file. Run 'docker compose up -d' to start. It supports SQLite (default), PostgreSQL, and MySQL databases. You need Redis for the job queue. One-click deploy options are also available for Railway and Render."
          }
        },
        {
          "@type": "Question",
          name: "What types of monitors does Kener support?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Kener supports 12 monitor types: API (HTTP), Ping, TCP, DNS, SSL certificate, SQL database, Heartbeat, GameDig (game server), gRPC, Prometheus, Docker, and Group. Each monitor type can be configured with custom check intervals, thresholds, and alerting rules."
          }
        },
        {
          "@type": "Question",
          name: "Is Kener a good alternative to Statuspage, Betteruptime, or Upptime?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Kener is a free, MIT-licensed, open-source alternative to paid status page services like Atlassian Statuspage, Better Uptime, and Instatus. Unlike SaaS options, Kener gives you full control over your data with self-hosted Docker deployment, supports 12 monitor types and many languages, and includes incident management, maintenance scheduling, and subscriber notifications at no cost."
          }
        },
        {
          "@type": "Question",
          name: "Does Kener support incident management?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes, Kener has full incident management with transparent timelines, status updates, acknowledgements, and clear communication workflows. You can create, update, and resolve incidents through the admin dashboard or the REST API."
          }
        },
        {
          "@type": "Question",
          name: "Can I customize the look and feel of my Kener status page?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes, Kener offers extensive customization including custom logos, colors, CSS, theme behavior (light/dark mode), localization, and multiple branded status pages from a single instance. It also supports embeddable status widgets and uptime badges."
          }
        },
        {
          "@type": "Question",
          name: "Does Kener have an API?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes, Kener provides a complete REST API (v4) for automating incidents, monitor operations, and reporting. API access is secured with Bearer token authentication and supports full CRUD operations."
          }
        },
        {
          "@type": "Question",
          name: "What notification channels does Kener support?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Kener supports notifications via email, webhooks, Slack, and Discord. It uses a trigger-based workflow system where you can configure smart conditions to route alerts and automate operational notifications to your team."
          }
        },
        {
          "@type": "Question",
          name: "Is Kener free and open source?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes, Kener is 100% free and open-source, licensed under the MIT license. The source code is available on GitHub at github.com/rajnandan1/kener. There are no paid tiers or premium features — every feature is available to all users."
          }
        }
      ]
    }
  ])}</script>`}
</svelte:head>

<div class="landing">
  <DocsNavbar config={data.config} bind:searchOpen />

  <main>
    <section class="hero">
      <div class="lead">
        <h1>Open source status page, running on your own server</h1>
        <div class="lead-side">
          <p>
            Kener checks your services, tells your users what is broken, and keeps the history. Take a monitor down to
            see how, or open one of the {monitors.length} types to read its guide.
          </p>
          <div class="actions">
            <a href={quickStartHref} class="button solid">Get started</a>
            <a href={getHref("/docs/spec/v4/")} class="text-link" rel="external">API reference</a>
          </div>
        </div>
      </div>
      <LandingIncidentDemo {monitors} {screens} />
    </section>

    <section class="index">
      <div class="wrap">
        <div class="lead">
          <h2>Find the page you need in the docs</h2>
          <div class="lead-side">
            <button type="button" class="button ink" onclick={() => (searchOpen = true)}>
              <Search size={16} />Search the docs
            </button>
          </div>
        </div>
        <div class="index-columns">
          {#each data.config.sidebar as group (group.group)}
            <div class:wide={group.pages.length > 8}>
              <h3>{group.group}</h3>
              <ul>
                {#each group.pages as page (page.slug)}
                  <li><a href={getHref(`/docs/${page.pages?.[0]?.slug ?? page.slug}`)}>{page.title}</a></li>
                {/each}
              </ul>
            </div>
          {/each}
          <div>
            <h3>Reference</h3>
            <ul>
              {#each tabs.slice(1) as tab (tab.name)}
                <li><a href={docsTabHref(data.config, tab)} rel={tab.url ? "external" : undefined}>{tab.name}</a></li>
              {/each}
              <li><a href={getHref("/docs/llms.txt")} rel="external">llms.txt</a></li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <section class="frame">
      <div class="statement lead">
        <h2>From git clone to a running status page in four steps</h2>
        <p class="lead-side">SQLite is the default database, so Redis is the only other service you run.</p>
      </div>
      <ol class="steps">
        {#each steps as step (step.title)}
          <li>
            <div class="step-head">
              <h3>{step.title}</h3>
              {#if step.copy}
                <button type="button" onclick={() => copy(step.code)} aria-label="Copy: {step.title}">
                  {#if copied === step.code}<Check size={15} />{:else}<Copy size={15} />{/if}
                </button>
              {/if}
            </div>
            <pre><code>{step.code}</code></pre>
          </li>
        {/each}
      </ol>
    </section>

    <dl class="runs">
      <div>
        <dt>Deploy on</dt>
        <dd>
          <a href={getHref("/docs/setup/deployment")}>Docker</a>
          <a
            href="https://railway.com/deploy/spSvic?referralCode=1Pn7vs&utm_medium=integration&utm_source=template&utm_campaign=generic"
            target="_blank"
            rel="noopener noreferrer">Railway</a
          >
          <a
            href="https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Frajnandan1%2Fkener"
            target="_blank"
            rel="noopener noreferrer">Render</a
          >
        </dd>
      </div>
      <div>
        <dt>Existing Zeabur installation?</dt>
        <dd><a href={getHref("/docs/setup/deployment#migrating-from-zeabur")}>Shutdown and migration guidance</a></dd>
      </div>
      <div>
        <dt>Store data in</dt>
        <dd><a href={getHref("/docs/setup/database-setup")}>SQLite, PostgreSQL, or MySQL</a></dd>
      </div>
    </dl>

    <section class="more">
      <h2>Also built in</h2>
      <ul>
        {#each features as feature (feature.title)}
          <li>
            <a href={getHref(feature.href)} rel={feature.href.startsWith("/docs/spec/") ? "external" : undefined}>
              <strong>{feature.title}</strong>
              <span>{feature.text}</span>
            </a>
          </li>
        {/each}
      </ul>
    </section>

    <section class="compare">
      <div class="lead">
        <h2>How Kener compares</h2>
        <div class="lead-side">
          <p>
            The <a href={getHref("/docs/guides/comparison")}>full comparison</a> covers ten tools, and says where each one
            fits better.
          </p>
        </div>
      </div>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="table-scroll" tabindex="0" role="region" aria-label="Comparison table">
        <table>
          <thead>
            <tr>
              <th scope="col">Feature</th>
              <th scope="col" class="own">Kener</th>
              <th scope="col">Upptime</th>
              <th scope="col">Uptime Kuma</th>
              <th scope="col">Statuspage</th>
            </tr>
          </thead>
          <tbody>
            {#each comparisonRows as row (row.feature)}
              <tr>
                <th scope="row">{row.feature}</th>
                <td class="own">{row.kener}</td>
                {#each row.others as value, i (i)}<td>{value}</td>{/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>

    <section class="community">
      <h2>Free, MIT licensed, and built in the open</h2>
      <div class="community-links">
        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
          <strong>Star it on GitHub</strong>Read the code, report a bug, or send a pull request.
        </a>
        {#if discordUrl}
          <a href={discordUrl} target="_blank" rel="noopener noreferrer">
            <strong>Ask on Discord</strong>Get help with your setup from people who run Kener.
          </a>
        {/if}
        <a href={getHref("/docs/showcase/showcase")}>
          <strong>See who uses it</strong>Visit live status pages, then add yours to the list.
        </a>
      </div>
    </section>
  </main>

  <footer>
    <a href={getHref("/docs")} class="brand">
      <img src="{base}/logo96.png" alt="" width="24" height="24" />
      {data.config.name}
    </a>
    <div>
      {#each data.config.footerLinks ?? [] as link (link.url)}
        <a href={link.url} target="_blank" rel="noopener noreferrer">{link.name}</a>
      {/each}
    </div>
  </footer>
</div>

<style>
  /* The page is drawn with the product's own parts: uptime bars and the default status colors
     that seedSiteData.ts gives a new install. Orange is the logo's own #ff6600. */
  .landing {
    --up: #67ab95;
    --degraded: #e6ca61;
    --down: #ca3038;
    --maintenance: #6679cc;
    --orange: #ff6600;
    --ink: oklch(0.141 0.005 285.823);
    --line: color-mix(in oklch, var(--foreground) 13%, transparent);
    --r-surface: 12px;
    --r-control: 8px;
    --gutter: 16px;
    --section: 5rem;

    min-height: 100vh;
    background: var(--background);
    color: var(--foreground);
    font-size: 1rem;
    line-height: 1.55;
  }

  @media (min-width: 600px) {
    .landing {
      --gutter: 24px;
    }
  }

  @media (min-width: 1240px) {
    .landing {
      --section: 7.5rem;
    }
  }

  .hero,
  .runs,
  .frame,
  .more,
  .wrap,
  .compare,
  .community,
  footer {
    width: min(100% - 2 * var(--docs-margin), 1360px);
    margin-inline: auto;
  }

  .landing :global(:is(a, button, [tabindex]):focus-visible) {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  h1,
  h2 {
    font-weight: 500;
    letter-spacing: -0.04em;
    text-wrap: balance;
  }

  h1 {
    font-size: clamp(2.375rem, 5vw, 4.25rem);
    line-height: 1.04;
  }

  h2 {
    font-size: clamp(1.875rem, 3.4vw, 3rem);
    line-height: 1.1;
  }

  h3 {
    font-weight: 500;
    letter-spacing: -0.015em;
  }

  pre,
  code {
    font-family: "Geist Mono", ui-monospace, monospace;
  }

  /* ===== Headline left, support right ===== */
  .lead {
    display: grid;
    gap: 1.5rem var(--gutter);
  }

  .lead-side {
    max-width: 30rem;
    color: var(--muted-foreground);
  }

  @media (min-width: 905px) {
    .lead {
      grid-template-columns: 7fr 4fr;
      justify-content: space-between;
      align-items: end;
    }

    .lead-side {
      justify-self: end;
    }
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 1.25rem;
    margin-top: 1.25rem;
    color: var(--foreground);
  }

  .button {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    height: 44px;
    padding: 0 1.125rem;
    border-radius: var(--r-control);
    font-size: 0.9375rem;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.2s;
  }

  .solid {
    background: var(--orange);
    color: var(--ink);
  }

  .solid:hover {
    background: color-mix(in oklch, var(--orange) 86%, white);
  }

  .ink {
    background: var(--ink);
    color: #fff;
  }

  .ink:hover {
    background: color-mix(in oklch, var(--ink) 86%, white);
  }

  .text-link,
  .lead-side p a {
    color: var(--foreground);
    font-weight: 500;
    text-decoration: underline;
    text-decoration-color: color-mix(in oklch, currentColor 35%, transparent);
    text-underline-offset: 4px;
    transition: text-decoration-color 0.2s;
  }

  .text-link:hover,
  .lead-side p a:hover {
    text-decoration-color: currentColor;
  }

  /* ===== Opening screen ===== */
  .hero {
    padding-top: clamp(2.25rem, 5vh, 3.75rem);
  }

  .hero .lead {
    margin-bottom: clamp(1.75rem, 4vh, 2.75rem);
  }

  .runs {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 1rem 3rem;
    padding-top: 1.75rem;
  }

  .runs div,
  .runs dd {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.5rem;
  }

  .runs dt {
    color: var(--muted-foreground);
  }

  .runs a {
    font-weight: 500;
  }

  .runs a:hover {
    text-decoration: underline;
    text-underline-offset: 4px;
  }

  /* ===== Quick start frame ===== */
  .frame {
    margin-top: var(--section);
    border: 1px solid var(--line);
    border-radius: var(--r-surface);
    overflow: hidden;
  }

  .statement {
    padding: clamp(1.75rem, 3.5vw, 3rem) clamp(1.25rem, 2vw, 1.75rem);
  }

  .statement h2 {
    max-width: 18ch;
  }

  .steps {
    display: grid;
    gap: 1px;
    background: var(--line);
    border-top: 1px solid var(--line);
  }

  .steps li {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 1.5rem;
    min-width: 0;
    padding: 1.5rem clamp(1.25rem, 2vw, 1.75rem);
    background: var(--background);
  }

  @media (min-width: 600px) {
    .steps {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1400px) {
    .steps {
      grid-template-columns: 1.9fr 1.6fr 1.1fr 1.2fr;
    }
  }

  .step-head {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
  }

  pre {
    padding: 0.875rem 1rem;
    border-radius: var(--r-control);
    background: var(--muted);
    font-size: 0.8125rem;
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  @media (max-width: 599px) {
    pre {
      font-size: 0.75rem;
    }
  }

  .step-head button {
    flex: none;
    margin: -4px -4px 0 0;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 6px;
    cursor: pointer;
    transition: background 0.2s;
  }

  .step-head button:hover {
    background: color-mix(in oklch, var(--foreground) 10%, transparent);
  }

  .more,
  .compare,
  .community {
    padding-top: var(--section);
  }

  /* ===== Feature list ===== */
  .more {
    display: grid;
    gap: 2rem var(--gutter);
  }

  .more ul {
    display: grid;
    column-gap: var(--gutter);
  }

  .more li {
    border-top: 1px solid var(--line);
  }

  .more li a {
    display: block;
    height: 100%;
    padding: 0.875rem 0 1.125rem;
  }

  .more strong {
    display: block;
    font-weight: 500;
  }

  .more span {
    color: var(--muted-foreground);
  }

  .more a:hover strong {
    text-decoration: underline;
    text-underline-offset: 4px;
  }

  @media (min-width: 600px) {
    .more ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 905px) {
    .more {
      grid-template-columns: 4fr 8fr;
    }
  }

  /* ===== Docs index band ===== */
  .index {
    margin-top: clamp(3rem, 6vw, 4.5rem);
    padding-block: clamp(3rem, 6vw, 5rem);
    background: var(--orange);
    color: var(--ink);
  }

  .index :global(:focus-visible) {
    outline-color: var(--ink);
  }

  .index-columns {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2.5rem var(--gutter);
    margin-top: clamp(2rem, 4vw, 3.5rem);
  }

  @media (min-width: 905px) {
    .index-columns {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }

  .wide {
    grid-column: span 2;
  }

  .wide ul {
    columns: 2;
    column-gap: var(--gutter);
  }

  .index h3 {
    margin-bottom: 0.75rem;
    font-size: 1.25rem;
  }

  .index li a {
    display: inline-block;
    padding: 0.25rem 0;
  }

  .index li a:hover {
    text-decoration: underline;
    text-underline-offset: 4px;
  }

  /* ===== Comparison ===== */
  .table-scroll {
    margin-top: 3rem;
    overflow-x: auto;
  }

  table {
    width: 100%;
    min-width: 46rem;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  th,
  td {
    padding: 0.875rem 1rem;
    border-bottom: 1px solid var(--line);
    text-align: left;
    font-weight: 400;
    color: var(--muted-foreground);
  }

  th:first-child {
    padding-left: 0;
  }

  thead th,
  tbody th {
    color: var(--foreground);
    font-weight: 500;
  }

  .own {
    background: color-mix(in oklch, var(--orange) 12%, transparent);
    color: var(--foreground);
    font-weight: 500;
  }

  /* ===== Community ===== */
  .community-links {
    display: grid;
    gap: 6px;
    margin-top: 3rem;
  }

  .community-links a {
    padding: 1.5rem;
    border: 1px solid var(--line);
    border-radius: var(--r-surface);
    color: var(--muted-foreground);
    transition: background 0.2s;
  }

  .community-links a:hover {
    background: var(--muted);
  }

  .community-links strong {
    display: block;
    margin-bottom: 2.5rem;
    color: var(--foreground);
    font-size: 1.25rem;
    font-weight: 500;
    letter-spacing: -0.02em;
  }

  @media (min-width: 905px) {
    .community-links {
      grid-template-columns: repeat(3, 1fr);
    }
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 1rem 2rem;
    padding-block: 5rem 2.5rem;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 0.625rem;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  footer div {
    display: flex;
    gap: 1.5rem;
  }

  footer div a {
    color: var(--muted-foreground);
  }

  footer div a:hover {
    color: var(--foreground);
  }

  @media (prefers-reduced-motion: no-preference) {
    :global(html:has(.landing)) {
      scroll-behavior: smooth;
    }
  }
</style>
