package main

import (
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestResolveListenAddr(t *testing.T) {
	t.Setenv("PORT", "")
	if got := resolveListenAddr(); got != ":8080" {
		t.Fatalf("expected :8080, got %q", got)
	}

	t.Setenv("PORT", "9091")
	if got := resolveListenAddr(); got != ":9091" {
		t.Fatalf("expected :9091, got %q", got)
	}

	t.Setenv("PORT", ":4000")
	if got := resolveListenAddr(); got != ":4000" {
		t.Fatalf("expected :4000, got %q", got)
	}
}

func TestParseAllowedOrigins(t *testing.T) {
	got := parseAllowedOrigins(" https://app.example.com/ , https://staging.example.com ", "https://prod.example.com/")
	want := []string{
		"http://localhost:3000",
		"https://app.example.com",
		"https://staging.example.com",
		"https://prod.example.com",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("expected %v, got %v", want, got)
	}
}

func TestHealthAndCORSPreflight(t *testing.T) {
	t.Setenv("ALLOWED_ORIGINS", "https://cockpit.up.railway.app,https://custom.lightyear.app")
	router := buildRouter()

	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /health status = %d, want 200", rec.Code)
	}

	for _, origin := range []string{"http://localhost:3000", "https://cockpit.up.railway.app", "https://custom.lightyear.app"} {
		pre := httptest.NewRequest(http.MethodOptions, "/api/quote", nil)
		pre.Header.Set("Origin", origin)
		pre.Header.Set("Access-Control-Request-Method", "GET")
		pre.Header.Set("Access-Control-Request-Headers", "Content-Type,X-Admin-Secret")
		preRec := httptest.NewRecorder()
		router.ServeHTTP(preRec, pre)
		if preRec.Code != http.StatusOK {
			t.Fatalf("OPTIONS origin %s status = %d, want 200", origin, preRec.Code)
		}
		if got := preRec.Header().Get("Access-Control-Allow-Origin"); got != origin {
			t.Fatalf("OPTIONS origin %s Access-Control-Allow-Origin = %q", origin, got)
		}
	}

	badPre := httptest.NewRequest(http.MethodOptions, "/api/quote", nil)
	badPre.Header.Set("Origin", "https://evil.example.com")
	badPre.Header.Set("Access-Control-Request-Method", "GET")
	badRec := httptest.NewRecorder()
	router.ServeHTTP(badRec, badPre)
	if got := badRec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("disallowed origin unexpectedly returned Access-Control-Allow-Origin=%q", got)
	}
}
