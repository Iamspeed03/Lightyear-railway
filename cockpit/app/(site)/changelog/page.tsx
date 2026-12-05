import type { Metadata } from "next";
import { Hero, Section } from "../_ui";

export const metadata: Metadata = { title: "Changelog — Lightyear", description: "What’s new in Lightyear." };

const LOG = [{ date: "December 5, 2026", title: "New site", items: ["Redesigned landing page", "About, How it works, Security and Docs pages", "Terms, Privacy and Risk disclosure"] }];

export default function Changelog() {
  return (
    <>
      <Hero title="Changelog." lead="What’s new in Lightyear." />
      <Section title="Recent">
        {LOG.map((e) => <div className="card" key={e.date}><h3>{e.title}</h3><p>{e.date}</p><ul style={{ marginTop: 10 }}>{e.items.map((i) => <li key={i}>{i}</li>)}</ul></div>)}
      </Section>
    </>
  );
}
