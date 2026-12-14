# --- Build Stage ---
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependency files
COPY package.json package-lock.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY . .

# Consume ARGs from docker-compose
ARG NEXT_PUBLIC_PRIVY_APP_ID
ARG NEXT_PUBLIC_HELIUS_API_KEY
ARG NEXT_PUBLIC_ENGINE_URL
ARG NEXT_PUBLIC_ENGINE_API_URL

# Set them as ENV so Next.js static compiler bakes them into the code correctly
ENV NEXT_PUBLIC_PRIVY_APP_ID=$NEXT_PUBLIC_PRIVY_APP_ID
ENV NEXT_PUBLIC_HELIUS_API_KEY=$NEXT_PUBLIC_HELIUS_API_KEY
ENV NEXT_PUBLIC_ENGINE_URL=$NEXT_PUBLIC_ENGINE_URL
ENV NEXT_PUBLIC_ENGINE_API_URL=$NEXT_PUBLIC_ENGINE_API_URL

# Build the project
RUN npm run build

# --- Production Stage ---
FROM node:20-alpine AS runner

WORKDIR /app

# Set environment
ENV NODE_ENV production
ENV HOSTNAME="0.0.0.0"

# Copy necessary files from the builder
COPY --from=builder /app/package.json .
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules

# Expose the Next.js port
EXPOSE 3000

# Start the application
CMD ["npm", "start"]
