import { SITE } from "../../../site.config";
import { Hero } from "../_ui";

export type LegalBlock = { h: string; p?: string; ul?: string[] };
export type LegalDoc = { title: string; description: string; blocks: LegalBlock[] };

export const LEGAL_DOCS: Record<"terms" | "privacy" | "risk", LegalDoc> = {
  terms: {
    title: "Terms of use",
    description: "Non-custodial terms of use for the Lightyear Solana terminal.",
    blocks: [
      {
        h: "Using Lightyear",
        p: "Lightyear provides market information, split-route aggregation, and Solana transaction preparation tools. You are responsible for your own trading decisions and for complying with laws applicable to your jurisdiction.",
      },
      {
        h: "Non-custodial execution",
        p: "Lightyear never holds your funds or private keys. You connect your own wallet and explicitly approve every transaction before it is broadcast.",
      },
      {
        h: "No financial or tax advice",
        p: "Nothing on Lightyear is financial, investment, legal, or tax advice. 1% TDS calculations are provided as an informational compliance record.",
      },
      {
        h: "No warranties",
        p: "Quotes, historical charts, and routing estimates rely on third-party market feeds and on-chain state and are provided as-is without warranties.",
      },
      {
        h: "Changes",
        p: "We may update these terms as the software evolves. Continued use of the terminal constitutes acceptance of updated terms.",
      },
    ],
  },
  privacy: {
    title: "Privacy policy",
    description: "Minimal data collection practices on Lightyear.",
    blocks: [
      {
        h: "Minimal collection",
        p: "Lightyear avoids unnecessary personal tracking. We store only wallet addresses, transaction signatures, and compliance fields needed to display receipts and generate 1% TDS summaries.",
      },
      {
        h: "Your wallet & keys",
        p: "Public Solana wallet addresses and confirmed transactions are public on-chain by nature. Lightyear never sees or stores your seed phrase or private keys.",
      },
      {
        h: "Contact",
        p: `Privacy questions can be sent to ${SITE.email}.`,
      },
    ],
  },
  risk: {
    title: "Risk disclosure",
    description: "Risks of non-custodial DeFi trading on Solana.",
    blocks: [
      {
        h: "Trading digital assets carries risk",
        p: "On-chain markets are volatile and you can lose all capital you commit to a trade.",
      },
      {
        h: "Key operational risks",
        ul: [
          "Smart contract vulnerabilities in third-party DEX pools or routers",
          "Slippage and price movement between quote retrieval and block inclusion",
          "Irreversible on-chain settlement once signed and confirmed",
          "RPC congestion or priority fee competition during high volatility",
          "Evolving digital asset and tax regulations",
        ],
      },
      {
        h: "Your responsibility",
        p: "Verify token mint addresses, inspect quoted minimum-received bounds before signing, and keep your wallet keys secure.",
      },
    ],
  },
};

export function LegalDocument({ slug }: { slug: "terms" | "privacy" | "risk" }) {
  const doc = LEGAL_DOCS[slug];
  return (
    <>
      <Hero title={doc.title} lead={`Last updated ${SITE.updated}.`} />
      <div className="wrap prose">
        {doc.blocks.map((b) => (
          <section key={b.h}>
            <h2>{b.h}</h2>
            {b.p && <p>{b.p}</p>}
            {b.ul && (
              <ul>
                {b.ul.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
