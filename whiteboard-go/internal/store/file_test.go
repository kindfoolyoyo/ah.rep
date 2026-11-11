package store

import (
	"context"
	"os"
	"testing"

	"whiteboard/internal/model"
)

func TestFileStoreRestartAndDeduplication(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	s := &FileStore{Dir: dir}
	el := model.Element{ID: "stroke-1", Type: "stroke"}
	for i := 0; i < 2; i++ {
		if err := s.UpsertElement(ctx, "../lesson", el); err != nil {
			t.Fatal(err)
		}
	}
	restarted := &FileStore{Dir: dir}
	got, err := restarted.ListElements(ctx, "../lesson")
	if err != nil || len(got) != 1 || got[0].ID != el.ID {
		t.Fatalf("restart: %v %v", got, err)
	}
	other, err := restarted.ListElements(ctx, "other")
	if err != nil || len(other) != 0 {
		t.Fatalf("room isolation: %v %v", other, err)
	}
	el.X = .4
	if err := restarted.UpsertElement(ctx, "../lesson", el); err != nil {
		t.Fatal(err)
	}
	got, err = (&FileStore{Dir: dir}).ListElements(ctx, "../lesson")
	if err != nil || len(got) != 1 || got[0].X != .4 {
		t.Fatal("updated position lost")
	}
	if err := restarted.DeleteElement(ctx, "../lesson", el.ID); err != nil {
		t.Fatal(err)
	}
	got, err = (&FileStore{Dir: dir}).ListElements(ctx, "../lesson")
	if err != nil || len(got) != 0 {
		t.Fatal("deleted element returned after restart")
	}
	if err := os.WriteFile(s.path("../lesson"), []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := s.UpsertElement(ctx, "../lesson", el); err == nil {
		t.Fatal("corrupt board overwritten")
	}
	data, _ := os.ReadFile(s.path("../lesson"))
	if string(data) != "broken" {
		t.Fatal("original damaged data must be preserved")
	}
}
