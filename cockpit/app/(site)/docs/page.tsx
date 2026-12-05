import type { Metadata } from "next";
import { SITE } from "../../../site.config";
import { Hero, Section } from "../_ui";

export const metadata: Metadata = { title: "Docs and FAQ — Lightyear", description: "Answers to common questions and how to run Lightyear yourself." };

const FAQ: [string, string][] = [
  ["What is Lightyear?", "A DeFi trading terminal that maps tokens by liquidity and momentum, shows depth across pools, and prepares orders for you to review."],
  ["Does Lightyear hold my funds?", "No. It’s non-custodial. You connect your own wallet and approve every transaction yourself."],
  ["What do liquidity and momentum mean?", "Liquidity is how much can be traded without moving the price much. Momentum is how strongly price and volume have been moving recently."],
  ["What is price impact?", "How much your own order moves the price. Larger orders through a single pool usually have more impact, which is why Lightyear can split them."],
  ["Which network does it use?", `${SITE.chain}.`],
  ["Are there fees?", SITE.fees || "Fee details will be published here before launch."],
  ["Is this financial advice?", "No. Lightyear provides information and tools. Decisions and risks are yours."],
];

export default function Docs() {
  return (
    <>
      <Hero title="Docs and FAQ." lead="Quick answers, and how to run Lightyear yourself." />
      <Section title="Frequently asked">{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</Section>
      <Section title="Run it yourself" lead="You’ll need Docker and an API key such as Helius, set in .env.">
        <pre>{`git clone https://github.com/sidak-sethi/Lightyear.git
cd Lightyear
cp .env.example .env
docker-compose up --build`}</pre>
        <p className="note">The cockpit opens at http://localhost:3000 and the engine API at http://localhost:8080.</p>
      </Section>
    </>
  );
}
