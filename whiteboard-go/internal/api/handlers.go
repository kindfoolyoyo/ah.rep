package api

import (
	"errors"
	"log"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"whiteboard/internal/auth"
	"whiteboard/internal/hub"
	"whiteboard/internal/store"
)

type Handlers struct {
	REPOrigin      string
	Hub            *hub.Hub
	Secret         []byte
	StaticDir      string
	AllowedOrigins []string
	Store          store.Store
	DataDir        string
	Demo           bool
	snapshotMu     sync.Mutex
}

var upgrader = websocket.Upgrader{
	ReadBufferSize:  4096,
	WriteBufferSize: 4096,
}

func (h *Handlers) ServeWS(w http.ResponseWriter, r *http.Request) {
	boardID := r.URL.Query().Get("board")
	tokenStr := r.URL.Query().Get("token")

	claims, err := h.authorize(r, boardID, tokenStr, true)
	if err != nil {
		http.Error(w, "unauthorized: "+err.Error(), http.StatusUnauthorized)
		return
	}
	if boardID == "" {
		boardID = claims.BoardID
	}
	if claims.BoardID != boardID {
		http.Error(w, "unauthorized: token does not match board", http.StatusUnauthorized)
		return
	}

	upgrader := upgrader
	upgrader.CheckOrigin = h.checkOrigin

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("whiteboard: ws upgrade failed: %v", err)
		return
	}

	client := hub.NewClient(conn, claims.UserID, claims.Name, claims.Role)

	ctx := r.Context()
	room, err := h.Hub.Join(ctx, boardID, client)
	if err != nil {
		message := `{"msg":"error","error":"cannot load board"}`
		if errors.Is(err, hub.ErrRoomFull) {
			message = `{"msg":"error","error":"room is full"}`
		}
		conn.WriteMessage(websocket.TextMessage, []byte(message))
		conn.Close()
		return
	}

	client.Run(h.Hub, room)
}

func (h *Handlers) ServeBoardPage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	http.ServeFile(w, r, filepath.Join(h.StaticDir, "board.html"))
}

func (h *Handlers) Healthz(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
	w.Write([]byte("ok"))
}

func (h *Handlers) checkOrigin(r *http.Request) bool {
	if len(h.AllowedOrigins) == 0 {
		origin := r.Header.Get("Origin")
		return origin == "" || origin == "http://"+r.Host || origin == "https://"+r.Host
	}
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	for _, allowed := range h.AllowedOrigins {
		if strings.EqualFold(origin, allowed) {
			return true
		}
	}
	log.Printf("whiteboard: rejected ws origin %q", origin)
	return false
}

func NewMinimalToken(secret []byte, boardID, userID, name, role string, ttl time.Duration) (string, error) {
	return auth.Sign(auth.Claims{
		BoardID: boardID,
		UserID:  userID,
		Name:    name,
		Role:    role,
		Exp:     time.Now().Add(ttl).Unix(),
	}, secret)
}
