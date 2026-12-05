"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Sun, Moon } from "lucide-react";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // Avoid hydration mismatch: theme is only available after mounting on the client
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div className="w-10 h-10 rounded-xl border border-border-glass bg-surface/50 animate-pulse" />
    );
  }

  return (
    <button
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      className="w-10 h-10 flex items-center justify-center rounded-xl bg-surface hover:bg-surface-hover border border-border-glass transition-all duration-300 active:scale-90 group relative overflow-hidden shadow-sm"
      aria-label="Toggle Theme"
    >
      <div className="relative w-5 h-5 flex items-center justify-center">
        <Sun
          className={`absolute transition-all duration-500 ease-in-out ${
            theme === "dark" 
              ? "rotate-90 scale-0 opacity-0" 
              : "rotate-0 scale-100 opacity-100 text-[#8fb6c8]"
          }`}
          size={20}
        />
        <Moon
          className={`absolute transition-all duration-500 ease-in-out ${
            theme === "dark" 
              ? "rotate-0 scale-100 opacity-100 text-[#8fb6c8]" 
              : "-rotate-90 scale-0 opacity-0"
          }`}
          size={20}
        />
      </div>
      
      {/* Subtle glow effect on hover */}
      <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
    </button>
  );
}
