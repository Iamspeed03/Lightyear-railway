import "./(site)/site.css";
import Link from "next/link";
import { Nav, Footer, Hero } from "./(site)/_ui";

export default function NotFound() {
  return (
    <div className="ly-site">
      <Nav />
      <main>
        <Hero
          title="Page not found."
          lead="That route doesn't exist. Return to the overview or open the live terminal."
        >
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
            <Link className="btn" href="/terminal">
              Start trading
            </Link>
            <Link className="link-inline" href="/" style={{ marginTop: 12 }}>
              ← Back home
            </Link>
          </div>
        </Hero>
      </main>
      <Footer />
    </div>
  );
}
