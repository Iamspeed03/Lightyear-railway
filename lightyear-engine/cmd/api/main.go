package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/joho/godotenv"

	// Your internal packages
	"github.com/Iamspeed03/engine/internal/api/handlers"
	"github.com/Iamspeed03/engine/internal/repository"
)

func resolveListenAddr() string {
	port := strings.TrimSpace(os.Getenv("PORT"))
	port = strings.TrimPrefix(port, ":")
	if port == "" {
		port = "8080"
	}
	return ":" + port
}

func parseAllowedOrigins(allowedOriginsEnv, frontendURLEnv string) []string {
	seen := make(map[string]struct{})
	origins := make([]string, 0, 4)

	addOrigin := func(raw string) {
		trimmed := strings.TrimRight(strings.TrimSpace(raw), "/")
		if trimmed == "" {
			return
		}
		if _, exists := seen[trimmed]; !exists {
			seen[trimmed] = struct{}{}
			origins = append(origins, trimmed)
		}
	}

	// Always allow local Next.js dev server alongside any configured production origin(s).
	addOrigin("http://localhost:3000")
	for _, part := range strings.Split(allowedOriginsEnv, ",") {
		addOrigin(part)
	}
	for _, part := range strings.Split(frontendURLEnv, ",") {
		addOrigin(part)
	}
	return origins
}

func buildRouter() http.Handler {
	r := chi.NewRouter()
	allowedOrigins := parseAllowedOrigins(os.Getenv("ALLOWED_ORIGINS"), os.Getenv("FRONTEND_URL"))

	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Admin-Secret"},
		AllowCredentials: true,
	}))
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.Timeout(60 * time.Second))

	// Define routes
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("Lightyear Engine is online and ready for liftoff 🚀"))
	})

	// --- API ROUTES ---
	r.Route("/api", func(r chi.Router) {
		r.Post("/users", handlers.HandleCreateUser)
		r.Get("/users/me", handlers.HandleGetMe)
		r.Post("/users/kyc", handlers.HandleSubmitKYC)
		r.Post("/admin/kyc/approve", handlers.HandleApproveKYC)
		r.Get("/quote", handlers.HandleGetQuote)
		r.Post("/swap", handlers.HandleExecuteSwap)
		r.Post("/transactions", handlers.HandleRecordTransaction)
		r.Get("/transactions", handlers.HandleGetTransactions)
		r.Get("/transactions/{id}/tds-cert", handlers.HandleGetTDSCertificate)
	})

	return r
}

func main() {
	// 1. Load environment variables
	if err := godotenv.Load(); err != nil {
		log.Println("Warning: No .env file found, relying on system environment variables.")
	}

	// 2. Initialize the Database Connection
	if err := repository.InitDB(); err != nil {
		log.Fatalf("Failed to initialize database: %v", err)
	}
	defer repository.CloseDB()

	// 3. Initialize the Chi router & HTTP server with explicit timeouts
	addr := resolveListenAddr()
	srv := &http.Server{
		Addr:              addr,
		Handler:           buildRouter(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      65 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	// 4. Start server and listen for SIGINT/SIGTERM for graceful shutdown
	sigCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		log.Printf("Starting Lightyear Engine on %s...\n", addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			log.Fatalf("Server failed to start: %v", err)
		}
	case <-sigCtx.Done():
		log.Println("Shutdown signal received, draining active requests...")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Printf("Graceful HTTP shutdown error: %v", err)
		}
		handlers.ShutdownPollers(shutdownCtx)
	}
}
