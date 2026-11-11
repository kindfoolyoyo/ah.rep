package api

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"image/png"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"whiteboard/internal/auth"
	"whiteboard/internal/model"
	"whiteboard/internal/store"
)

type SnapshotInfo struct {
	ID        string `json:"id"`
	BoardID   string `json:"boardId"`
	CreatedAt string `json:"createdAt"`
}
type snapshot struct {
	SnapshotInfo
	Elements []model.Element `json:"elements"`
	PNG      []byte          `json:"png,omitempty"`
}

var snapshotID = regexp.MustCompile(`^[a-f0-9]{32}$`)

func reply(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(value)
}

func (h *Handlers) DemoSession(w http.ResponseWriter, r *http.Request) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	ip := net.ParseIP(host)
	requestHost := r.Host
	if parsed, _, err := net.SplitHostPort(requestHost); err == nil {
		requestHost = parsed
	}
	requestIP := net.ParseIP(requestHost)
	// shortcut: local demo identities are selectable; replace with REP authentication before public access.
	if !h.Demo || err != nil || ip == nil || !ip.IsLoopback() || (requestHost != "localhost" && (requestIP == nil || !requestIP.IsLoopback())) || !h.checkOrigin(r) {
		http.Error(w, "demo sessions are only available locally", http.StatusForbidden)
		return
	}
	var input struct {
		Board string `json:"board"`
		Role  string `json:"role"`
		Name  string `json:"name"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || strings.TrimSpace(input.Board) == "" || len(input.Board) > 200 || len(input.Name) > 100 || (input.Role != "tutor" && input.Role != "student") {
		http.Error(w, "invalid session", http.StatusBadRequest)
		return
	}
	role := input.Role
	if role == "tutor" {
		role = "teacher"
	}
	token, err := NewMinimalToken(h.Secret, input.Board, input.Role, input.Name, role, 2*time.Hour)
	if err != nil {
		http.Error(w, "cannot create session", 500)
		return
	}
	reply(w, map[string]string{"token": token})
}

func (h *Handlers) BoardSnapshots(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	claims, err := auth.Verify(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), h.Secret)
	board := r.PathValue("board")
	if err != nil || board == "" || claims.BoardID != board {
		http.Error(w, "unauthorized", 401)
		return
	}
	if r.Method != http.MethodGet && claims.Role != "teacher" {
		http.Error(w, "only the tutor can save a snapshot", 403)
		return
	}
	id := r.PathValue("snapshot")
	if id != "" && !snapshotID.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	dir := filepath.Join(h.DataDir, "snapshots", store.BoardKey(board))
	h.snapshotMu.Lock()
	defer h.snapshotMu.Unlock()
	if id == "" {
		if r.Method == http.MethodGet {
			entries, err := os.ReadDir(dir)
			if err != nil && !errors.Is(err, os.ErrNotExist) {
				http.Error(w, "cannot read snapshots", 500)
				return
			}
			items := []SnapshotInfo{}
			for _, entry := range entries {
				if !strings.HasSuffix(entry.Name(), ".json") || strings.HasSuffix(entry.Name(), ".draft.json") {
					continue
				}
				data, err := os.ReadFile(filepath.Join(dir, entry.Name()))
				var item snapshot
				if err != nil || json.Unmarshal(data, &item) != nil {
					http.Error(w, "cannot read snapshot", 500)
					return
				}
				items = append(items, item.SnapshotInfo)
			}
			sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt > items[j].CreatedAt })
			reply(w, items)
			return
		}
		elements, err := h.Store.ListElements(r.Context(), board)
		if err != nil {
			http.Error(w, "cannot read board", 500)
			return
		}
		var random [16]byte
		if _, err := rand.Read(random[:]); err != nil {
			http.Error(w, "cannot create snapshot", 500)
			return
		}
		item := snapshot{SnapshotInfo: SnapshotInfo{ID: hex.EncodeToString(random[:]), BoardID: board, CreatedAt: time.Now().UTC().Format(time.RFC3339Nano)}, Elements: elements}
		if err := store.WriteJSON(filepath.Join(dir, item.ID+".draft.json"), item); err != nil {
			http.Error(w, "cannot save snapshot", 500)
			return
		}
		reply(w, item)
		return
	}
	finalPath := filepath.Join(dir, id+".json")
	path := finalPath
	if r.Method == http.MethodPut {
		path = filepath.Join(dir, id+".draft.json")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			http.NotFound(w, r)
		} else {
			http.Error(w, "cannot read snapshot", 500)
		}
		return
	}
	var item snapshot
	if json.Unmarshal(data, &item) != nil {
		http.Error(w, "cannot read snapshot", 500)
		return
	}
	if r.Method == http.MethodPut {
		if _, err := os.Stat(finalPath); err == nil {
			http.Error(w, "snapshot already saved", 409)
			return
		} else if !errors.Is(err, os.ErrNotExist) {
			http.Error(w, "cannot read snapshot", 500)
			return
		}
		image, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8<<20))
		if err != nil {
			http.Error(w, "image is too large", 413)
			return
		}
		cfg, err := png.DecodeConfig(bytes.NewReader(image))
		if err != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 2400 || cfg.Height > 2400 {
			http.Error(w, "invalid PNG", 400)
			return
		}
		if _, err := png.Decode(bytes.NewReader(image)); err != nil {
			http.Error(w, "invalid PNG", 400)
			return
		}
		item.PNG = image
		if err := store.WriteJSON(finalPath, item); err != nil {
			http.Error(w, "cannot save image", 500)
			return
		}
		os.Remove(path)
		reply(w, item.SnapshotInfo)
		return
	}
	if strings.HasSuffix(r.URL.Path, "/image") {
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Write(item.PNG)
		return
	}
	item.PNG = nil
	w.Header().Set("Content-Disposition", `attachment; filename="board.json"`)
	reply(w, item)
}
