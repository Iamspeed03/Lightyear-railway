"use client";

import React, { useEffect, useState } from 'react';
import { GlassCard } from './ui/GlassCard';

interface NewsArticle {
    id: string;
    title: string;
    source: string;
    url: string;
    publishedAt: string;
    image: string | null;
}

export function MarketFeed() {
    const [news, setNews] = useState<NewsArticle[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchNews = async () => {
            try {
                const res = await fetch("/api/news");
                const json = await res.json();

                if (Array.isArray(json.data)) {
                    setNews(json.data);
                } else {
                    console.error("Invalid news response", json);
                }
            } catch (error) {
                console.error("Failed to fetch news:", error);
            } finally {
                setLoading(false);
            }
        };

        fetchNews();
        const interval = setInterval(fetchNews, 30000); // refresh every 10s
        return () => clearInterval(interval);
    }, []);

    return (
        <GlassCard className="w-full flex gap-4 animate-in slide-in-from-left-4 duration-500 fill-mode-both flex-col h-[500px] overflow-y-auto custom-scrollbar p-0">
            <div className="sticky top-0 bg-surface/80 backdrop-blur-md p-4 border-b border-border-glass z-10 flex items-center justify-between">
                <h2 className="text-lg font-display font-medium text-text-main flex items-center gap-2">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-secondary"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"></path><path d="M18 14h-8"></path><path d="M15 18h-5"></path><path d="M10 6h8v4h-8V6Z"></path></svg>
                    Finance News
                </h2>
                <div className="flex items-center gap-2">
                    <span className="flex h-2 w-2 relative">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-secondary opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-secondary"></span>
                    </span>
                    <span className="text-xs text-secondary font-mono">Live</span>
                </div>
            </div>

            <div className="p-4 space-y-4">
                {loading ? (
                    <div className="flex justify-center items-center h-40">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-secondary"></div>
                    </div>
                ) : news.length === 0 ? (
                    <div className="text-center text-text-muted text-sm py-10">
                        No news available right now.<br />Please try again later.
                    </div>
                ) : news.map((article, i) => (
                    <div key={article.id || i} className="flex flex-col gap-2 p-3 rounded-lg border border-border-glass bg-base/30 hover:bg-base/50 transition-colors">
                        <a href={article.url} target="_blank" rel="noopener noreferrer" className="flex flex-col gap-2">
                            <div className="flex items-center gap-3">
                                {article.image ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={article.image} alt={article.source} className="w-8 h-8 rounded-md border border-border-highlight object-cover" />
                                ) : (
                                    <div className="w-8 h-8 rounded-md bg-surface border border-border-highlight flex flex-col items-center justify-center text-secondary">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"></path><path d="M18 14h-8"></path><path d="M15 18h-5"></path><path d="M10 6h8v4h-8V6Z"></path></svg>
                                    </div>
                                )}
                                <div className="flex flex-col">
                                    <span className="text-xs font-medium text-text-muted uppercase tracking-wider">{article.source}</span>
                                    <span className="text-xs text-text-muted opacity-70">{new Date(article.publishedAt).toLocaleDateString()}</span>
                                </div>
                            </div>
                            <h3 className="text-sm font-medium text-text-main leading-snug hover:text-secondary transition-colors">
                                {article.title}
                            </h3>
                        </a>
                    </div>
                ))}
            </div>
        </GlassCard>
    );
}
