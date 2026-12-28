import Link from "next/link";
import { Container, Closing, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { CopySections, CopyFaq, type CopySection } from "./CopySections";
import { BillingToggle } from "./BillingToggle";
import { PriceView } from "./PriceView";
import type { NativeRouteProps } from "./registry";

/**
 * Pricing: the conventional page — cards side by side, a billing toggle whose
 * both sets stay in the HTML, one comparison table, then the FAQ. The entry
 * offer (Pro's first month at $5) leads; higher tiers compare beside it.
 */

const CHECKOUT = (plan: string, offer?: string) =>
  offer
    ? `/api/pay/checkout?plan=${plan}&offer=${offer}`
    : `/api/pay/checkout?plan=${plan}`;

type PlanCard = {
  id: string;
  name: string;
  price: string;
  strike?: string;
  priceNote?: string;
  billNote?: string;
  offer?: string;
  recommended?: boolean;
  body: string;
  features?: string;
};

const FREE_CARD: PlanCard = {
  id: "free",
  name: "Free",
  price: "$0",
  priceNote: "no account needed",
  body: "Process one vocal file up to 3 minutes with all three presets, editable doubling settings, mono compatibility preview and stereo WAV export. No account required for the core tool.",
};

const MONTHLY_CARDS: PlanCard[] = [
  {
    id: "pro",
    name: "Pro",
    price: "$5 first month",
    strike: "$12/mo",
    priceNote: "then $12/mo",
    billNote: "New customers only",
    offer: "pro-first-month",
    body: "For solo singers and home recording projects.",
    features:
      "15-minute max file · 5 files per batch · 500 files/month · 20 saved presets. After the $5 first month the plan renews at $12/month — cancel anytime before renewal. Checkout requires signing in, then continues straight to Stripe checkout.",
  },
  {
    id: "studio",
    name: "Studio",
    price: "$24/mo",
    body: "For producers handling many takes, long sessions or frequent recording batches.",
    features: "60-minute max file · 25 files per batch · 3000 files/month · 200 saved presets.",
  },
];

const YEARLY_CARDS: PlanCard[] = [
  {
    id: "pro-annual",
    name: "Pro yearly",
    price: "$10/mo",
    priceNote: "billed $120 yearly",
    billNote: "Save 17% vs the monthly price",
    recommended: true,
    body: "Recommended for steady monthly use.",
    features: "15-minute max file · 5 files per batch · 500 files/month · 20 saved presets. Renews at $120/year — cancel anytime before renewal.",
  },
  {
    id: "studio-annual",
    name: "Studio yearly",
    price: "$20/mo",
    priceNote: "billed $240 yearly",
    billNote: "Save 17% vs the monthly price",
    body: "Yearly Studio billing for regular studio workloads.",
    features: "60-minute max file · 25 files per batch · 3000 files/month · 200 saved presets.",
  },
];

function Card({ card, cta }: { card: PlanCard; cta: string }) {
  const paid = card.id !== "free";
  return (
    <article className={"ss-plan" + (card.recommended ? " ss-plan--reco" : "")}>
      {card.recommended ? <p className="ss-plan__reco-note">Recommended</p> : null}
      <h3 className="ss-plan__name">{card.name}</h3>
      <p className="ss-plan__price">
        <span className="ss-plan__amount">{card.price}</span>
        {card.strike ? <s className="ss-plan__strike">{card.strike}</s> : null}
      </p>
      {card.priceNote ? <p className="ss-plan__note">{card.priceNote}</p> : null}
      {card.billNote ? <p className="ss-plan__note ss-plan__note--badge">{card.billNote}</p> : null}
      <p className="ss-plan__body">{inline(card.body)}</p>
      {card.features ? <p className="ss-plan-features">{card.features}</p> : null}
      {paid ? (
        <a
          className="ss-btn ss-btn-accent ss-btn--full"
          href={CHECKOUT(card.id, card.offer)}
          data-shipsite-checkout
          data-product={card.id}
          data-shipsite-cta
          data-shipsite-moment="page"
          data-shipsite-offer={card.offer}
          data-offer={card.offer}
          rel="nofollow"
        >
          {cta}
        </a>
      ) : (
        <Link className="ss-btn ss-btn--full" href="/#tool">
          Start free
        </Link>
      )}
    </article>
  );
}

export function PricingPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language || "en");
  const sections: CopySection[] = content.sections.filter(
    (section: CopySection) => section.id !== "plans",
  );
  const plansSection = content.sections.find(
    (section: CopySection) => section.id === "plans",
  );
  return (
    <>
      <SiteHeader config={siteConfig} currentPath="/pricing/" />
      <main id="main">
        <Container className="ss-doc">
          <h1>{content.h1}</h1>
          <p className="ss-lead">{inline(content.heroText)}</p>
        </Container>
        <Container className="ss-copy">
          <section className="ss-section" id="plans">
            <h2 className="ss-section__title">{plansSection?.title ?? "Plans"}</h2>
            <div className="ss-body"><div className="ss-flow">{plansSection?.body}</div></div>
            <PriceView where="pricing" />
            <div className="ss-body" id="verify">
              <h3>Check it yourself before you pay</h3>
              <p>
                The paid outcome is the free tool's own result, on longer audio. Open{" "}
                <a href="/#tool">the free doubler</a>, press <strong>Try a sample</strong>, and
                listen to the before/after: the same widening you get on a paid plan, on a file you
                can verify in one play. Nothing about the processing changes when you pay — only how
                much audio one run may carry:
              </p>
              <div className="ss-scroll">
                <table>
                  <thead>
                    <tr><th>Plan</th><th>One file, per run</th><th>Files per batch</th><th>Runs / month</th></tr>
                  </thead>
                  <tbody>
                    <tr><td>Free</td><td>up to 3:00</td><td>1</td><td>30</td></tr>
                    <tr><td>Pro</td><td>up to 15:00</td><td>5</td><td>500</td></tr>
                    <tr><td>Studio</td><td>up to 60:00</td><td>25</td><td>3000</td></tr>
                  </tbody>
                </table>
              </div>
              <p>
                These are the limits the tool itself enforces — a longer file is declined before
                processing, on every tier, including paid ones.
              </p>
            </div>
            <BillingToggle
              monthlyLabel="Monthly billing"
              yearlyLabel="Yearly billing"
              saveNote="save 17% vs the monthly price"
              monthly={
                <div className="ss-plan-row ss-plan-row--monthly">
                  <Card card={FREE_CARD} cta="Start free" />
                  {MONTHLY_CARDS.map((card) => (
                    <Card key={card.id} card={card} cta={`Choose ${card.name} monthly`} />
                  ))}
                </div>
              }
              yearly={
                <div className="ss-plan-row ss-plan-row--yearly">
                  <Card card={FREE_CARD} cta="Start free" />
                  {YEARLY_CARDS.map((card) => (
                    <Card key={card.id} card={card} cta={`Choose ${card.name}`} />
                  ))}
                </div>
              }
            >
            </BillingToggle>
            <p className="ss-plan-fine">Already subscribed? <a href="/api/pay/portal" data-shipsite-billing-portal="true">Manage or cancel your subscription</a></p>
            <p className="ss-plan-fine">Prices are shown in US dollars.</p>
            <p className="ss-plan-fine">
              Cancelling and refunds: see{" "}
              <a href="/pricing/#faq">Can I cancel a subscription without calling support?</a>{" "}
              and{" "}
              <a href="/pricing/#faq">Are payments refundable after a renewal or monthly charge?</a>{" "}
              — both answered in the FAQ below.
            </p>
          </section>
          <CopySections sections={sections} />
          <CopyFaq faq={content.faq} />
          <Closing
            id="widen-again"
            title={t.closingTitle}
            line={t.closingLine}
            action={
              <Link className="ss-btn ss-btn-accent" href="/#tool">
                {t.start}
              </Link>
            }
          />
        </Container>
      </main>
      <SiteFooter current="/pricing/" />
    </>
  );
}

export default PricingPage;
