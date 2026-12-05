import type { Metadata } from "next";
import { SITE } from "../../../site.config";
import { Hero, Section } from "../_ui";

export const metadata: Metadata = { title: "Contact — Lightyear", description: "Get in touch with the Lightyear team." };

export default function Contact() {
  const L = SITE.links;
  return (
    <>
      <Hero title="Get in touch." lead="Questions, feedback or ideas. We read everything." />
      <Section title="Reach us">
        <div className="grid">
          <div className="card"><h3>Email</h3><p><a href={`mailto:${SITE.email}`} style={{ color: "var(--ice)" }}>{SITE.email}</a></p></div>
          {L.github && <div className="card"><h3>Report an issue</h3><p><a href={`${L.github}/issues`} style={{ color: "var(--ice)" }}>GitHub issues</a></p></div>}
          {L.discord && <div className="card"><h3>Community</h3><p><a href={L.discord} style={{ color: "var(--ice)" }}>Discord</a></p></div>}
          {L.x && <div className="card"><h3>Updates</h3><p><a href={L.x} style={{ color: "var(--ice)" }}>X</a></p></div>}
        </div>
      </Section>
    </>
  );
}
