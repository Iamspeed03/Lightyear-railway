use std::collections::HashSet;

pub const DEFAULT_JUPITER_API_URL: &str = "https://lite-api.jup.ag/swap/v1";
const DEFAULT_PORT: u16 = 8080;

#[derive(Debug, Clone)]
pub struct Config {
    pub listen_addr: String,
    pub database_url: String,
    pub allowed_origins: Vec<String>,
    pub jupiter_api_url: String,
    pub jupiter_api_key: Option<String>,
    pub helius_api_key: Option<String>,
    pub solana_rpc_url: Option<String>,
    pub admin_secret: Option<String>,
}

impl Config {
    /// Loads configuration from process environment variables, matching the Go engine contract.
    pub fn from_env() -> Result<Self, String> {
        let database_url = non_empty_env("DATABASE_URL")
            .ok_or_else(|| "DATABASE_URL environment variable is not set".to_string())?;

        let listen_addr = resolve_listen_addr(std::env::var("PORT").ok().as_deref());
        let allowed_origins = parse_allowed_origins(
            std::env::var("ALLOWED_ORIGINS")
                .ok()
                .as_deref()
                .unwrap_or(""),
            std::env::var("CORS_ALLOWED_ORIGINS")
                .ok()
                .as_deref()
                .unwrap_or(""),
            std::env::var("FRONTEND_URL").ok().as_deref().unwrap_or(""),
        );

        let jupiter_api_url = non_empty_env("JUPITER_API_URL")
            .unwrap_or_else(|| DEFAULT_JUPITER_API_URL.to_string())
            .trim_end_matches('/')
            .to_string();

        Ok(Self {
            listen_addr,
            database_url,
            allowed_origins,
            jupiter_api_url,
            jupiter_api_key: non_empty_env("JUPITER_API_KEY"),
            helius_api_key: non_empty_env("HELIUS_API_KEY"),
            solana_rpc_url: non_empty_env("SOLANA_RPC_URL"),
            admin_secret: non_empty_env("ADMIN_SECRET"),
        })
    }

    /// Resolves the Solana RPC URL using `HELIUS_API_KEY` first, then `SOLANA_RPC_URL`.
    pub fn resolve_solana_rpc_url(&self) -> Option<String> {
        if let Some(api_key) = &self.helius_api_key {
            let mut url = url::Url::parse("https://mainnet.helius-rpc.com/").ok()?;
            url.query_pairs_mut().append_pair("api-key", api_key);
            return Some(url.to_string());
        }
        self.solana_rpc_url.clone()
    }
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Resolves `0.0.0.0:$PORT` matching Go's `resolveListenAddr` (`PORT` empty -> `8080`, leading `:` stripped).
pub fn resolve_listen_addr(port_env: Option<&str>) -> String {
    let raw = port_env.unwrap_or("").trim().trim_start_matches(':');
    let port = if raw.is_empty() {
        DEFAULT_PORT.to_string()
    } else {
        raw.to_string()
    };
    format!("0.0.0.0:{port}")
}

/// Parses comma-separated origins, always allowing standard local & Railway frontend origins.
pub fn parse_allowed_origins(
    allowed_origins_env: &str,
    cors_allowed_origins_env: &str,
    frontend_url_env: &str,
) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut origins = Vec::with_capacity(8);

    let mut add_origin = |raw: &str| {
        let trimmed = raw.trim().trim_end_matches('/');
        if trimmed.is_empty() {
            return;
        }
        if seen.insert(trimmed.to_string()) {
            origins.push(trimmed.to_string());
        }
    };

    for default_origin in [
        "http://localhost:3000",
        "http://localhost:3005",
        "http://127.0.0.1:3005",
        "http://localhost:3006",
        "https://lightyear.up.railway.app",
    ] {
        add_origin(default_origin);
    }
    for part in allowed_origins_env.split(',') {
        add_origin(part);
    }
    for part in cors_allowed_origins_env.split(',') {
        add_origin(part);
    }
    for part in frontend_url_env.split(',') {
        add_origin(part);
    }
    origins
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resolve_listen_addr() {
        assert_eq!(resolve_listen_addr(None), "0.0.0.0:8080");
        assert_eq!(resolve_listen_addr(Some("")), "0.0.0.0:8080");
        assert_eq!(resolve_listen_addr(Some("9091")), "0.0.0.0:9091");
        assert_eq!(resolve_listen_addr(Some(":4000")), "0.0.0.0:4000");
    }

    #[test]
    fn test_parse_allowed_origins() {
        let got = parse_allowed_origins(
            " https://app.example.com/ , https://staging.example.com ",
            "https://extra.example.com/",
            "https://prod.example.com/",
        );
        assert_eq!(
            got,
            vec![
                "http://localhost:3000",
                "http://localhost:3005",
                "http://127.0.0.1:3005",
                "http://localhost:3006",
                "https://lightyear.up.railway.app",
                "https://app.example.com",
                "https://staging.example.com",
                "https://extra.example.com",
                "https://prod.example.com",
            ]
        );
    }
}
