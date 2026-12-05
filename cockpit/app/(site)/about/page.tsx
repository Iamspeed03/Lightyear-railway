import type { Metadata } from "next";
import Link from "next/link";
import { SITE } from "../../../site.config";
import { Hero, Section, Cards, CtaBand } from "../_ui";

export const metadata: Metadata = { title: "About — Lightyear", description: "Why Lightyear exists and what we believe." };

export default function About() {
  return (
    <>
      <Hero title="We built the view we wanted." lead="Markets are loud. Lightyear turns the noise into a clear map of what’s liquid, what’s moving, and what’s worth a closer look." />
      <Section title="What we believe">
        <Cards items={[
          ["Clarity over noise", "A good screen shows fewer things, arranged so the important ones are obvious. We design for the moment you need to decide."],
          ["You stay in control", "Lightyear is non-custodial. You connect your own wallet and approve everything yourself."],
          ["Show the work", "We explain where numbers come from, how orders are routed, and what the risks are."],
        ]} />
      </Section>
      <Section title="What Lightyear is" lead="Two parts that work together: an engine that reads the market, and a cockpit that shows you what it sees. Opportunities, liquidity and execution sit side by side on one screen.">
        <Link className="btn" href="/how-it-works">See how it works</Link>
      </Section>
      {SITE.team.length > 0 && (
        <Section title="The team">
          <div className="grid">{SITE.team.map((m) => <div className="card" key={m.name}><h3>{m.name}</h3><p>{m.role}</p></div>)}</div>
        </Section>
      )}
      {SITE.links.github && (
        <Section title="Built in the open"><p className="lead">The code lives on <a href={SITE.links.github} style={{ color: "var(--ice)" }}>GitHub</a>.</p></Section>
      )}
      <CtaBand />
    </>
  );
}
