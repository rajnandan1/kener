import {
  IsValidAnalytics,
  IsValidColors,
  IsValidHero,
  IsValidFont,
  IsValidI18n,
  IsValidJSONArray,
  IsValidJSONString,
  IsHttpOrigin,
  IsValidNav,
  IsValidURL,
} from "./validators.js";
import { IsStatusBarLayout } from "../../statusBarLayout.js";

interface SiteDataKey {
  key: string;
  dashboardAccess: "standard" | "advanced" | "allPermissions";
  isValid: (value: string) => boolean;
  data_type: string;
}

export const siteDataKeys: SiteDataKey[] = [
  {
    key: "title",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string" && value.trim().length > 0,
    data_type: "string",
  },
  {
    key: "siteName",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string" && value.trim().length > 0,
    data_type: "string",
  },
  {
    key: "siteURL",
    dashboardAccess: "advanced",
    isValid: (value) => IsValidURL(value) || IsHttpOrigin(value),
    data_type: "string",
  },
  {
    key: "homeDataMaxDays",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "home",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string" && value.trim().length > 0,
    data_type: "string",
  },
  {
    key: "favicon",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "logo",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "metaTags",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "nav",
    dashboardAccess: "advanced",
    isValid: IsValidNav,
    data_type: "object",
  },
  {
    key: "hero",
    dashboardAccess: "standard",
    isValid: IsValidHero,
    data_type: "object",
  },
  {
    key: "footerHTML",
    dashboardAccess: "advanced",
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "kenerTheme",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "customCSS",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string" && !/<\/style/i.test(value),
    data_type: "string",
  },
  {
    key: "i18n",
    dashboardAccess: "standard",
    isValid: IsValidI18n,
    data_type: "object",
  },
  {
    key: "pattern",
    dashboardAccess: "standard",
    //string dots or squares or circle
    isValid: (value) =>
      typeof value === "string" &&
      [
        "dots",
        "squares",
        "tiles",
        "none",
        "radial-blue",
        "radial-mono",
        "radial-midnight",
        "circle-mono",
        "carbon-fibre",
        "texture-sky",
        "angular-mono",
        "angular-spring",
        "angular-bloom",
        "pets",
      ].includes(value),
    data_type: "string",
  },
  {
    key: "analytics",
    dashboardAccess: "advanced",
    isValid: IsValidAnalytics,
    data_type: "object",
  },
  {
    key: "theme",
    dashboardAccess: "standard",
    //light dark system none
    isValid: (value) => typeof value === "string" && ["light", "dark", "system", "none"].includes(value),
    data_type: "string",
  },
  {
    key: "themeToggle",
    dashboardAccess: "standard",
    //boolean
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "tzToggle",
    dashboardAccess: "standard",
    //boolean
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "showSiteStatus",
    dashboardAccess: "standard",
    //boolean
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "barStyle",
    dashboardAccess: "standard",
    //PARTIAL or FULL
    isValid: (value) => typeof value === "string" && ["PARTIAL", "FULL"].includes(value),
    data_type: "string",
  },
  {
    key: "barRoundness",
    dashboardAccess: "standard",
    //SHARP or ROUNDED
    isValid: (value) => typeof value === "string" && ["SHARP", "ROUNDED"].includes(value),
    data_type: "string",
  },
  {
    key: "barLayout",
    dashboardAccess: "standard",
    //JOINED or SEPARATED, see $lib/statusBarLayout.ts
    isValid: IsStatusBarLayout,
    data_type: "string",
  },
  {
    key: "summaryStyle",
    dashboardAccess: "standard",
    //CURRENT or DAY
    isValid: (value) => typeof value === "string" && ["CURRENT", "DAY"].includes(value),
    data_type: "string",
  },
  {
    key: "colors",
    dashboardAccess: "standard",
    isValid: IsValidColors,
    data_type: "object",
  },
  {
    key: "colorsDark",
    dashboardAccess: "standard",
    isValid: IsValidColors,
    data_type: "object",
  },
  {
    key: "font",
    dashboardAccess: "standard",
    isValid: IsValidFont,
    data_type: "object",
  },
  {
    key: "monitorSort",
    dashboardAccess: "standard",
    isValid: IsValidJSONArray,
    data_type: "object",
  },
  {
    key: "categories",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "homeIncidentCount",
    dashboardAccess: "standard",
    isValid: (value) => parseInt(value) >= 0,
    data_type: "string",
  },
  {
    key: "homeIncidentStartTimeWithin",
    dashboardAccess: "standard",
    isValid: (value) => parseInt(value) >= 1,
    data_type: "string",
  },
  {
    key: "incidentGroupView",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string" && value.trim().length > 0,
    data_type: "string",
  },
  {
    key: "analytics.googleTagManager",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "analytics.plausible",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "analytics.mixpanel",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "analytics.amplitude",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "analytics.clarity",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "analytics.umami",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "analytics.posthog",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "analytics.openpanel",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "captcha.hcaptcha",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "captcha.recaptcha",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "captcha.turnstile",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "subscriptionsSettings",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "subMenuOptions",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "announcement",
    dashboardAccess: "advanced",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "dataRetentionPolicy",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "eventDisplaySettings",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "socialPreviewImage",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "globalPageVisibilitySettings",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "pageOrderingSettings",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "dateAndTimeFormat",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "metaSiteTitle",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "metaSiteDescription",
    dashboardAccess: "standard",
    isValid: (value) => typeof value === "string",
    data_type: "string",
  },
  {
    key: "sitemap",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "globalMaintenanceNotificationSettings",
    dashboardAccess: "standard",
    isValid: IsValidJSONString,
    data_type: "object",
  },
  {
    key: "oidcSettings",
    dashboardAccess: "allPermissions",
    isValid: IsValidJSONString,
    data_type: "object",
  },
];
