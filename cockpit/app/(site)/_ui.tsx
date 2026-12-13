import Link from "next/link";
import { SITE } from "../../site.config";

export function Nav() {
  return (
    <header className="ly-nav">
      <Link className="ly-brand" href="/" aria-label="Lightyear home">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo-ink.svg" alt="" width={30} height={30} />
        Lightyear
      </Link>
      <nav className="links" aria-label="Main">
        <a href="/#anatomy" className="hide-m">
          How it works
        </a>
        <a href="/#promises" className="hide-m">
          Security
        </a>
        <a href="/#start" className="hide-m">
          Get started
        </a>
        <Link href="/terminal" className="go-solid">
          Start trading
        </Link>
      </nav>
    </header>
  );
}

export function Footer() {
  const L = SITE.links;
  return (
    <footer className="ly-foot">
      <div className="wrap fgrid">
        <div>
          <Link className="ly-brand" href="/" aria-label="Lightyear home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo.svg" alt="" width={30} height={30} />
            Lightyear
          </Link>
          <p className="muted">Trade what you can verify.</p>
        </div>
        <div>
          <h4>Product</h4>
          <Link href="/terminal">Start trading</Link>
          <Link href="/terminal/history">Receipts</Link>
          <a href="/#anatomy">How it works</a>
          <a href="/#promises">Security</a>
        </div>
        <div>
          <h4>Company</h4>
          <Link href="/contact">Contact</Link>
          {L.github && <a href={L.github}>GitHub</a>}
        </div>
        <div>
          <h4>Legal</h4>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/risk">Risk disclosure</Link>
        </div>
      </div>
      <p className="wrap fine">
        Crypto trading carries risk, including the loss of everything you put in. Lightyear provides
        tools and information, not financial advice. A 1% TDS estimate is shown for your records;
        Lightyear does not deduct it.
      </p>
    </footer>
  );
}

export function Hero({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="wrap hero">
      <h1>{title}</h1>
      <p className="lead">{lead}</p>
      {children}
    </section>
  );
}

export function Section({
  title,
  lead,
  children,
}: {
  title: string;
  lead?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="sec">
      <div className="wrap">
        <h2>{title}</h2>
        {lead && <p className="lead">{lead}</p>}
        {children}
      </div>
    </section>
  );
}

export function Cards({ items }: { items: [string, string][] }) {
  return (
    <div className="grid">
      {items.map(([t, d]) => (
        <div className="card" key={t}>
          <h3>{t}</h3>
          <p>{d}</p>
        </div>
      ))}
    </div>
  );
}

export function CtaBand() {
  return (
    <Section title="See it for yourself.">
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
        <Link className="btn" href="/terminal">
          Start trading
        </Link>
        <Link className="link-inline" href="/" style={{ marginTop: 12 }}>
          ← Back to overview
        </Link>
      </div>
    </Section>
  );
}
