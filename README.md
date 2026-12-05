# Lightyear 

Lightyear is a cryptocurrency trading engine consisting of a **Go backend engine** and a **Next.js cockpit** frontend.

## 🚀 Quick Start (Docker)

The fastest way to get started is using Docker Compose. This will automatically set up the PostgreSQL database, the engine, and the cockpit.

1.  **Clone the Repository**:
    ```bash
    git clone <https://github.com/sidak-sethi/Lightyear.git>
    cd Lightyear
    ```

2.  **Configure Environment**:
    Copy the example environment file and fill in your API keys (like Helius).
    ```bash
    cp .env.example .env
    ```

3.  **Run with Docker**:
    ```bash
    docker-compose up --build
    ```

4.  **Access the Services**:
    - **Cockpit (Frontend)**: [http://localhost:3000](http://localhost:3000)
    - **Engine (API)**: [http://localhost:8080](http://localhost:8080)
    - **Database**: `localhost:5432`

---

## 🛠 Manual Installation (Local)

If you prefer to run the components locally without Docker, follow these steps:

### Prerequisites
- **Go**: 1.25+
- **Node.js**: 20+ (with npm/yarn/pnpm)
- **PostgreSQL**: 15+

### 1. Database Setup
Create a PostgreSQL database named `lightyear`.

### 2. Backend Engine (Go)
```bash
cd lightyear-engine
# Copy and configure .env
cp .env.example .env
# Install dependencies and run
go mod download
go run ./cmd/api
```

### 3. Cockpit Frontend (Next.js)
```bash
cd cockpit
# Install dependencies and start development server
npm install
npm run dev
```

---

## 📂 Project Structure

- `lightyear-engine/`: Go backend engine handling swap logic and database interactions.
- `cockpit/`: Next.js frontend for monitoring and interaction.
- `docker-compose.yml`: Orchestration for all services.
- `migrations/`: SQL migration files for database schema initialization.

## 🔑 Environment Variables

The project requires the following environment variables (defined in `.env`):

- `DATABASE_URL`: Connection string for PostgreSQL.
- `HELIUS_API_KEY`: API key for Solana RPC services.
- `SOLANA_RPC_URL`: Endpoint for Solana RPC calls.

docker compose --build
docker-compose stop
docker-compose start