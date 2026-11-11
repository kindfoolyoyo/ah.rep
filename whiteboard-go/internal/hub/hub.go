package hub

import (
	"context"
	"errors"
	"log"
	"sync"
	"time"

	"whiteboard/internal/model"
	"whiteboard/internal/store"
)

var ErrRoomFull = errors.New("room is full")

type Hub struct {
	mu         sync.Mutex
	rooms      map[string]*Room
	store      store.Store
	maxPerRoom int
}

func NewHub(st store.Store, maxPerRoom int) *Hub {
	if maxPerRoom <= 0 {
		maxPerRoom = 2
	}
	return &Hub{
		rooms:      make(map[string]*Room),
		store:      st,
		maxPerRoom: maxPerRoom,
	}
}

func (h *Hub) Join(ctx context.Context, boardID string, c *Client) (*Room, error) {
	h.mu.Lock()
	r, ok := h.rooms[boardID]
	if !ok {
		r = newRoom(boardID, h.store)
		h.rooms[boardID] = r
	}
	r.events.Lock()
	if err := r.addClient(c, h.maxPerRoom); err != nil {
		r.events.Unlock()
		h.mu.Unlock()
		return nil, err
	}

	elements, err := h.store.ListElements(ctx, boardID)
	if err != nil {
		r.removeClient(c)
		r.events.Unlock()
		h.mu.Unlock()
		return nil, err
	}

	c.sendEnvelope(model.Envelope{
		Msg:      "init",
		Elements: elements,
		Peers:    r.peersSnapshot(c),
	})
	r.events.Unlock()
	h.mu.Unlock()
	r.broadcastPeers()

	return r, nil
}

func (h *Hub) Leave(r *Room, c *Client) {
	h.mu.Lock()
	empty := r.removeClient(c)
	if empty {
		delete(h.rooms, r.id)
	}
	h.mu.Unlock()
	r.broadcastPeers()
}

type Room struct {
	id      string
	store   store.Store
	mu      sync.RWMutex
	clients map[*Client]bool
	events  sync.Mutex
}

func newRoom(id string, st store.Store) *Room {
	return &Room{id: id, store: st, clients: make(map[*Client]bool)}
}

func (r *Room) addClient(c *Client, max int) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.clients) >= max {
		return ErrRoomFull
	}
	r.clients[c] = true
	return nil
}

func (r *Room) removeClient(c *Client) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.clients, c)
	return len(r.clients) == 0
}

func (r *Room) peersSnapshot(forClient *Client) []model.PeerInfo {
	r.mu.RLock()
	defer r.mu.RUnlock()
	peers := make([]model.PeerInfo, 0, len(r.clients))
	for cl := range r.clients {
		peers = append(peers, model.PeerInfo{
			UserID: cl.userID,
			Name:   cl.name,
			Role:   cl.role,
			Self:   cl == forClient,
		})
	}
	return peers
}

func (r *Room) broadcastPeers() {
	r.mu.RLock()
	clients := make([]*Client, 0, len(r.clients))
	for cl := range r.clients {
		clients = append(clients, cl)
	}
	r.mu.RUnlock()

	for _, cl := range clients {
		cl.sendEnvelope(model.Envelope{Msg: "peers", Peers: r.peersSnapshot(cl)})
	}
}

func (r *Room) broadcastRaw(except *Client, raw []byte) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for cl := range r.clients {
		if cl == except {
			continue
		}
		select {
		case cl.send <- raw:
		default:
			cl.conn.Close()
		}
	}
}

func (r *Room) handleElement(ctx context.Context, from *Client, el model.Element, requestID string) {
	r.events.Lock()
	defer r.events.Unlock()
	if el.TS == 0 {
		el.TS = time.Now().UnixMilli()
	}
	el.UserID = from.userID

	if err := r.store.UpsertElement(ctx, r.id, el); err != nil {
		log.Printf("whiteboard: persist element failed (board=%s): %v", r.id, err)
		from.sendEnvelope(model.Envelope{Msg: "error", Error: "cannot save drawing", RequestID: requestID})
		return
	}

	raw, err := marshalEnvelope(model.Envelope{Msg: "element", Element: &el, RequestID: requestID})
	if err != nil {
		return
	}
	r.broadcastRaw(nil, raw)
}

func (r *Room) handleDelete(ctx context.Context, from *Client, elementID, requestID string) {
	r.events.Lock()
	defer r.events.Unlock()
	if err := r.store.DeleteElement(ctx, r.id, elementID); err != nil {
		log.Printf("whiteboard: delete element failed (board=%s): %v", r.id, err)
		from.sendEnvelope(model.Envelope{Msg: "error", Error: "cannot save drawing", RequestID: requestID})
		return
	}

	raw, err := marshalEnvelope(model.Envelope{Msg: "delete", ElementID: elementID, RequestID: requestID})
	if err != nil {
		return
	}
	r.broadcastRaw(nil, raw)
}

func (r *Room) handleLivePoint(from *Client, lp model.LivePoint) {
	raw, err := marshalEnvelope(model.Envelope{Msg: "live_point", LivePoint: &lp})
	if err != nil {
		return
	}
	r.broadcastRaw(from, raw)
}

func (r *Room) handlePresence(from *Client, presence map[string]any) {
	raw, err := marshalEnvelope(model.Envelope{Msg: "presence", Presence: presence})
	if err != nil {
		return
	}
	r.broadcastRaw(from, raw)
}
