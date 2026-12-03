package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"time"

	"x5grechka/internal/httpapi"
	"x5grechka/internal/store"
)

func main() {
	address := flag.String("addr", "127.0.0.1:8080", "адрес HTTP-сервера")
	legacyFile, defined := os.LookupEnv("LEGACY_SHIFTS_FILE")
	if !defined {
		legacyFile = "data/shifts.json"
	}
	legacy := flag.String("legacy-data", legacyFile, "старый JSON для импорта в пустую базу")
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" && os.Getenv("PGHOST") == "" {
		databaseURL = "postgres://x5:x5@127.0.0.1:5433/x5?sslmode=disable"
	}
	database := flag.String("database-url", databaseURL, "адрес PostgreSQL")
	web := flag.String("web", "../frontend/dist", "каталог веб-сборки")
	spec := flag.String("spec", "../swagger/openapi.json", "контракт OpenAPI")
	flag.Parse()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	shelf, err := store.Open(ctx, *database, *legacy)
	cancel()
	if err != nil {
		log.Fatal(err)
	}
	defer shelf.Close()
	mux := http.NewServeMux()
	httpapi.Register(mux, shelf)
	mux.HandleFunc("GET /openapi.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		http.ServeFile(w, r, *spec)
	})
	files := http.FileServer(http.Dir(*web))
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/", "/index.html", "/swagger.html":
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})

	server := &http.Server{
		Addr: *address, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
			mux.ServeHTTP(w, r)
		}),
	}
	log.Printf("Пункт помощи доступен по адресу http://%s", *address)
	log.Fatal(server.ListenAndServe())
}
