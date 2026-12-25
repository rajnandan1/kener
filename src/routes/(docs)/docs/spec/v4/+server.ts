// routes/+server.ts
import { ScalarApiReference } from "@scalar/sveltekit";
import type { RequestHandler } from "./$types";
import { asset } from "$app/paths";

const render = ScalarApiReference({
  url: asset("/docs/spec/v4/spec.json"),
  hideModels: true,
  hideTestRequestButton: false,
  theme: "kepler",
  darkMode: true,
  layout: "modern",
  persistAuth: true,
  hideClientButton: true,
  proxyUrl: "https://proxy.scalar.com",
  customCss: `
    section.introduction-section {
      background-image: url("https://kener.ing/logo96.png");
      background-repeat: no-repeat;
      background-position: left 0px top 20px;
      background-size: 48px 48px;
    }
  `,
  metaData: {
    title: "Kener API Reference",
    description: "Kener free open source status page API Reference",
    ogDescription: "Kener free open source status page API Reference",
    ogTitle: "Kener API Reference",
    ogImage: "https://kener.ing/og.jpg",

    twitterCard: "summary_large_image",
    twitterTitle: "Kener API Reference",
    twitterDescription: "Kener free open source status page API Reference",
    twitterImage: "https://kener.ing/og.jpg",
  },
  favicon: "https://kener.ing/logo96.png",
});
// Scalar applies `metaData` in the browser, so crawlers that run no JavaScript would find no tags.
const head = `<title>Kener API Reference</title>
    <meta name="description" content="Kener free open source status page API Reference" />
    <link rel="canonical" href="https://kener.ing/docs/spec/v4" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://kener.ing/docs/spec/v4" />
    <meta property="og:title" content="Kener API Reference" />
    <meta property="og:description" content="Kener free open source status page API Reference" />
    <meta property="og:site_name" content="Kener Docs" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:image" content="https://kener.ing/og.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Kener: open source status page, running on your own server, above a wall of uptime bars" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Kener API Reference" />
    <meta name="twitter:description" content="Kener free open source status page API Reference" />
    <meta name="twitter:image" content="https://kener.ing/og.jpg" />`;

export const GET: RequestHandler = async () => {
  const response = render();
  const html = await response.text();
  return new Response(html.replace(/<title>.*?<\/title>/, head), { headers: response.headers });
};
