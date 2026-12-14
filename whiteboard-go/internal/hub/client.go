package hub

import (
	"context"
	"encoding/json"
	"log"
	"time"

	"github.com/gorilla/websocket"

	"whiteboard/internal/model"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 60 * time.Second
	pingPeriod     = (pongWait * 9) / 10
	maxMessageSize = 1 << 20
	sendBufferSize = 64
)

type Client struct {
	conn   *websocket.Conn
	send   chan []byte
	userID string
	name   string
	role   string
}

func NewClient(conn *websocket.Conn, userID, name, role string) *Client {
	return &Client{
		conn:   conn,
		send:   make(chan []byte, sendBufferSize),
		userID: userID,
		name:   name,
		role:   role,
	}
}

func marshalEnvelope(e model.Envelope) ([]byte, error) {
	return json.Marshal(e)
}

func (c *Client) sendEnvelope(e model.Envelope) {
	raw, err := marshalEnvelope(e)
	if err != nil {
		log.Printf("whiteboard: marshal envelope failed: %v", err)
		return
	}
	select {
	case c.send <- raw:
	default:
		c.conn.Close()
	}
}

func (c *Client) Run(h *Hub, room *Room) {
	done := make(chan struct{})
	go c.writePump(done)
	c.readPump(room)
	close(done)
	h.Leave(room, c)
}

func (c *Client) readPump(room *Room) {
	defer c.conn.Close()
	c.conn.SetReadLimit(maxMessageSize)
	c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		c.conn.SetReadDeadline(time.Now().Add(pongWait))
		return nil
	})

	ctx := context.Background()

	for {
		_, raw, err := c.conn.ReadMessage()
		if err != nil {
			return
		}

		var env model.Envelope
		if err := json.Unmarshal(raw, &env); err != nil {
			continue
		}

		switch env.Msg {
		case "element":
			if env.Element == nil || len(env.RequestID) > 100 || model.Validate(*env.Element) != nil {
				c.sendEnvelope(model.Envelope{Msg: "error", Error: "invalid element", RequestID: env.RequestID})
				continue
			}
			room.handleElement(ctx, c, *env.Element, env.RequestID)
		case "live_point":
			if env.LivePoint == nil || env.LivePoint.ID == "" || !model.ValidStroke(env.LivePoint.Tool, env.LivePoint.Color, env.LivePoint.Width, []model.Point{env.LivePoint.P}) || (env.LivePoint.Prev != nil && !model.ValidStroke(env.LivePoint.Tool, env.LivePoint.Color, env.LivePoint.Width, []model.Point{*env.LivePoint.Prev})) {
				continue
			}
			room.handleLivePoint(c, *env.LivePoint)
		case "presence":
			room.handlePresence(c, env.Presence)
		case "delete":
			if env.ElementID == "" || len(env.ElementID) > 100 || len(env.RequestID) > 100 {
				continue
			}
			room.handleDelete(ctx, c, env.ElementID, env.RequestID)
		default:
		}
	}
}

func (c *Client) writePump(done <-chan struct{}) {
	ticker := time.NewTicker(pingPeriod)
	defer ticker.Stop()
	defer c.conn.Close()

	for {
		select {
		case raw, ok := <-c.send:
			if !ok {
				c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.TextMessage, raw); err != nil {
				return
			}
		case <-ticker.C:
			c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		case <-done:
			return
		}
	}
}
