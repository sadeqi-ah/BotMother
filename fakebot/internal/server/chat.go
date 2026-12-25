package server

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
)

// chatStore is an in-memory botsdk.ChatStore with seeded conversations. A sent
// message is answered a few seconds later, so a panel can watch a reply arrive.
type chatStore struct {
	mu    sync.Mutex
	seq   int
	chats []*fakeChat // latest activity first
	reply time.Duration
}

type fakeChat struct {
	id, name, username string
	read               int
	messages           []botsdk.ChatMessage // oldest first
}

func newChatStore() *chatStore {
	s := &chatStore{reply: 4 * time.Second}
	now := time.Now()
	for i, name := range []string{"Sara Ahmadi", "علی رضایی", "Tom", "Mina K", "Reza"} {
		c := &fakeChat{id: strconv.Itoa(10_000_000 + i), name: name, username: fmt.Sprintf("user_%d", i)}
		s.chats = append(s.chats, c)
		at := now.Add(-time.Duration(i*7+1) * time.Hour)
		add := func(from, kind, text string, file *botsdk.ChatFile) {
			at = at.Add(time.Minute)
			s.add(c, botsdk.ChatMessage{From: from, Kind: kind, Text: text, File: file, At: at})
		}
		add("user", "text", "/start", nil)
		add("bot", "text", "Welcome! Send a link to download it.", nil)
		add("user", "text", "سلام، دانلودم کامل نشد", nil)
		if i == 0 {
			for n := range 60 {
				add("user", "text", fmt.Sprintf("Line %d", n+1), nil)
			}
			add("user", "photo", "This is the error", &botsdk.ChatFile{ID: "photo", Name: "photo.png", Mime: "image/png", Size: 900})
			add("user", "document", "", &botsdk.ChatFile{ID: "page", Name: "report.html", Mime: "text/html", Size: 40})
			add("user", "video", "", &botsdk.ChatFile{Name: "big.mp4", Mime: "video/mp4", Size: 90_000_000, Duration: 312})
			add("user", "sticker", "👍", nil)
		}
	}
	return s
}

func (s *chatStore) add(c *fakeChat, m botsdk.ChatMessage) botsdk.ChatMessage {
	s.seq++
	m.ID = strconv.Itoa(s.seq)
	c.messages = append(c.messages, m)
	return m
}

func (s *chatStore) find(id string) (*fakeChat, error) {
	for _, c := range s.chats {
		if c.id == id {
			return c, nil
		}
	}
	return nil, botsdk.ErrNotFound
}

func (c *fakeChat) view() botsdk.Conversation {
	v := botsdk.Conversation{ID: c.id, Name: c.name, Username: c.username}
	for _, m := range c.messages {
		n, _ := strconv.Atoi(m.ID)
		if m.From == "user" && n > c.read {
			v.Unread++
		}
		v.Last = &botsdk.ChatLast{From: m.From, Kind: m.Kind, Text: m.Text, At: m.At}
	}
	return v
}

func (s *chatStore) Conversations(_ context.Context, q botsdk.ChatQuery) ([]botsdk.Conversation, string, int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var all []botsdk.Conversation
	unread := 0
	for _, c := range s.chats {
		v := c.view()
		if v.Unread > 0 {
			unread++
		}
		text := strings.ToLower(c.name + " " + c.username + " " + c.id)
		if v.Last != nil && (!q.UnreadOnly || v.Unread > 0) && strings.Contains(text, strings.ToLower(q.Search)) {
			all = append(all, v)
		}
	}
	from := min(botsdk.ParseChatCursor(q.Cursor), len(all))
	to := min(from+q.Limit, len(all))
	return all[from:to], botsdk.ChatCursor(to, len(all)), unread, nil
}

func (s *chatStore) Conversation(_ context.Context, id string) (botsdk.Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.find(id)
	if err != nil {
		return botsdk.Conversation{}, err
	}
	return c.view(), nil
}

// Messages pages by id rather than offset, so messages arriving between two
// pages shift nothing.
func (s *chatStore) Messages(_ context.Context, id string, limit int, cursor string) ([]botsdk.ChatMessage, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.find(id)
	if err != nil {
		return nil, "", err
	}
	before := botsdk.ParseChatCursor(cursor)
	var page []botsdk.ChatMessage
	for _, m := range slices.Backward(c.messages) {
		if n, _ := strconv.Atoi(m.ID); before > 0 && n >= before {
			continue
		}
		if len(page) == limit {
			return page, page[limit-1].ID, nil
		}
		page = append(page, m)
	}
	return page, "", nil
}

func (s *chatStore) Send(_ context.Context, id, text, replyTo string) (botsdk.ChatMessage, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.find(id)
	if err != nil {
		return botsdk.ChatMessage{}, err
	}
	m := botsdk.ChatMessage{From: "operator", Kind: "text", Text: text, At: time.Now()}
	if replyTo != "" {
		i := slices.IndexFunc(c.messages, func(m botsdk.ChatMessage) bool { return m.ID == replyTo })
		if i < 0 {
			return m, fmt.Errorf("%w: the quoted message is gone", botsdk.ErrRefused)
		}
		q := c.messages[i]
		m.ReplyTo = &botsdk.ChatQuote{ID: q.ID, From: q.From, Kind: q.Kind, Text: q.Text}
	}
	m = s.add(c, m)
	s.chats = append([]*fakeChat{c}, slices.DeleteFunc(s.chats, func(x *fakeChat) bool { return x == c })...)
	time.AfterFunc(s.reply, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.add(c, botsdk.ChatMessage{From: "user", Kind: "text", Text: "Got it: " + text, At: time.Now(),
			ReplyTo: &botsdk.ChatQuote{ID: m.ID, From: m.From, Kind: m.Kind, Text: m.Text}})
	})
	return m, nil
}

func (s *chatStore) MarkRead(_ context.Context, id, upTo string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.find(id)
	if err == nil {
		c.read = max(c.read, botsdk.ParseChatCursor(upTo))
	}
	return err
}

func (s *chatStore) DeleteMessages(_ context.Context, id string, ids []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.find(id)
	if err == nil {
		c.messages = slices.DeleteFunc(c.messages, func(m botsdk.ChatMessage) bool { return slices.Contains(ids, m.ID) })
	}
	return err
}

func (s *chatStore) DeleteConversation(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, err := s.find(id)
	if err == nil {
		c.messages = nil
	}
	return err
}

func (s *chatStore) File(_ context.Context, id string) (string, io.ReadCloser, error) {
	switch id {
	case "photo":
		img := image.NewRGBA(image.Rect(0, 0, 480, 320))
		for y := range 320 {
			for x := range 480 {
				img.Set(x, y, color.RGBA{uint8(x / 2), uint8(y / 2), 180, 255})
			}
		}
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return "", nil, err
		}
		return "image/png", io.NopCloser(&buf), nil
	case "page":
		return "text/html", io.NopCloser(strings.NewReader("<script>alert(document.domain)</script>")), nil
	}
	return "", nil, botsdk.ErrNotFound
}
