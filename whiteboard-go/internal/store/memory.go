package store

import (
	"context"
	"sync"

	"whiteboard/internal/model"
)

type boardData struct {
	order []string
	byID  map[string]model.Element
}

type MemoryStore struct {
	mu     sync.RWMutex
	boards map[string]*boardData
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{boards: make(map[string]*boardData)}
}

func (s *MemoryStore) board(boardID string) *boardData {
	b, ok := s.boards[boardID]
	if !ok {
		b = &boardData{byID: make(map[string]model.Element)}
		s.boards[boardID] = b
	}
	return b
}

func (s *MemoryStore) UpsertElement(_ context.Context, boardID string, el model.Element) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	b := s.board(boardID)
	if _, exists := b.byID[el.ID]; !exists {
		b.order = append(b.order, el.ID)
	}
	b.byID[el.ID] = el
	return nil
}

func (s *MemoryStore) DeleteElement(_ context.Context, boardID string, elementID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, ok := s.boards[boardID]
	if !ok {
		return nil
	}
	delete(b.byID, elementID)
	out := b.order[:0]
	for _, id := range b.order {
		if id != elementID {
			out = append(out, id)
		}
	}
	b.order = out
	return nil
}

func (s *MemoryStore) ListElements(_ context.Context, boardID string) ([]model.Element, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	b, ok := s.boards[boardID]
	if !ok {
		return nil, nil
	}
	out := make([]model.Element, 0, len(b.order))
	for _, id := range b.order {
		if el, ok := b.byID[id]; ok {
			out = append(out, el)
		}
	}
	return out, nil
}

func (s *MemoryStore) ClearBoard(_ context.Context, boardID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.boards, boardID)
	return nil
}
