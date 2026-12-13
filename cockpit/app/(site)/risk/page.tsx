import type { Metadata } from "next";
import { LEGAL_DOCS, LegalDocument } from "../legal/content";

export const metadata: Metadata = {
  title: "Risk disclosure — Lightyear",
  description: LEGAL_DOCS.risk.description,
};

export default function RiskPage() {
  return <LegalDocument slug="risk" />;
}
