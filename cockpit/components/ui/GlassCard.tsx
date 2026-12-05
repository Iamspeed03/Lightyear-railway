import React from "react";

interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
    children: React.ReactNode;
    interactive?: boolean;
}

export function GlassCard({
    children,
    interactive = false,
    className = "",
    ...props
}: GlassCardProps) {
    const baseClass = interactive ? "glass-panel-interactive" : "glass-panel";
    return (
        <div className={`${baseClass} ${className}`} {...props}>
            {children}
        </div>
    );
}
