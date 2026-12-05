package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/joho/godotenv"

	// Your internal packages
	"github.com/Iamspeed03/engine/internal/api/handlers"
	"github.com/Iamspeed03/engine/internal/repository"
)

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

	// 3. Initialize the Chi router & Middleware
	r := chi.NewRouter()
	allowedOrigins := os.Getenv("ALLOWED_ORIGINS")
	if allowedOrigins == "" {
		allowedOrigins = "http://localhost:3000"
	}
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{allowedOrigins},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: true,
	}))
	r.Use(middleware.RequestID)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(middleware.Timeout(60 * time.Second))

	// 4. Define routes
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("Lightyear Engine is online and ready for liftoff 🚀"))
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

	// 5. Start the server
	port := ":8080"
	fmt.Printf("Starting Lightyear Engine on port %s...\n", port)

	err := http.ListenAndServe(port, r)
	if err != nil {
		log.Fatalf("Server failed to start: %v", err)
	}
}
