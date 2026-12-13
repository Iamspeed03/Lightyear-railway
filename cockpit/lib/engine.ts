export const ENGINE_URL = (
  process.env.NEXT_PUBLIC_ENGINE_API_URL ||
  process.env.NEXT_PUBLIC_ENGINE_URL ||
  "http://localhost:8080"
).replace(/\/$/, "");
