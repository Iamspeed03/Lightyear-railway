import type { Metadata } from "next";
import Link from "next/link";
import { Hero, Section, CtaBand } from "../_ui";

export const metadata: Metadata = { title: "Security — Lightyear", description: "Lightyear is non-custodial. Your keys stay with you." };

export default function Security() {
  return (
    <>
      <Hero title="Your keys stay yours." lead="Lightyear is non-custodial. We never hold your funds or your private keys." />
      <Section title="What Lightyear can and can’t do">
        <div className="grid">
          <div className="card"><h3>Can</h3><ul><li>Read public market and on-chain data</li><li>Show you opportunities and liquidity</li><li>Prepare an order for you to review</li></ul></div>
          <div className="card"><h3>Can’t</h3><ul><li>Move your funds without your approval</li><li>See or store your private keys</li><li>Sign anything on your behalf</li></ul></div>
        </div>
      </Section>
      <Section title="How you stay in control">
        <ol className="steps">
          <li><b>Connect your own wallet</b><span>Your wallet remains the only place your keys live.</span></li>
          <li><b>Review before anything is sent</b><span>See the route and expected result first.</span></li>
          <li><b>Approve in your wallet</b><span>Every transaction needs your explicit signature.</span></li>
          <li><b>Disconnect any time</b><span>You can leave whenever you like from your wallet.</span></li>
        </ol>
      </Section>
      <Section title="Know the risks" lead="Non-custodial doesn’t mean risk-free.">
        <div className="card"><ul><li>Smart contracts can have bugs, and transactions can’t be undone.</li><li>Prices can move between a quote and execution.</li><li>Only use official links, and never share your seed phrase.</li></ul></div>
        <p className="note"><Link href="/legal/risk" style={{ color: "var(--ice)" }}>Read the full risk disclosure</Link></p>
      </Section>
      <CtaBand />
    </>
  );
}
