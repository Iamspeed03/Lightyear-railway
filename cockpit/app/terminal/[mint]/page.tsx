"use client";

import { use } from "react";
import { ProTokenTerminal } from "../../../components/ProTokenTerminal";

export default function MintTerminalPage({
  params,
}: {
  params: Promise<{ mint: string }>;
}) {
  const { mint } = use(params);
  const decodedMint = decodeURIComponent(mint).trim();

  return <ProTokenTerminal targetMint={decodedMint} />;
}
