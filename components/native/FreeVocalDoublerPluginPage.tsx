import Link from "next/link";
import { HeroTool, Container, Closing } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { CopySections } from "./CopySections";
import DoublerControls from "./DoublerControls";
import type { NativeRouteProps } from "./registry";

/**
 * Landing page for visitors searching for a free vocal doubler plugin: the
 * browser tool first (the real doubler engine, nothing uploaded), the honest
 * plugin-vs-browser answer below it, then the approved copy in its order.
 */
export function FreeVocalDoublerPluginPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language || "en");
  const sections = content.sections ?? [];
  const handOver = sections.filter((section) => section.id === "hand-over");
  const before = sections.filter((section) => section.id !== "hand-over");
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/free-vocal-doubler-plugin/" />
      <main id="main">
        <HeroTool id="tool" title={content.h1} intro={content.heroText}>
          <DoublerControls t={t} id="tool" />
        </HeroTool>
        <Container className="ss-copy">
          <CopySections sections={before} />
          <CopySections sections={handOver} />
          <Closing
            id="double-again"
            title="Hand your own take to the browser doubler"
            line="Open the free browser doubler, drop in one vocal take and export the stereo double — no plugin, no account, no upload."
            action={
              <Link className="ss-btn ss-btn-accent" href="/#tool">
                Open the vocal doubler
              </Link>
            }
          />
        </Container>
      </main>
      <SiteFooter current="/free-vocal-doubler-plugin/" />
    </>
  );
}

export default FreeVocalDoublerPluginPage;
