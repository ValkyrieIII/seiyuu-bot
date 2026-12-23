package storage

import (
	"context"
	"crypto/rand"
	"net/http"
	"net/http/httptest"
	"net/url"
	"seiyuu/admin-api/internal/config"
	"strings"
	"testing"
)

func TestR2SDK(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/bucket") || r.Header.Get("Authorization") == "" {
			t.Error("unsigned or wrong path")
		}
		w.Header().Set("Content-Length", "42")
		w.WriteHeader(200)
	}))
	defer server.Close()
	ctx := context.Background()
	s, e := New(ctx, config.Config{Endpoint: server.URL, Bucket: "bucket", AccessKey: rand.Text(), SecretKey: rand.Text(), PublicURL: server.URL, Region: "auto"})
	if e != nil {
		t.Fatal(e)
	}
	raw, e := s.PresignPut(ctx, "test.jpg", "image/jpeg", 42)
	if e != nil {
		t.Fatal(e)
	}
	u, e := url.Parse(raw)
	if e != nil {
		t.Fatal(e)
	}
	q := u.Query()
	if u.Path != "/bucket/test.jpg" || q.Get("X-Amz-Expires") != "600" || q.Get("X-Amz-Signature") == "" {
		t.Fatal("bad presign")
	}
	for _, header := range []string{"content-length", "content-type", "if-none-match"} {
		if !strings.Contains(q.Get("X-Amz-SignedHeaders"), header) {
			t.Errorf("signed headers %s", q.Get("X-Amz-SignedHeaders"))
		}
	}
	raw, e = s.PresignPut(ctx, "thumbs/test.webp", "image/webp", 12)
	if e != nil {
		t.Fatal(e)
	}
	u, e = url.Parse(raw)
	if e != nil {
		t.Fatal(e)
	}
	signed := ";" + u.Query().Get("X-Amz-SignedHeaders") + ";"
	for _, h := range []string{"content-length", "content-type"} {
		if !strings.Contains(signed, ";"+h+";") {
			t.Errorf("thumbnail missing %s in %s", h, signed)
		}
	}
	if e = s.Check(ctx); e != nil {
		t.Fatal(e)
	}
	if n, e := s.HeadObject(ctx, "test.jpg"); e != nil || n != 42 {
		t.Fatal(n, e)
	}
	if e = s.DeleteObject(ctx, "test.jpg"); e != nil {
		t.Fatal(e)
	}
}
