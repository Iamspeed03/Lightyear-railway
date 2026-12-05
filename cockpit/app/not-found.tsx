import "./(site)/site.css";
import Link from "next/link";
import { Nav, Footer, Hero } from "./(site)/_ui";

export default function NotFound() {
  return (
    <div className="ly-site">
      <Nav />
      <main><Hero title="Lost in space." lead="That page doesn’t exist. Let’s get you back on course."><Link className="btn" href="/">Back home</Link></Hero></main>
      <Footer />
    </div>
  );
}
