package store

import (
	"context"

	"whiteboard/internal/model"
)

type Store interface {
	UpsertElement(ctx context.Context, boardID string, el model.Element) error
	DeleteElement(ctx context.Context, boardID string, elementID string) error
	ListElements(ctx context.Context, boardID string) ([]model.Element, error)
	ClearBoard(ctx context.Context, boardID string) error
}
