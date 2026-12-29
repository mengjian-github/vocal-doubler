"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { SiteEvents } from "@/components/SiteEvents";
import { AccountArea } from "@/components/AccountArea";
import { Brand, Header, Footer, type HeaderGroup } from "@/components/Layout";
import { siteConfig, type SiteConfig } from "@/lib/site-config";

type CurrentPath = { "/": string; "/contact/": string; "/privacy/": string; "/terms/": string; "/pricing/": string; "/cookies/": string; "/refund/": string; "/double-tracking-vocals/": string };

/** The path this page is rendered at, as the site lists it. */
export function currentPathOf(pathname: string): string {
  const clean = pathname.replace(/\/+$/, "") || "/";
  return (clean === "/" ? "/" : `${clean}/`) as keyof CurrentPath;
}

const brandText = siteConfig.brandName.toLowerCase();

function isCurrent(href: string, current: string): boolean {
  return href === current;
}

/**
 * The site header: one desktop row (brand, four links, one Guides menu, the account and the
 * entry-plan action at the right end) and a phone drawer for everything else. The chrome
 * contract lives here: config.nav with aria-current, config.brandLogo, config.footerGroups,
 * named links and buttons.
 */
export function SiteHeader({ config = siteConfig, currentPath }: { config: SiteConfig; currentPath?: string }) {
  const pathname = usePathname() ?? "/";
  const current = currentPath ?? currentPathOf(pathname);
  const links = config.nav.map((item) => (
    <Link key={item.href} href={item.href} aria-current={isCurrent(item.href, current) ? "page" : undefined}>
      {item.label}
    </Link>
  ));
  // The rest of the site's pages sit in one menu beside the row's four links.
  const menu = [
    ...((config.footerGroups ?? siteConfig.footerGroups) ?? []).flatMap((group) => group.links.filter((link) => !(config.nav ?? siteConfig.nav).some((item) => item.href === link.href))),
  ].map((link) => (
    <Link key={link.href} href={link.href} aria-current={isCurrent(link.href, current) ? "page" : undefined}>
      {link.label}
    </Link>
  ));
  const group: HeaderGroup = {
    label: "More pages",
    links: (
      <>
        <details className="ss-menu" data-shipsite-menu="header">
          <summary className="ss-menu-summary">More</summary>
          <div className="ss-menu-panel">{menu}</div>
        </details>
      </>
    ),
  };
  const actions = (
    <>
      <AccountArea />
      <Link className="ss-btn ss-btn-accent ss-btn-sm" href="/pricing/">
        Start free
      </Link>
    </>
  );
  return (
    <>
      <a className="ss-skip" href="#main">
        Skip to main content
      </a>
      <div className="ss-container ss-masthead">
      <Header
        brand={<Brand name={config.brandName} logo={config.brandLogo} />}
        links={links}
        group={group}
        actions={actions}
        menuLabel="Menu"
      />
      <SiteEvents />
      </div>
    </>
  );
}

/** The site footer: every published page in its groups, the note, the small print and the mark. */
export function SiteFooter({ current }: { current: string }) {
  const groups = (siteConfig.footerGroups ?? []).map((group) => ({
    title: group.title,
    links: group.links.map((link) => ({
      href: link.href,
      label: link.label,
      current: isCurrent(link.href, current),
    })),
  }));
  return (
    <footer className="ss-footer">
      <div className="ss-container">
        <Footer smallprint={siteConfig.footerNote}>
          <div className="ss-footer-top">
            <div className="ss-footer-brand">
              <Brand name={siteConfig.brandName} logo={siteConfig.brandLogo} />
            </div>
            <nav className="ss-footer-links" aria-label="Footer">
              {groups.map((group) => (
                <div key={group.title} className="ss-footer-group">
                  <h3>{group.title}</h3>
                  {group.links.map((link) => (
                    <Link key={link.href} href={link.href} aria-current={link.current ? "page" : undefined}>
                      {link.label}
                    </Link>
                  ))}
                </div>
              ))}
            </nav>
          </div>
        </Footer>
        <p className="ss-footer-fine">
          © {new Date().getFullYear()} {siteConfig.brandName} · Audio you drop is decoded on this device and never
          leaves it. <Link href="/privacy/">Privacy</Link>
        </p>
      </div>
    </footer>
  );
}
