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

WORKDIR /app

# Copy the binary from the builder stage
COPY --from=builder /app/engine .
COPY --from=builder /app/migrations ./migrations

# Expose the API port
EXPOSE 8080

# Run the engine
CMD ["./engine"]
