import Link from "next/link";
import { SITE } from "../../site.config";

export function Brand() {
  return (
    <Link className="ly-brand" href="/" aria-label="Lightyear home">
      <span className="ly-mark" aria-hidden="true"><i /><i /><i /></span>LIGHTYEAR
    </Link>
  );
}

const NAV: [string, string][] = [["About", "/about"], ["How it works", "/how-it-works"], ["Security", "/security"], ["Docs", "/docs"]];

export function Nav() {
  return (
    <header className="ly-nav">
      <Brand />
      <nav className="links" aria-label="Main">
        {NAV.map(([l, h]) => <Link key={h} href={h} className="hide-m">{l}</Link>)}
        <Link href="/terminal" className="pill">Launch app</Link>
      </nav>
    </header>
  );
}

export function Footer() {
  const L = SITE.links;
  return (
    <footer className="ly-foot">
      <div className="wrap fgrid">
        <div><Brand /><p className="muted">See the market clearly.</p></div>
        <div><h4>Product</h4><Link href="/terminal">Launch app</Link><Link href="/how-it-works">How it works</Link><Link href="/changelog">Changelog</Link></div>
        <div><h4>Company</h4><Link href="/about">About</Link><Link href="/contact">Contact</Link>
          {L.github && <a href={L.github}>GitHub</a>}{L.x && <a href={L.x}>X</a>}{L.discord && <a href={L.discord}>Discord</a>}</div>
        <div><h4>Legal</h4><Link href="/legal/terms">Terms</Link><Link href="/legal/privacy">Privacy</Link><Link href="/legal/risk">Risk disclosure</Link></div>
      </div>
      <p className="wrap fine">Crypto trading carries risk, including the loss of everything you put in. Lightyear provides information and tools, not financial advice.</p>
    </footer>
  );
}

export function Hero({ title, lead, children }: { title: string; lead: string; children?: React.ReactNode }) {
  return <section className="wrap hero"><h1>{title}</h1><p className="lead">{lead}</p>{children}</section>;
}

export function Section({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  return <section className="sec"><div className="wrap"><h2>{title}</h2>{lead && <p className="lead">{lead}</p>}{children}</div></section>;
}

export function Cards({ items }: { items: [string, string][] }) {
  return <div className="grid">{items.map(([t, d]) => <div className="card" key={t}><h3>{t}</h3><p>{d}</p></div>)}</div>;
}

export function CtaBand() {
  return <Section title="See it for yourself."><Link className="btn" href="/terminal">Launch app</Link></Section>;
}
