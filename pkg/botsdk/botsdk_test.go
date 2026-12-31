package botsdk

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

var secret = []byte("test-secret")

const schemaDoc = `{"schema_version":2,"name":"Test","version":"1.2.3","resources":[]}`

func newBot(t *testing.T, opts Options) *Bot {
	t.Helper()
	if opts.BotID == "" {
		opts.BotID = "bot_1"
	}
	if opts.Secret == nil {
		opts.Secret = secret
	}
	if opts.Schema == nil {
		opts.Schema = []byte(schemaDoc)
	}
	b, err := New(opts)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// signed builds a panel->bot request the bot should accept.
func signed(method, target string, body []byte, at time.Time) *http.Request {
	r := httptest.NewRequest(method, target, bytes.NewReader(body))
	ts := strconv.FormatInt(at.Unix(), 10)
	r.Header.Set("X-Bot-Id", "bot_1")
	r.Header.Set("X-Timestamp", ts)
	r.Header.Set("X-Signature", hmackit.Sign(secret, method, PathWithQuery(r), ts, body))
	return r
}

func serve(h http.Handler, r *http.Request) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, r)
	return rec
}

func TestSchemaFillsBotID(t *testing.T) {
	b := newBot(t, Options{})
	rec := serve(b.Handler(), httptest.NewRequest("GET", "/schema", nil))
	var doc map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	if doc["bot_id"] != "bot_1" {
		t.Errorf("bot_id = %v, want bot_1", doc["bot_id"])
	}
	if b.Health().Version != "1.2.3" {
		t.Errorf("version = %q, want schema version 1.2.3", b.Health().Version)
	}
}

func TestSchemaBotIDMismatch(t *testing.T) {
	_, err := New(Options{BotID: "bot_1", Secret: secret, Schema: []byte(`{"bot_id":"bot_2"}`)})
	if err == nil || !strings.Contains(err.Error(), "does not match") {
		t.Fatalf("err = %v, want bot_id mismatch", err)
	}
}

func TestHealthReportsStatusAndConfigVersion(t *testing.T) {
	b := newBot(t, Options{DefaultConfig: &ConfigSnapshot{Version: 4, Values: json.RawMessage(`{}`)}})
	b.SetStatus(StatusDegraded)
	var h Health
	_ = json.Unmarshal(serve(b.Handler(), httptest.NewRequest("GET", "/health", nil)).Body.Bytes(), &h)
	if h.Status != StatusDegraded || h.ConfigVersion != 4 {
		t.Errorf("health = %+v", h)
	}
}

func TestHealthChecksASignatureThatIsThere(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	b := newBot(t, Options{Now: func() time.Time { return now }})
	otherSecret := signed("GET", "/health", nil, now)
	otherSecret.Header.Set("X-Signature", hmackit.Sign([]byte("other"), "GET", "/health", otherSecret.Header.Get("X-Timestamp"), nil))
	otherBot := signed("GET", "/health", nil, now)
	otherBot.Header.Set("X-Bot-Id", "bot_2")
	noSignature := signed("GET", "/health", nil, now)
	noSignature.Header.Del("X-Signature")

	for _, c := range []struct {
		name string
		req  *http.Request
		want int
	}{
		{"plain, from a container health check", httptest.NewRequest("GET", "/health", nil), 200},
		{"signed", signed("GET", "/health", nil, now), 200},
		{"signed with another secret", otherSecret, 401},
		{"for another bot", otherBot, 401},
		{"signature left out", noSignature, 401},
		{"stale", signed("GET", "/health", nil, now.Add(-301*time.Second)), 401},
	} {
		if got := serve(b.Handler(), c.req).Code; got != c.want {
			t.Errorf("%s: status %d, want %d", c.name, got, c.want)
		}
	}
}

func TestVerify(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	b := newBot(t, Options{Now: func() time.Time { return now }})
	b.HandleFunc("GET /rows", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })

	cases := []struct {
		name string
		req  *http.Request
		want int
	}{
		{"valid", signed("GET", "/rows?limit=5", nil, now), 204},
		{"unsigned", httptest.NewRequest("GET", "/rows", nil), 401},
		{"stale", signed("GET", "/rows", nil, now.Add(-301*time.Second)), 401},
		{"future", signed("GET", "/rows", nil, now.Add(301*time.Second)), 401},
	}
	tampered := signed("GET", "/rows?limit=5", nil, now)
	tampered.URL.RawQuery = "limit=500"
	cases = append(cases, struct {
		name string
		req  *http.Request
		want int
	}{"tampered query", tampered, 401})
	wrongBot := signed("GET", "/rows", nil, now)
	wrongBot.Header.Set("X-Bot-Id", "bot_2")
	cases = append(cases, struct {
		name string
		req  *http.Request
		want int
	}{"wrong bot id", wrongBot, 401})

	for _, c := range cases {
		if got := serve(b.Handler(), c.req).Code; got != c.want {
			t.Errorf("%s: status %d, want %d", c.name, got, c.want)
		}
	}
}

func TestHandleWriteIsIdempotent(t *testing.T) {
	b := newBot(t, Options{})
	runs := 0
	b.HandleWriteFunc("POST /things", func(w http.ResponseWriter, _ *http.Request) {
		runs++
		WriteJSON(w, 200, map[string]int{"run": runs})
	})
	send := func(key string, body string) *httptest.ResponseRecorder {
		r := signed("POST", "/things", []byte(body), time.Now())
		if key != "" {
			r.Header.Set("X-Idempotency-Key", key)
		}
		return serve(b.Handler(), r)
	}

	if rec := send("", `{}`); rec.Code != 400 {
		t.Errorf("missing key: %d, want 400", rec.Code)
	}
	first := send("k1", `{"a":1}`)
	again := send("k1", `{"a":1}`)
	if runs != 1 || first.Body.String() != again.Body.String() || again.Header().Get("Idempotent-Replayed") != "true" {
		t.Errorf("replay: runs=%d first=%q again=%q", runs, first.Body, again.Body)
	}
	if rec := send("k1", `{"a":2}`); rec.Code != 422 {
		t.Errorf("reused key: %d, want 422", rec.Code)
	}
}

func TestPageAndSlice(t *testing.T) {
	items := make([]int, 7)
	for i := range items {
		items[i] = i
	}
	var got []int
	cursor := ""
	for range 10 {
		target := "/x?limit=3"
		if cursor != "" {
			target += "&cursor=" + cursor
		}
		off, lim := Page(httptest.NewRequest("GET", target, nil), 50, 100)
		page, next := Slice(items, off, lim)
		got = append(got, page...)
		if next == nil {
			break
		}
		cursor = *next
	}
	if len(got) != 7 || got[6] != 6 {
		t.Fatalf("paged %v", got)
	}
	if _, lim := Page(httptest.NewRequest("GET", "/x?limit=999&cursor=%%%", nil), 50, 100); lim != 100 {
		t.Errorf("limit not clamped: %d", lim)
	}
	if page, next := Slice(items, 99, 3); len(page) != 0 || next != nil {
		t.Errorf("past end: %v %v", page, next)
	}
}

// fakePanel records signed bot->panel calls and verifies every signature.
type fakePanel struct {
	t       *testing.T
	mu      sync.Mutex
	batches [][]map[string]any
	beats   []Node
	etag    string
	config  string
	status  int // forced status for ingest, 0 = 200
}

func (p *fakePanel) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	if !hmackit.Verify(secret, r.Header.Get("X-Signature"), r.Method, PathWithQuery(r), r.Header.Get("X-Timestamp"), body) {
		p.t.Errorf("%s %s: bad signature", r.Method, r.URL.Path)
		w.WriteHeader(401)
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	switch r.URL.Path {
	case "/api/v1/ingest/events":
		if p.status != 0 {
			w.WriteHeader(p.status)
			return
		}
		var req struct {
			Events []map[string]any `json:"events"`
		}
		_ = json.Unmarshal(body, &req)
		p.batches = append(p.batches, req.Events)
		// Reject the second event of every batch to test index mapping.
		res := IngestResult{Accepted: len(req.Events)}
		if len(req.Events) > 1 {
			res.Accepted--
			res.Rejected = 1
			res.Errors = []IngestError{{Index: 1, Code: "invalid"}}
		}
		WriteJSON(w, 200, res)
	case "/api/v1/ingest/nodes/heartbeat":
		var n Node
		_ = json.Unmarshal(body, &n)
		p.beats = append(p.beats, n)
		WriteJSON(w, 200, map[string]any{})
	case "/api/v1/bots/bot_1/config":
		if m := r.Header.Get("If-None-Match"); m != "" && m == p.etag {
			w.WriteHeader(304)
			return
		}
		w.Header().Set("ETag", p.etag)
		_, _ = io.WriteString(w, p.config)
	default:
		w.WriteHeader(404)
	}
}

func TestEmitBatchesAndMapsErrors(t *testing.T) {
	panel := &fakePanel{t: t}
	srv := httptest.NewServer(panel)
	defer srv.Close()
	b := newBot(t, Options{PanelURL: srv.URL + "/"})

	events := make([]Event, MaxBatchEvents+3)
	for i := range events {
		events[i] = Event{Type: "job.done", IdempotencyKey: "k" + strconv.Itoa(i), Payload: Payload{Title: "x"}}
	}
	// An oversized payload is rejected locally and never sent.
	events[2].Payload = map[string]string{"blob": strings.Repeat("a", MaxPayloadBytes)}

	res, err := b.Emit(context.Background(), events...)
	if err != nil {
		t.Fatal(err)
	}
	if len(panel.batches) != 2 || len(panel.batches[0]) != MaxBatchEvents {
		t.Fatalf("batches = %d (first %d), want 2 with %d first", len(panel.batches), len(panel.batches[0]), MaxBatchEvents)
	}
	if res.Rejected != 3 || res.Accepted != len(events)-3 {
		t.Errorf("result = %+v", res)
	}
	// Batch 1 entry 1 is events[1]; batch 2 entry 1 is events[502] (events[2]
	// was skipped, so batch 1 ended at events[500]).
	want := map[int]string{2: "payload_too_large", 1: "invalid", MaxBatchEvents + 2: "invalid"}
	for _, e := range res.Errors {
		if want[e.Index] != e.Code {
			t.Errorf("error %+v not expected; want %v", e, want)
		}
	}
	if _, ok := panel.batches[0][0]["occurred_at"].(string); !ok {
		t.Error("occurred_at not defaulted")
	}
}

func TestEmitDailyCap(t *testing.T) {
	srv := httptest.NewServer(&fakePanel{t: t, status: 429})
	defer srv.Close()
	b := newBot(t, Options{PanelURL: srv.URL})
	if _, err := b.Emit(context.Background(), Event{Type: "a", IdempotencyKey: "k"}); !errors.Is(err, ErrDailyCap) {
		t.Fatalf("err = %v, want ErrDailyCap", err)
	}
}

func TestHeartbeatDefaultsVersion(t *testing.T) {
	panel := &fakePanel{t: t}
	srv := httptest.NewServer(panel)
	defer srv.Close()
	b := newBot(t, Options{PanelURL: srv.URL})
	if err := b.Heartbeat(context.Background(), Node{NodeID: "n1", Role: "worker", Capacity: 4}); err != nil {
		t.Fatal(err)
	}
	if len(panel.beats) != 1 || panel.beats[0].Version != "1.2.3" {
		t.Errorf("beats = %+v", panel.beats)
	}
}

func TestDegradedCarriesProblems(t *testing.T) {
	b := newBot(t, Options{})
	b.SetStatus(StatusDegraded, "no worker online")
	if h := b.Health(); h.Status != StatusDegraded || len(h.Problems) != 1 || h.Problems[0] != "no worker online" {
		t.Fatalf("%+v", h)
	}
	b.SetStatus(StatusOK)
	if h := b.Health(); h.Status != StatusOK || h.Problems != nil {
		t.Fatalf("old problems survived: %+v", h)
	}
}

func TestNoPanel(t *testing.T) {
	b := newBot(t, Options{})
	if err := b.Heartbeat(context.Background(), Node{}); !errors.Is(err, ErrNoPanel) {
		t.Errorf("err = %v, want ErrNoPanel", err)
	}
}

func TestConfigPullCacheAndETag(t *testing.T) {
	panel := &fakePanel{t: t, etag: `W/"cfg-9"`, config: `{"config_version":9,"values":{"limit":5}}`}
	srv := httptest.NewServer(panel)
	defer srv.Close()
	cache := filepath.Join(t.TempDir(), "config.json")

	b := newBot(t, Options{
		PanelURL:        srv.URL,
		ConfigCachePath: cache,
		DefaultConfig:   &ConfigSnapshot{Version: 1, Values: json.RawMessage(`{"limit":1}`)},
	})
	if v := b.Config().Version; v != 1 {
		t.Fatalf("before pull: version %d, want bundled 1", v)
	}
	var seen []int64
	b.OnConfig(func(c ConfigSnapshot) { seen = append(seen, c.Version) })

	changed, err := b.PullConfig(context.Background())
	if err != nil || !changed {
		t.Fatalf("first pull: changed=%v err=%v", changed, err)
	}
	var vals struct{ Limit int }
	_ = b.Config().Decode(&vals)
	if b.Config().Version != 9 || vals.Limit != 5 || len(seen) != 1 {
		t.Errorf("after pull: %+v vals=%+v seen=%v", b.Config(), vals, seen)
	}

	// Unchanged: the panel's ETag is echoed back and answered with 304.
	if changed, err := b.PullConfig(context.Background()); err != nil || changed {
		t.Errorf("second pull: changed=%v err=%v, want 304", changed, err)
	}

	// A restart without the panel starts from the disk cache, ETag included.
	if _, err := os.Stat(cache); err != nil {
		t.Fatal(err)
	}
	b2 := newBot(t, Options{PanelURL: srv.URL, ConfigCachePath: cache, DefaultConfig: &ConfigSnapshot{Version: 1}})
	if b2.Config().Version != 9 {
		t.Errorf("restart: version %d, want cached 9", b2.Config().Version)
	}
	if changed, err := b2.PullConfig(context.Background()); err != nil || changed {
		t.Errorf("restart pull: changed=%v err=%v, want 304 from cached ETag", changed, err)
	}
}
