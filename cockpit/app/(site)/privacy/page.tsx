import type { Metadata } from "next";
import { LEGAL_DOCS, LegalDocument } from "../legal/content";

export const metadata: Metadata = {
  title: "Privacy policy — Lightyear",
  description: LEGAL_DOCS.privacy.description,
};

export default function PrivacyPage() {
  return <LegalDocument slug="privacy" />;
}
