# --- Build Stage ---
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache git

# Copy dependency files and download
COPY go.mod go.sum ./
RUN go mod download

# Copy source code
COPY . .

# Build the binary (assuming the main.go is in cmd/api)
RUN CGO_ENABLED=0 GOOS=linux go build -o engine ./cmd/api

# --- Final Stage ---
FROM alpine:latest

RUN apk add --no-cache ca-certificates tzdata \
    && adduser -D -H -u 10001 appuser

WORKDIR /app

# Copy the binary and migrations from the builder stage
COPY --from=builder /app/engine .
COPY --from=builder /app/migrations ./migrations

USER appuser

# Expose the default API port (Railway injects PORT dynamically)
EXPOSE 8080

# Run the engine
CMD ["./engine"]
