import Providers from "../../components/Providers";
import { TerminalProvider } from "../../components/TerminalContext";
import { TerminalShell } from "../../components/TerminalShell";

export default function TerminalLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <TerminalProvider>
        <TerminalShell>{children}</TerminalShell>
      </TerminalProvider>
    </Providers>
  );
}
