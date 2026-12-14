package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"whiteboard/internal/api"
	"whiteboard/internal/hub"
	"whiteboard/internal/store"
)

func main() {
	port := getEnv("PORT", "8080")
	dataDir := getEnv("DATA_DIR", ".data")
	demo := os.Getenv("WHITEBOARD_DEMO") == "1"
	secret := os.Getenv("WHITEBOARD_SECRET")
	if secret == "" && demo {
		if err := os.MkdirAll(dataDir, 0700); err != nil {
			log.Fatal(err)
		}
		path := filepath.Join(dataDir, "secret")
		data, err := os.ReadFile(path)
		if os.IsNotExist(err) {
			var key [32]byte
			if _, err := rand.Read(key[:]); err != nil {
				log.Fatal(err)
			}
			data = []byte(hex.EncodeToString(key[:]))
			err = os.WriteFile(path, data, 0600)
		}
		if err != nil {
			log.Fatal(err)
		}
		secret = string(data)
	}
	if secret == "" {
		log.Fatal("whiteboard: переменная окружения WHITEBOARD_SECRET обязательна")
	}
	staticDir := getEnv("STATIC_DIR", "./web")
	maxPeers := getEnvInt("MAX_PEERS_PER_ROOM", 2)
	allowedOrigins := splitAndTrim(os.Getenv("ALLOWED_ORIGINS"))

	st := &store.FileStore{Dir: filepath.Join(dataDir, "boards")}
	h := hub.NewHub(st, maxPeers)

	handlers := &api.Handlers{
		Hub:            h,
		Secret:         []byte(secret),
		StaticDir:      staticDir,
		AllowedOrigins: allowedOrigins,
		Store:          st,
		DataDir:        dataDir,
		Demo:           demo,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", handlers.ServeWS)
	mux.HandleFunc("/b/", handlers.ServeBoardPage)
	mux.Handle("/assets/", http.StripPrefix("/assets/", http.FileServer(http.Dir(staticDir))))
	mux.HandleFunc("/healthz", handlers.Healthz)
	mux.HandleFunc("POST /api/demo/session", handlers.DemoSession)
	mux.HandleFunc("GET /api/boards/{board}/snapshots", handlers.BoardSnapshots)
	mux.HandleFunc("POST /api/boards/{board}/snapshots", handlers.BoardSnapshots)
	mux.HandleFunc("GET /api/boards/{board}/snapshots/{snapshot}", handlers.BoardSnapshots)
	mux.HandleFunc("GET /api/boards/{board}/snapshots/{snapshot}/image", handlers.BoardSnapshots)
	mux.HandleFunc("PUT /api/boards/{board}/snapshots/{snapshot}/image", handlers.BoardSnapshots)
	address := ":" + port
	if demo {
		address = "127.0.0.1:" + port
	}

	srv := &http.Server{
		Addr:              address,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("whiteboard: слушаю на :%s (static=%s, max_peers=%d)", port, staticDir, maxPeers)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("whiteboard: ListenAndServe: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("whiteboard: завершение работы...")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	srv.Shutdown(ctx)
}

func getEnv(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func getEnvInt(key string, def int) int {
	v := os.Getenv(key)
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	return n
}

func splitAndTrim(s string) []string {
	if s == "" {
		return nil
	}
	parts := strings.Split(s, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}
