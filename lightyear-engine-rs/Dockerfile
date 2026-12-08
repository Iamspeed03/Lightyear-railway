# --- Build Stage ---
FROM rust:1.86-slim-bookworm AS builder

WORKDIR /app

# Create dummy source first so dependency compilation is cached across code edits
COPY Cargo.toml Cargo.lock ./
RUN mkdir -p src migrations \
    && echo 'fn main() {}' > src/main.rs \
    && echo '' > src/lib.rs \
    && touch migrations/001_init.sql \
    && cargo build --release --locked \
    && rm -rf src

# Copy real source and migrations, then build release binary
COPY src ./src
COPY migrations ./migrations
RUN touch src/lib.rs src/main.rs && cargo build --release --locked

# --- Final Stage ---
FROM debian:bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --no-create-home --uid 10001 appuser

WORKDIR /app

COPY --from=builder /app/target/release/lightyear-engine-rs /app/lightyear-engine-rs

USER appuser

EXPOSE 8080

CMD ["/app/lightyear-engine-rs"]
