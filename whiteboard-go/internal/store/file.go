package store

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"

	"whiteboard/internal/model"
)

// shortcut: one server process owns these files; use a database before running replicas.
type FileStore struct {
	mu  sync.Mutex
	Dir string
}

func BoardKey(id string) string {
	hash := sha256.Sum256([]byte(id))
	return hex.EncodeToString(hash[:])
}

func WriteJSON(path string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".write-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err = f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}

func (s *FileStore) path(board string) string { return filepath.Join(s.Dir, BoardKey(board)+".json") }
func (s *FileStore) list(board string) ([]model.Element, error) {
	data, err := os.ReadFile(s.path(board))
	if errors.Is(err, os.ErrNotExist) {
		return []model.Element{}, nil
	}
	if err != nil {
		return nil, err
	}
	var elements []model.Element
	err = json.Unmarshal(data, &elements)
	return elements, err
}
func (s *FileStore) UpsertElement(_ context.Context, board string, el model.Element) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	elements, err := s.list(board)
	if err != nil {
		return err
	}
	for i, existing := range elements {
		if existing.ID == el.ID {
			elements[i] = el
			return WriteJSON(s.path(board), elements)
		}
	}
	return WriteJSON(s.path(board), append(elements, el))
}
func (s *FileStore) DeleteElement(_ context.Context, board, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	elements, err := s.list(board)
	if err != nil {
		return err
	}
	out := elements[:0]
	for _, el := range elements {
		if el.ID != id {
			out = append(out, el)
		}
	}
	return WriteJSON(s.path(board), out)
}
func (s *FileStore) ListElements(_ context.Context, board string) ([]model.Element, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.list(board)
}
func (s *FileStore) ClearBoard(_ context.Context, board string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	err := os.Remove(s.path(board))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
