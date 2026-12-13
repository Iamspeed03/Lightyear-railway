import type { Metadata } from "next";
import { SITE } from "../../../site.config";
import { CtaBand, Hero, Section } from "../_ui";

export const metadata: Metadata = {
  title: "Contact — Lightyear",
  description: "Get in touch with the Lightyear team.",
};

export default function Contact() {
  const L = SITE.links;
  return (
    <>
      <Hero
        title="Get in touch."
        lead="Questions, feedback or a problem with a trade. We read everything."
      />
      <Section title="Reach us">
        <dl className="rows">
          <div>
            <dt>Email</dt>
            <dd>
              <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
            </dd>
          </div>
          <div>
            <dt>A problem with a swap</dt>
            <dd>
              Include the transaction link from your order history. We can see it on-chain, but
              never your keys.
            </dd>
          </div>
          {L.github && (
            <div>
              <dt>Report an issue</dt>
              <dd>
                <a href={`${L.github}/issues`} target="_blank" rel="noreferrer">
                  GitHub issues
                </a>
              </dd>
            </div>
          )}
        </dl>
      </Section>
      <CtaBand />
    </>
  );
}
