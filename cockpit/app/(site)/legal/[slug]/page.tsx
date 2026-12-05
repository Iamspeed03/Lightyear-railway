import { notFound } from "next/navigation";
import { SITE } from "../../../../site.config";
import { Hero } from "../../_ui";

// DRAFT templates. Have a qualified lawyer review and adapt before launch.
type Block = { h: string; p?: string; ul?: string[] };
const DOCS: Record<string, { title: string; blocks: Block[] }> = {
  terms: { title: "Terms of use", blocks: [
    { h: "Using Lightyear", p: "Lightyear provides market information and tools. You are responsible for your own decisions and for complying with the laws that apply to you." },
    { h: "Non-custodial", p: "Lightyear never holds your funds or keys. You connect your own wallet and approve every transaction yourself." },
    { h: "No advice", p: "Nothing on Lightyear is financial, investment, legal or tax advice." },
    { h: "No guarantees", p: "Data and quotes may be delayed, incomplete or wrong, and the service is provided as is, without warranties." },
    { h: "Changes", p: "We may update these terms and the service. Continued use means you accept the changes." },
  ] },
  privacy: { title: "Privacy policy", blocks: [
    { h: "What we collect", p: "We aim to collect as little as possible. Describe here the data you actually collect, such as basic usage analytics and any information you send us." },
    { h: "Your wallet", p: "Wallet addresses and on-chain activity are public by nature. Lightyear never has access to your private keys." },
    { h: "Contact", p: `Questions about privacy can be sent to ${SITE.email}.` },
  ] },
  risk: { title: "Risk disclosure", blocks: [
    { h: "Trading crypto is risky", p: "Prices can be extremely volatile, and you can lose everything you put in." },
    { h: "Main risks", ul: ["Smart contract bugs or exploits", "Slippage and price impact between quote and execution", "Irreversible transactions", "Phishing and fake websites", "Changing laws and regulation"] },
    { h: "Your responsibility", p: "Only trade what you can afford to lose, do your own research, and keep your wallet secure." },
  ] },
};

export function generateStaticParams() { return Object.keys(DOCS).map((slug) => ({ slug })); }

export default async function Legal({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = DOCS[slug];
  if (!d) notFound();
  return (
    <>
      <Hero title={d.title} lead={`Last updated ${SITE.updated}.`} />
      <div className="wrap prose">
        {d.blocks.map((b) => <section key={b.h}><h2>{b.h}</h2>{b.p && <p>{b.p}</p>}{b.ul && <ul>{b.ul.map((x) => <li key={x}>{x}</li>)}</ul>}</section>)}
      </div>
    </>
  );
}
