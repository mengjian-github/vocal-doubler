"use client";

// The site's analytics loader. Renders nothing; on a production build only it
// appends every tag the owner configured in lib/site-config.json
// "analyticsTags" to <head>, once per tag. The ids here are the owner's public
// analytics identifiers, carried in the site config. The vendor bootstraps
// are written as ordinary code, never as script text, so the CSP manifest's
// inline hashes never change.
import { useEffect } from "react";
import siteConfigJson from "../lib/site-config.json";

type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

const tags = (siteConfigJson as { analyticsTags?: AnalyticsTags }).analyticsTags;

function alreadyLoaded(src: string): boolean {
  return Array.from(document.head.querySelectorAll("script[src]")).some(
    (node) => (node as HTMLScriptElement).src === src,
  );
}

function appendScript(src: string, attributes: Record<string, string> = {}) {
  if (alreadyLoaded(src)) return;
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attributes)) {
    script.setAttribute(name, value);
  }
  document.head.appendChild(script);
}

export default function AnalyticsLoader() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production" || !tags) return;

    // Google Analytics 4 (gtag.js).
    if (tags.ga4 && !alreadyLoaded(`https://www.googletagmanager.com/gtag/js?id=${tags.ga4}`)) {
      const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
      w.dataLayer = w.dataLayer || [];
      w.gtag = function gtag(...args: unknown[]) {
        (w.dataLayer as unknown[]).push(args);
      };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      appendScript(`https://www.googletagmanager.com/gtag/js?id=${tags.ga4}`);
    }

    // Microsoft Clarity.
    if (tags.clarity && !alreadyLoaded(`https://www.clarity.ms/tag/${tags.clarity}`)) {
      const w = window as unknown as { clarity?: ((...args: unknown[]) => void) & { q?: unknown[] } };
      w.clarity =
        w.clarity ||
        function clarity(...args: unknown[]) {
          const c = w.clarity as { q?: unknown[] };
          c.q = c.q || [];
          c.q.push(args);
        };
      appendScript(`https://www.clarity.ms/tag/${tags.clarity}`);
    }

    // Google Tag Manager.
    if (tags.gtm && !alreadyLoaded(`https://www.googletagmanager.com/gtm.js?id=${tags.gtm}`)) {
      const w = window as unknown as { dataLayer?: unknown[] };
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendScript(`https://www.googletagmanager.com/gtm.js?id=${tags.gtm}`);
    }

    // Cloudflare Web Analytics beacon.
    if (tags.cloudflare) {
      appendScript("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }

    // Plausible (self-hosted src read from the config, never a written address).
    if (tags.plausible?.src) {
      try {
        if (new URL(tags.plausible.src).protocol === "https:") {
          appendScript(tags.plausible.src, {
            "data-domain": tags.plausible.domain ?? "",
          });
        }
      } catch {
        // An invalid address simply loads nothing.
      }
    }
  }, []);

  return null;
}
