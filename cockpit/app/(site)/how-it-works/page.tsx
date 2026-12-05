import type { Metadata } from "next";
import { Hero, Section, CtaBand } from "../_ui";

export const metadata: Metadata = { title: "How it works — Lightyear", description: "From a map of the market to an order you sign yourself." };

const STEPS: [string, string][] = [
  ["Map the market", "Tokens are placed by liquidity and momentum, so the strongest opportunities cluster together."],
  ["Read the depth", "The liquidity map shows how much can be traded before the price moves, across pools."],
  ["Plan the route", "For larger orders, Lightyear splits the trade across pools to keep price impact low."],
  ["You sign", "Your wallet shows the order. Nothing happens until you approve it."],
];

// Illustrative example for a 2.5M USDC order.
const CMP = [
  { t: "Time to find the best price", a: 180, b: 0.4, fa: "3 min", fb: "0.4 s" },
  { t: "Price impact", a: 1.9, b: 0.04, fa: "1.90%", fb: "0.04%" },
  { t: "What that costs you", a: 47500, b: 1000, fa: "$47,500", fb: "$1,000" },
];

export default function How() {
  return (
    <>
      <Hero title="From a map to an order you sign." lead="Lightyear helps you find what’s worth your attention, then shows exactly how an order would be routed." />
      <Section title="Four steps">
        <ol className="steps">{STEPS.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ol>
      </Section>
      <Section title="The Light-Year Scale" lead="Why routing matters on larger orders. The same trade, by hand and with Lightyear.">
        <div className="cmp">
          {CMP.map((c) => (
            <div key={c.t}>
              <h3>{c.t}</h3>
              <div className="r"><span>By hand</span><div className="t"><i style={{ width: "100%" }} /></div><span className="v">{c.fa}</span></div>
              <div className="r g"><span>Lightyear</span><div className="t g"><i style={{ width: `${Math.max((c.b / c.a) * 100, 1.5)}%` }} /></div><span className="v">{c.fb}</span></div>
            </div>
          ))}
        </div>
        <p className="note">Illustrative figures for a 2.5M USDC order. Real quotes appear in the app and will vary.</p>
      </Section>
      <CtaBand />
    </>
  );
}
