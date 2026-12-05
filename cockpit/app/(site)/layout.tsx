import "./site.css";
import { Nav, Footer } from "./_ui";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ly-site">
      <Nav />
      <main>{children}</main>
      <Footer />
    </div>
  );
}
