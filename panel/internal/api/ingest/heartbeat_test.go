package ingest

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

type fakeHeartbeats struct{ nodes map[string]bool }

func (f *fakeHeartbeats) UpsertHeartbeat(_ context.Context, a sqlc.UpsertHeartbeatParams) error {
	f.nodes[a.NodeID] = true
	return nil
}

func (f *fakeHeartbeats) RetireNode(_ context.Context, a sqlc.RetireNodeParams) error {
	delete(f.nodes, a.NodeID)
	return nil
}
func (f *fakeHeartbeats) TouchBotLastSeen(context.Context, uuid.UUID) error { return nil }

func TestRetiredHeartbeatForgetsTheNode(t *testing.T) {
	st := &fakeHeartbeats{nodes: map[string]bool{}}
	post := func(body string) int {
		r := httptest.NewRequest("POST", "/", strings.NewReader(body))
		r = r.WithContext(ContextWithBot(r.Context(), sqlc.Bot{ID: uuid.New(), Status: "active"}))
		w := httptest.NewRecorder()
		(&HeartbeatHandler{Store: st}).Handle(w, r)
		return w.Code
	}
	if c := post(`{"node_id":"n1"}`); c != 200 || !st.nodes["n1"] {
		t.Fatalf("heartbeat: %d %v", c, st.nodes)
	}
	if c := post(`{"node_id":"n1","retired":true}`); c != 200 || st.nodes["n1"] {
		t.Fatalf("retire: %d %v", c, st.nodes)
	}
	if c := post(`{"retired":true}`); c != 400 {
		t.Fatalf("retire without a node: %d", c)
	}
}
