"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ProTokenTerminal } from "../../components/ProTokenTerminal";
import { SOL_MINT, TOKENS } from "../../lib/tokens";

function DefaultTerminalInner() {
  const searchParams = useSearchParams();
  const rawToken = searchParams.get("token")?.trim();
  const rawPair = searchParams.get("pair")?.trim();

  let targetMint = SOL_MINT;
  if (rawToken) {
    const upper = rawToken.toUpperCase();
    const matched = TOKENS.find((t) => t.symbol === upper || t.mint === rawToken);
    targetMint = matched ? matched.mint : rawToken;
  } else if (rawPair) {
    const sym = rawPair.toUpperCase().split(/[/\-_]/)[0]?.trim();
    const matched = TOKENS.find((t) => t.symbol === sym);
    if (matched) targetMint = matched.mint;
  }

  return <ProTokenTerminal targetMint={targetMint} />;
}

export default function TerminalPage() {
  return (
    <Suspense fallback={null}>
      <DefaultTerminalInner />
    </Suspense>
  );
}
