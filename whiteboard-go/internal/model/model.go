package model

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type Element struct {
	ID       string  `json:"id"`
	Type     string  `json:"type"`
	Tool     string  `json:"tool,omitempty"`
	Color    string  `json:"color,omitempty"`
	Width    float64 `json:"width,omitempty"`
	Points   []Point `json:"points,omitempty"`
	Src      string  `json:"src,omitempty"`
	Text     string  `json:"text,omitempty"`
	FontSize float64 `json:"font_size,omitempty"`
	X        float64 `json:"x,omitempty"`
	Y        float64 `json:"y,omitempty"`
	W        float64 `json:"w,omitempty"`
	H        float64 `json:"h,omitempty"`
	TS       int64   `json:"ts"`
	UserID   string  `json:"user_id,omitempty"`
}

type LivePoint struct {
	ID    string  `json:"id"`
	Tool  string  `json:"tool"`
	Color string  `json:"color"`
	Width float64 `json:"width"`
	Prev  *Point  `json:"prev,omitempty"`
	P     Point   `json:"p"`
}

type PeerInfo struct {
	UserID string `json:"user_id"`
	Name   string `json:"name"`
	Role   string `json:"role"`
	Self   bool   `json:"self"`
}

type Envelope struct {
	Msg       string         `json:"msg"`
	RequestID string         `json:"request_id,omitempty"`
	Elements  []Element      `json:"elements,omitempty"`
	Element   *Element       `json:"element,omitempty"`
	ElementID string         `json:"element_id,omitempty"`
	LivePoint *LivePoint     `json:"live_point,omitempty"`
	Presence  map[string]any `json:"presence,omitempty"`
	Peers     []PeerInfo     `json:"peers,omitempty"`
	Error     string         `json:"error,omitempty"`
}
