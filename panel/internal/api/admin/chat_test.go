package admin

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
)

func TestChatReads(t *testing.T) {
	h, _, caller, bot, id := setupExtensionsTest(t, "operator")
	fc := newFakeCache()
	h.Cache = fc
	peer := map[string]string{"peer_id": "10"}
	for _, c := range []struct {
		fn    http.HandlerFunc
		query string
		code  int
		path  string
	}{
		{h.ChatConversations, "?q=ann&unread=1&limit=30&cursor=9", 200, "/v1/chat/conversations?cursor=9&limit=30&q=ann&unread=1"},
		{h.ChatConversations, "?x=1", 400, ""},
		{h.ChatConversations, "?limit=999", 400, ""},
		{h.ChatConversations, "?q=a&q=b", 400, ""},
		{h.ChatConversation, "", 200, "/v1/chat/conversations/10"},
		{h.ChatMessages, "?cursor=5", 200, "/v1/chat/conversations/10/messages?cursor=5"},
		{h.ChatMessages, "?q=x", 400, ""},
	} {
		caller.lastPath = ""
		rec := httptest.NewRecorder()
		c.fn(rec, extensionReq(http.MethodGet, "/x"+c.query, "", bot, id, peer))
		if rec.Code != c.code || caller.lastPath != c.path {
			t.Errorf("%s: got %d %q, want %d %q", c.query, rec.Code, caller.lastPath, c.code, c.path)
		}
	}
	if len(fc.store) != 0 {
		t.Error("messages must not be cached")
	}
	rec := httptest.NewRecorder()
	h.ChatMessages(rec, extensionReq(http.MethodGet, "/x", "", bot, id, map[string]string{"peer_id": "../users"}))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("path escape: got %d", rec.Code)
	}
}

func TestChatNeedsOperator(t *testing.T) {
	h, _, caller, bot, id := setupExtensionsTest(t, "viewer")
	path := map[string]string{"peer_id": "10", "file_id": "1"}
	for name, fn := range map[string]http.HandlerFunc{
		"list": h.ChatConversations, "one": h.ChatConversation, "messages": h.ChatMessages, "file": h.ChatFile,
		"send": h.ChatSend, "read": h.ChatRead, "delete": h.ChatDeleteMessages, "clear": h.ChatDeleteConversation,
	} {
		rec := httptest.NewRecorder()
		fn(rec, extensionReq(http.MethodPost, "/x", `{}`, bot, id, path))
		if rec.Code != http.StatusForbidden || caller.lastPath != "" {
			t.Errorf("%s: got %d", name, rec.Code)
		}
	}
}

func TestChatNotDeclared(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "owner", "active")
	rec := httptest.NewRecorder()
	h.ChatConversations(rec, extensionReq(http.MethodGet, "/x", "", bot, id, nil))
	if rec.Code != http.StatusNotFound {
		t.Errorf("got %d", rec.Code)
	}
}

func TestChatWrites(t *testing.T) {
	h, st, caller, bot, id := setupExtensionsTest(t, "operator")
	post := func(fn http.HandlerFunc, body string) int {
		caller.lastPath = ""
		rec := httptest.NewRecorder()
		fn(rec, extensionReq(http.MethodPost, "/x", body, bot, id, map[string]string{"peer_id": "10"}))
		return rec.Code
	}
	if code := post(h.ChatSend, `{"text":"private words","reply_to":"7"}`); code != 200 ||
		caller.lastPath != "/v1/chat/conversations/10/messages" || string(caller.lastBody) != `{"text":"private words","reply_to":"7"}` {
		t.Fatalf("send: %d %s %s", code, caller.lastPath, caller.lastBody)
	}
	if len(st.audits) != 1 || strings.Contains(string(st.audits[0].Request), "private") || st.audits[0].Target != "chat/send/10" {
		t.Errorf("audit must name the conversation and hide the text: %+v", st.audits)
	}
	if code := post(h.ChatRead, `{"up_to":"9"}`); code != 200 || len(st.audits) != 1 {
		t.Errorf("read: %d, %d audits (reading is not audited)", code, len(st.audits))
	}
	if code := post(h.ChatDeleteMessages, `{"ids":["1","2"]}`); code != 200 ||
		caller.lastPath != "/v1/chat/conversations/10/messages/delete" || !strings.Contains(string(st.audits[1].Request), `["1","2"]`) {
		t.Errorf("delete: %d %s", code, caller.lastPath)
	}
	if code := post(h.ChatDeleteConversation, `{}`); code != 200 || caller.lastPath != "/v1/chat/conversations/10/delete" {
		t.Errorf("clear: %d %s", code, caller.lastPath)
	}

	long := `{"text":"` + strings.Repeat("ب", maxChatText+1) + `"}`
	for _, c := range []struct {
		fn   http.HandlerFunc
		body string
	}{
		{h.ChatSend, `{"text":"  "}`}, {h.ChatSend, long}, {h.ChatSend, `{"text":"a","reply_to":"../x"}`},
		{h.ChatSend, `{"text":"a","parse_mode":"HTML"}`}, {h.ChatRead, `{}`},
		{h.ChatDeleteMessages, `{}`}, {h.ChatDeleteMessages, `{"ids":[]}`}, {h.ChatDeleteMessages, `{"ids":null}`},
		{h.ChatDeleteMessages, `{"ids":["a/b"]}`}, {h.ChatDeleteConversation, `{"ids":["1"]}`},
	} {
		if code := post(c.fn, c.body); code != 400 || caller.lastPath != "" {
			t.Errorf("%.40s: got %d, reached %q", c.body, code, caller.lastPath)
		}
	}
}

func TestChatFile(t *testing.T) {
	h, _, caller, bot, id := setupExtensionsTest(t, "operator")
	get := func(status int, contentType, body string) *httptest.ResponseRecorder {
		caller.file = &botclient.Stream{Status: status, ContentType: contentType, ContentLength: int64(len(body)),
			Body: io.NopCloser(strings.NewReader(body))}
		rec := httptest.NewRecorder()
		h.ChatFile(rec, extensionReq(http.MethodGet, "/x", "", bot, id, map[string]string{"file_id": "42"}))
		return rec
	}
	for in, want := range map[string]string{
		"image/jpeg": "image/jpeg", "video/mp4; codecs=avc1": "video/mp4",
		"text/html": "application/octet-stream", "image/svg+xml": "application/octet-stream", "": "application/octet-stream",
	} {
		rec := get(200, in, "<script>")
		hd := rec.Header()
		if rec.Code != 200 || rec.Body.String() != "<script>" || hd.Get("Content-Type") != want ||
			hd.Get("Content-Disposition") != "attachment" || hd.Get("X-Content-Type-Options") != "nosniff" ||
			!strings.HasPrefix(hd.Get("Content-Security-Policy"), "sandbox") {
			t.Errorf("%q: %d %v", in, rec.Code, hd)
		}
	}
	if caller.lastPath != "/v1/chat/files/42" {
		t.Errorf("path %s", caller.lastPath)
	}
	if rec := get(404, "application/json", `{"error":{"message":"file is gone"}}`); rec.Code != 502 || !strings.Contains(rec.Body.String(), "file is gone") {
		t.Errorf("bot error: %d %s", rec.Code, rec.Body)
	}
	defer func() {
		if recover() != http.ErrAbortHandler {
			t.Error("an oversized file of unknown length must abort the response")
		}
	}()
	caller.file = &botclient.Stream{Status: 200, ContentLength: -1, Body: io.NopCloser(io.LimitReader(zeros{}, maxChatFile+10))}
	h.ChatFile(httptest.NewRecorder(), extensionReq(http.MethodGet, "/x", "", bot, id, map[string]string{"file_id": "42"}))
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }
