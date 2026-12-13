import Link from "next/link";

export function BrandMark({
  variant = "void",
  size = 28,
}: {
  variant?: "void" | "paper";
  size?: number;
}) {
  const src = variant === "paper" ? "/brand/logo-ink.svg" : "/brand/logo.svg";
  return (
    <span className="ly-brand-lockup">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={size} height={size} className="ly-brand-svg" />
      <span className="ly-brand-word">Lightyear</span>
    </span>
  );
}

export function StarSvg({ size = 20, className = "" }: { size?: number | string; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden="true"
      className={className}
    >
      <path
        fill="#ffca1c"
        d="M10 0C11 6.5 13.5 9 20 10C13.5 11 11 13.5 10 20C9 13.5 6.5 11 0 10C6.5 9 9 6.5 10 0Z"
      />
    </svg>
  );
}

export function SiteNav({ variant = "void" }: { variant?: "void" | "paper" }) {
  const isPaper = variant === "paper";
  return (
    <header className={`ly-topbar ${isPaper ? "ly-topbar--paper" : "ly-topbar--void"}`}>
      <div className="ly-wrap ly-topbar-row">
        <div className="ly-topbar-left">
          <Link href="/" className="ly-brand-link" aria-label="Lightyear home">
            <BrandMark variant={variant} size={28} />
          </Link>

          <nav className="ly-topbar-nav" aria-label="Primary">
            <Link href="/#features" className="ly-nav-link">
              Features
            </Link>
            <Link href="/#execution" className="ly-nav-link">
              Execution
            </Link>
            <Link href="/#markets" className="ly-nav-link">
              Markets
            </Link>
            <Link href="/#faq" className="ly-nav-link">
              FAQ
            </Link>
          </nav>
        </div>

        <div className="ly-topbar-actions">
          <Link
            href="/terminal"
            className={isPaper ? "ly-btn-cta-paper" : "ly-btn-cta"}
          >
            Start trading
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({ showClosingBand = true }: { showClosingBand?: boolean }) {
  return (
    <footer id="footer" className="ly-footer">
      <div className="ly-wrap">
        {showClosingBand && (
          <div className="ly-footer-closing">
            <h2 className="ly-footer-headline">Trade what you can verify.</h2>
            <Link href="/terminal" className="ly-btn-cta ly-btn-cta--hero">
              Start trading
            </Link>
          </div>
        )}

        <div className="ly-footer-bar">
          <Link href="/" className="ly-brand-link" aria-label="Lightyear home">
            <BrandMark variant="void" size={26} />
          </Link>

          <nav className="ly-footer-links" aria-label="Footer">
            <Link href="/contact">Contact</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/risk">Risk</Link>
          </nav>

          <p className="ly-footer-disclosure">
            Non-custodial Solana trading terminal · Zero key custody · Automated 1% TDS receipt
            estimates for your records.
          </p>
        </div>
      </div>
    </footer>
  );
}
