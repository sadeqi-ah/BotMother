package botsdk

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// ConfigSnapshot is one version of the bot's settings as the panel serves
// them (GET /api/v1/bots/{bot_id}/config). Fields declared with
// "format": "secret" are never included; supply those through the bot's own
// environment.
type ConfigSnapshot struct {
	Version int64           `json:"config_version"`
	Values  json.RawMessage `json:"values"`
}

// Decode unmarshals Values into v.
func (c ConfigSnapshot) Decode(v any) error {
	if len(c.Values) == 0 {
		return nil
	}
	return json.Unmarshal(c.Values, v)
}

// cacheFile is the on-disk form: the snapshot plus the panel's ETag, so the
// first pull after a restart can still be a cheap 304.
type cacheFile struct {
	ConfigSnapshot
	ETag string `json:"etag,omitempty"`
}

type configStore struct {
	mu        sync.RWMutex
	cur       ConfigSnapshot
	etag      string
	path      string
	log       *slog.Logger
	listeners []func(ConfigSnapshot)
}

// newConfigStore starts from the disk cache when it is readable, else from the
// bundled default, else from version 0 with empty values.
func newConfigStore(def *ConfigSnapshot, path string, log *slog.Logger) *configStore {
	s := &configStore{path: path, log: log, cur: ConfigSnapshot{Values: json.RawMessage("{}")}}
	if def != nil {
		s.cur = *def
	}
	if path != "" {
		if data, err := os.ReadFile(path); err == nil {
			var cached cacheFile
			if json.Unmarshal(data, &cached) == nil && cached.Version >= s.cur.Version {
				s.cur, s.etag = cached.ConfigSnapshot, cached.ETag
			}
		} else if !errors.Is(err, os.ErrNotExist) {
			log.Warn("botsdk: config cache unreadable", "path", path, "err", err)
		}
	}
	return s
}

func (s *configStore) get() ConfigSnapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.cur
}

func (s *configStore) getETag() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.etag
}

// set stores a newer snapshot, writes the cache and notifies listeners. It
// reports whether anything changed.
func (s *configStore) set(c ConfigSnapshot, etag string) bool {
	s.mu.Lock()
	if c.Version == s.cur.Version && string(c.Values) == string(s.cur.Values) {
		s.etag = etag
		s.mu.Unlock()
		return false
	}
	s.cur, s.etag = c, etag
	listeners := append([]func(ConfigSnapshot){}, s.listeners...)
	s.mu.Unlock()

	if s.path != "" {
		if err := writeFileAtomic(s.path, cacheFile{c, etag}); err != nil {
			s.log.Warn("botsdk: config cache write failed", "path", s.path, "err", err)
		}
	}
	for _, fn := range listeners {
		fn(c)
	}
	return true
}

// writeFileAtomic writes via a temp file and rename, so a crash never leaves a
// half-written cache behind.
func writeFileAtomic(path string, c cacheFile) error {
	data, err := json.Marshal(c)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".botsdk-config-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// Config returns the current settings: the last pulled snapshot, else the
// disk cache, else Options.DefaultConfig. Read it at the start of each unit
// of work rather than holding on to it.
func (b *Bot) Config() ConfigSnapshot { return b.cfg.get() }

// OnConfig registers fn to run (on the polling goroutine) whenever a new
// snapshot is applied. Register before RunConfig.
func (b *Bot) OnConfig(fn func(ConfigSnapshot)) {
	b.cfg.mu.Lock()
	b.cfg.listeners = append(b.cfg.listeners, fn)
	b.cfg.mu.Unlock()
}

// PullConfig fetches the settings once with If-None-Match. It reports whether
// a new snapshot was applied; a 304 is (false, nil).
func (b *Bot) PullConfig(ctx context.Context) (bool, error) {
	h := http.Header{}
	if etag := b.cfg.getETag(); etag != "" {
		h.Set("If-None-Match", etag)
	}
	status, respHeader, body, err := b.do(ctx, http.MethodGet, "/api/v1/bots/"+b.opts.BotID+"/config", nil, h)
	if err != nil {
		return false, err
	}
	switch status {
	case http.StatusNotModified:
		return false, nil
	case http.StatusOK:
		var c ConfigSnapshot
		if err := json.Unmarshal(body, &c); err != nil {
			return false, fmt.Errorf("botsdk: decode config: %w", err)
		}
		if len(c.Values) == 0 {
			c.Values = json.RawMessage("{}")
		}
		return b.cfg.set(c, respHeader.Get("ETag")), nil
	default:
		return false, panelError(status, body)
	}
}

// RunConfig pulls the settings now and then every ConfigPollEvery until ctx
// ends. Failures are logged and the last good snapshot stays in effect.
func (b *Bot) RunConfig(ctx context.Context) {
	pull := func() {
		changed, err := b.PullConfig(ctx)
		switch {
		case err != nil && ctx.Err() == nil:
			b.opts.Logger.Warn("botsdk: config pull failed", "err", err)
		case changed:
			b.opts.Logger.Info("botsdk: config applied", "version", b.cfg.get().Version)
		}
	}
	pull()
	t := time.NewTicker(b.opts.ConfigPollEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			pull()
		}
	}
}
