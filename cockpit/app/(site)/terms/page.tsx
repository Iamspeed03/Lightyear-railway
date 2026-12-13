import type { Metadata } from "next";
import { LEGAL_DOCS, LegalDocument } from "../legal/content";

export const metadata: Metadata = {
  title: "Terms of use — Lightyear",
  description: LEGAL_DOCS.terms.description,
};

export default function TermsPage() {
  return <LegalDocument slug="terms" />;
}
