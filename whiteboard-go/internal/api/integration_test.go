package api

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"whiteboard/internal/hub"
	"whiteboard/internal/model"
	"whiteboard/internal/store"
)

func fixture(t *testing.T) (*Handlers, string, string) {
	t.Helper()
	h := &Handlers{Secret: []byte("test-secret"), DataDir: t.TempDir()}
	h.Store = &store.FileStore{Dir: h.DataDir + "/boards"}
	h.Hub = hub.NewHub(h.Store, 2)
	teacher, err := NewMinimalToken(h.Secret, "lesson", "tutor", "Tutor", "teacher", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	student, err := NewMinimalToken(h.Secret, "lesson", "student", "Pupil", "student", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return h, teacher, student
}

func request(h *Handlers, method, id, token string, data []byte) *httptest.ResponseRecorder {
	path := "/api/boards/lesson/snapshots"
	if id != "" {
		path += "/" + id + "/image"
	}
	r := httptest.NewRequest(method, path, bytes.NewReader(data))
	r.SetPathValue("board", "lesson")
	r.SetPathValue("snapshot", id)
	r.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	h.BoardSnapshots(w, r)
	return w
}

func TestSnapshotsAreDurableScopedAndImmutable(t *testing.T) {
	h, teacher, student := fixture(t)
	el := model.Element{ID: "first", Type: "stroke", Tool: "pen", Color: "#111827", Width: 5, Points: []model.Point{{X: .1, Y: .2}}}
	if err := h.Store.UpsertElement(context.Background(), "lesson", el); err != nil {
		t.Fatal(err)
	}
	if w := request(h, "POST", "", student, nil); w.Code != 403 {
		t.Fatalf("student save: %d", w.Code)
	}
	if w := request(h, "GET", "", "invalid", nil); w.Code != 401 {
		t.Fatalf("bad token: %d", w.Code)
	}
	other, _ := NewMinimalToken(h.Secret, "another-lesson", "tutor", "Tutor", "teacher", time.Hour)
	if w := request(h, "GET", "", other, nil); w.Code != 401 {
		t.Fatalf("wrong room: %d", w.Code)
	}
	expired, _ := NewMinimalToken(h.Secret, "lesson", "tutor", "Tutor", "teacher", -time.Hour)
	if w := request(h, "POST", "", expired, nil); w.Code != 401 {
		t.Fatalf("expired: %d", w.Code)
	}
	w := request(h, "POST", "", teacher, nil)
	var draft snapshot
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &draft) != nil || len(draft.Elements) != 1 {
		t.Fatalf("draft: %s", w.Body)
	}
	if w := request(h, "GET", "", student, nil); strings.TrimSpace(w.Body.String()) != "[]" {
		t.Fatal("unfinished snapshot is visible")
	}
	if w := request(h, "PUT", draft.ID, teacher, []byte("not a PNG")); w.Code != 400 {
		t.Fatalf("invalid PNG: %d", w.Code)
	}
	var pngData bytes.Buffer
	if err := png.Encode(&pngData, image.NewRGBA(image.Rect(0, 0, 10, 10))); err != nil {
		t.Fatal(err)
	}
	if w := request(h, "PUT", draft.ID, teacher, pngData.Bytes()); w.Code != 200 {
		t.Fatalf("save PNG: %d %s", w.Code, w.Body)
	}
	el.ID = "later"
	if err := h.Store.UpsertElement(context.Background(), "lesson", el); err != nil {
		t.Fatal(err)
	}
	// Recreate the handler/store to simulate a server restart.
	h = &Handlers{Secret: h.Secret, DataDir: h.DataDir, Store: &store.FileStore{Dir: h.DataDir + "/boards"}}
	var list []SnapshotInfo
	w = request(h, "GET", "", student, nil)
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &list) != nil || len(list) != 1 || list[0].ID != draft.ID {
		t.Fatalf("restart list: %s", w.Body)
	}
	w = request(h, "GET", draft.ID, student, nil)
	if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), pngData.Bytes()) {
		t.Fatal("PNG lost after restart")
	}
	r := httptest.NewRequest("GET", "/api/boards/lesson/snapshots/"+draft.ID, nil)
	r.SetPathValue("board", "lesson")
	r.SetPathValue("snapshot", draft.ID)
	r.Header.Set("Authorization", "Bearer "+student)
	w = httptest.NewRecorder()
	h.BoardSnapshots(w, r)
	var frozen snapshot
	if json.Unmarshal(w.Body.Bytes(), &frozen) != nil || len(frozen.Elements) != 1 || frozen.Elements[0].ID != "first" {
		t.Fatal("snapshot changed with live board")
	}
	if w := request(h, "PUT", draft.ID, teacher, pngData.Bytes()); w.Code == 200 {
		t.Fatal("saved snapshot can be overwritten")
	}
}

func readMessage(t *testing.T, conn *websocket.Conn, kind string) model.Envelope {
	t.Helper()
	conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	for {
		var env model.Envelope
		if err := conn.ReadJSON(&env); err != nil {
			t.Fatal(err)
		}
		if env.Msg == kind {
			return env
		}
	}
}

func TestTwoParticipantsReceiveDurableAcknowledgedStrokes(t *testing.T) {
	h, teacher, student := fixture(t)
	srv := httptest.NewServer(http.HandlerFunc(h.ServeWS))
	defer srv.Close()
	connect := func(token string) *websocket.Conn {
		conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http")+"/?board=lesson&token="+token, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.Close() })
		readMessage(t, conn, "init")
		return conn
	}
	a, b := connect(teacher), connect(student)
	el := model.Element{ID: "stroke", Type: "stroke", Tool: "pen", Color: "#111827", Width: 5, Points: []model.Point{{X: .1, Y: .2}}}
	for i := 0; i < 2; i++ {
		if err := a.WriteJSON(model.Envelope{Msg: "element", Element: &el}); err != nil {
			t.Fatal(err)
		}
		if env := readMessage(t, a, "element"); env.Element.ID != el.ID {
			t.Fatal("missing sender acknowledgement")
		}
		if env := readMessage(t, b, "element"); env.Element.ID != el.ID {
			t.Fatal("missing peer update")
		}
	}
	saved, err := h.Store.ListElements(context.Background(), "lesson")
	if err != nil || len(saved) != 1 {
		t.Fatalf("resend duplicate: %v %v", saved, err)
	}
	text := model.Element{ID: "text", Type: "text", Text: "Past Simple\nI went.", FontSize: 20, Color: "#111827", X: .2, Y: .3, W: .3, H: .1}
	for i := 0; i < 2; i++ {
		text.X += .1
		if err := b.WriteJSON(model.Envelope{Msg: "element", Element: &text, RequestID: "move"}); err != nil {
			t.Fatal(err)
		}
		if ack := readMessage(t, b, "element"); ack.RequestID != "move" || ack.Element.X != text.X {
			t.Fatal("text edit acknowledgement lost")
		}
		if peer := readMessage(t, a, "element"); peer.Element.Text != text.Text || peer.Element.X != text.X {
			t.Fatal("text move not synchronized")
		}
	}
	if err := a.WriteJSON(model.Envelope{Msg: "delete", ElementID: text.ID, RequestID: "delete-text"}); err != nil {
		t.Fatal(err)
	}
	if ack := readMessage(t, a, "delete"); ack.RequestID != "delete-text" {
		t.Fatal("delete acknowledgement lost")
	}
	readMessage(t, b, "delete")
	saved, err = h.Store.ListElements(context.Background(), "lesson")
	if err != nil || len(saved) != 1 || saved[0].ID != "stroke" {
		t.Fatal("text deletion was not saved")
	}
	el.Points[0].X = 50
	if err := a.WriteJSON(model.Envelope{Msg: "element", Element: &el}); err != nil {
		t.Fatal(err)
	}
	readMessage(t, a, "error")
}

func TestDemoSessionsStayLocalAndOptional(t *testing.T) {
	h, _, _ := fixture(t)
	call := func(remote, origin string) int {
		r := httptest.NewRequest("POST", "http://127.0.0.1:8080/api/demo/session", strings.NewReader(`{"board":"lesson","role":"tutor","name":"Tutor"}`))
		r.RemoteAddr = remote
		r.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		h.DemoSession(w, r)
		return w.Code
	}
	if call("127.0.0.1:1234", "http://127.0.0.1:8080") != 403 {
		t.Fatal("demo enabled by default")
	}
	h.Demo = true
	if call("127.0.0.1:1234", "http://127.0.0.1:8080") != 200 {
		t.Fatal("local demo failed")
	}
	if call("10.0.0.1:1234", "http://127.0.0.1:8080") != 403 || call("127.0.0.1:1234", "https://evil.example") != 403 {
		t.Fatal("untrusted demo access")
	}
}
