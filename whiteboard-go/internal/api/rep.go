package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"whiteboard/internal/auth"
)

var lessonID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,100}$`)
var repClient = &http.Client{
	Timeout:       4 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// The REP server always configures REPOrigin. Standalone handler tests use signed claims.
func (h *Handlers) authorize(r *http.Request, board, token string, live bool) (auth.Claims, error) {
	if h.REPOrigin == "" && len(h.Secret) > 0 {
		return auth.Verify(token, h.Secret)
	}
	var empty auth.Claims
	denied := errors.New("board unavailable")
	cookie, err := r.Cookie("rep_session")
	if err != nil || !lessonID.MatchString(board) || !h.checkOrigin(r) || (live && r.Header.Get("Origin") == "") {
		return empty, denied
	}
	url := strings.TrimRight(h.REPOrigin, "/") + "/api/board-access/" + board
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, url, nil)
	if err != nil {
		return empty, denied
	}
	req.AddCookie(cookie)
	res, err := repClient.Do(req)
	if err != nil {
		return empty, denied
	}
	defer res.Body.Close()
	var access struct {
		auth.Claims
		Enabled bool `json:"enabled"`
		Live    bool `json:"live"`
	}
	if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&access) != nil ||
		!access.Enabled || (live && !access.Live) || access.BoardID != board || access.UserID == "" ||
		(access.Role != "teacher" && access.Role != "student") {
		return empty, denied
	}
	return access.Claims, nil
}
