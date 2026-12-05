import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// In-memory cache to prevent burning through API rate limits
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let newsCache: { data: any; timestamp: number } | null = null;
const CACHE_DURATION_MS = 30 * 1000; // 30 second cache (protects rate limits while supporting 10s client polling)

export async function GET() {
    // Check cache
    if (newsCache && Date.now() - newsCache.timestamp < CACHE_DURATION_MS) {
        return NextResponse.json({ data: newsCache.data, cached: true });
    }

    try {
        const apiKey = process.env.NEWSDATA_API_KEY;
        if (!apiKey) {
            throw new Error("Missing NEWSDATA_API_KEY in environment variables");
        }

        // Fetch english crypto/blockchain/token news
        const url = `https://newsdata.io/api/1/news?apikey=${apiKey}&category=business&language=en&q=crypto%20OR%20blockchain%20OR%20bitcoin%20OR%20solana%20OR%20token%20OR%20defi`;

        const response = await fetch(url);
        const data = await response.json();

        if (data.status === "error") {
            console.error("NewsData API Error:", data.results?.message || data);
            return NextResponse.json({ error: data.results?.message || 'Failed to fetch news', fullError: data }, { status: 400 });
        }

        // Restructure response to what our component expects
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const articles = (data.results || []).slice(0, 10).map((article: any) => ({
            id: article.article_id,
            title: article.title,
            source: article.source_id,
            url: article.link,
            publishedAt: article.pubDate,
            image: article.image_url
        }));

        // Store in local memory cache
        newsCache = { data: articles, timestamp: Date.now() };

        return NextResponse.json({ data: articles });
    } catch (error) {
        console.error('Error fetching from NewsData.io:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
