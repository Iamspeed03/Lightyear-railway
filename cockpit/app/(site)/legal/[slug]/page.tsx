import { notFound } from "next/navigation";
import { LEGAL_DOCS, LegalDocument } from "../content";

export function generateStaticParams() {
  return Object.keys(LEGAL_DOCS).map((slug) => ({ slug }));
}

export default async function Legal({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (slug !== "terms" && slug !== "privacy" && slug !== "risk") {
    notFound();
  }
  return <LegalDocument slug={slug} />;
}
