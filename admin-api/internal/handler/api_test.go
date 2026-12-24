package handler

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"net/http"
	"net/http/httptest"
	"seiyuu/admin-api/internal/auth"
	"seiyuu/admin-api/internal/config"
	"seiyuu/admin-api/internal/model"
	"strings"
	"testing"
	"time"
)

type objects struct {
	sizes   map[string]int64
	down    bool
	deletes []string
}

func (o *objects) PresignPut(_ context.Context, k, _ string, _ int64) (string, error) {
	return "https://upload.invalid/" + k, nil
}
func (o *objects) HeadObject(_ context.Context, k string) (int64, error) {
	if n, ok := o.sizes[k]; ok {
		return n, nil
	}
	return 0, errors.New("missing")
}
func (o *objects) DeleteObject(_ context.Context, k string) error {
	o.deletes = append(o.deletes, k)
	if o.down {
		return errors.New("offline")
	}
	delete(o.sizes, k)
	return nil
}
func (o *objects) Check(context.Context) error {
	if o.down {
		return errors.New("offline")
	}
	return nil
}

type suite struct {
	t        *testing.T
	db       *gorm.DB
	r        http.Handler
	o        *objects
	password string
	tokens   map[string]string
	cookie   *http.Cookie
}
type body = map[string]any

func (s *suite) call(role, method, path string, in any, want int) any {
	s.t.Helper()
	b, e := json.Marshal(in)
	if e != nil {
		s.t.Fatal(e)
	}
	if path != "/health" {
		path = "/admin/api" + path
	}
	req := httptest.NewRequest(method, path, bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	if role == "cookie" {
		req.AddCookie(s.cookie)
	} else if role != "" {
		req.Header.Set("Authorization", "Bearer "+s.tokens[role])
	}
	w := httptest.NewRecorder()
	s.r.ServeHTTP(w, req)
	if w.Code != want {
		s.t.Fatalf("%s %s as %s got %d want %d: %s", method, path, role, w.Code, want, w.Body)
	}
	for _, v := range w.Result().Cookies() {
		if v.Name == auth.Cookie {
			s.cookie = v
		}
	}
	var out body
	if json.Unmarshal(w.Body.Bytes(), &out) != nil || strings.Contains(w.Body.String(), "password_hash") {
		s.t.Fatal("bad response")
	}
	if want == 200 && out["status"] != "ok" || want != 200 && (out["status"] != "error" || out["detail"] == nil) {
		s.t.Fatal("invalid envelope")
	}
	return out["data"]
}
func setup(t *testing.T) *suite {
	gin.SetMode(gin.TestMode)
	db, e := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if e != nil {
		t.Fatal(e)
	}
	pool, _ := db.DB()
	pool.SetMaxOpenConns(1)
	t.Cleanup(func() { pool.Close() })
	if e = db.AutoMigrate(&model.AdminUser{}, &model.VoiceActor{}, &model.Alias{}, &model.Image{}, &model.RequestLog{}); e != nil {
		t.Fatal(e)
	}
	cfg := config.Config{Username: "admin", Env: "production", TTL: time.Hour, Secret: rand.Text() + rand.Text(), PublicURL: "https://cdn.invalid"}
	if Bootstrap(db, cfg) == nil {
		t.Fatal("accepted missing password")
	}
	cfg.Password = rand.Text()
	for range 2 {
		if e = Bootstrap(db, cfg); e != nil {
			t.Fatal(e)
		}
	}
	o := &objects{sizes: map[string]int64{}}
	s := &suite{t, db, New(db, o, cfg), o, cfg.Password, map[string]string{}, nil}
	for _, role := range []string{"admin", "trusted", "contributor"} {
		in := body{"username": role, "password": s.password, "role": role}
		if role != "admin" {
			s.call("admin", "POST", "/users", in, 200)
		}
		s.tokens[role] = s.call("", "POST", "/auth/login", in, 200).(body)["token"].(string)
	}
	s.call("trusted", "POST", "/voice-actors", body{"name": "Actor"}, 200)
	return s
}
func TestAuthRolesAndCRUD(t *testing.T) {
	s := setup(t)
	s.call("", "GET", "/health", nil, 200)
	s.call("", "GET", "/auth/me", nil, 401)
	if !s.cookie.HttpOnly || s.call("cookie", "GET", "/auth/me", nil, 200).(body)["role"] != "contributor" {
		t.Fatal("cookie")
	}
	s.call("", "POST", "/auth/logout", nil, 200)
	if s.cookie.MaxAge >= 0 {
		t.Fatal("logout")
	}
	s.call("trusted", "GET", "/users", nil, 403)
	s.call("admin", "GET", "/users", nil, 200)
	s.call("contributor", "POST", "/voice-actors", nil, 403)
	s.call("trusted", "PATCH", "/voice-actors/1", body{"description": "test"}, 200)
	s.call("contributor", "GET", "/voice-actors", nil, 200)
	s.call("trusted", "POST", "/aliases", body{"alias_name": "alias", "target_voice_actor_id": 1}, 200)
	if s.call("contributor", "GET", "/aliases", nil, 200).([]any)[0].(body)["target_voice_actor_name"] != "Actor" {
		t.Fatal("alias")
	}
	s.call("trusted", "DELETE", "/aliases/1", nil, 200)
	s.call("admin", "PATCH", "/users/2", body{"role": "contributor"}, 200)
	s.call("trusted", "POST", "/aliases", nil, 403)
	s.call("admin", "PATCH", "/users/3", body{"is_active": false}, 200)
	s.call("contributor", "GET", "/auth/me", nil, 401)
	s.call("admin", "POST", "/auth/change-password", body{"old_password": s.password, "new_password": rand.Text()}, 200)
	s.call("admin", "GET", "/auth/me", nil, 401)
}
func TestLimitsAndValidation(t *testing.T) {
	s := setup(t)
	for range 2 {
		s.call("", "POST", "/auth/login", nil, 400)
	}
	s.call("", "POST", "/auth/login", nil, 429)
	for _, in := range []body{
		{"content_type": "image/svg+xml", "voice_actor_id": 1, "size_bytes": 1},
		{"content_type": "image/png", "voice_actor_id": 1, "size_bytes": maxBytes + 1},
		{"content_type": "image/png", "voice_actor_id": 1, "size_bytes": 1, "file_hash": "x"},
	} {
		s.call("admin", "POST", "/images/presign", in, 400)
	}
	for range 17 {
		s.call("admin", "POST", "/images/presign", nil, 400)
	}
	s.call("admin", "POST", "/images/presign", nil, 429)
	s.call("trusted", "POST", "/images/presign", nil, 400)
}
func (s *suite) count(want int) {
	s.t.Helper()
	var v model.VoiceActor
	if e := s.db.First(&v, 1).Error; e != nil || v.ImageCount != want {
		s.t.Fatal(e, v.ImageCount, want)
	}
}
func TestUploadReviewDelete(t *testing.T) {
	s := setup(t)
	for i, role := range []string{"contributor", "admin", "trusted"} {
		in := body{"voice_actor_id": 1, "size_bytes": 123, "content_type": "image/png", "with_thumb": true, "thumb_size_bytes": 12, "file_hash": fmt.Sprintf("%064x", i+10)}
		p := s.call(role, "POST", "/images/presign", in, 200).(body)
		k, thumb := p["storage_key"].(string), p["thumb_key"].(string)
		in["storage_key"] = k
		in["thumb_key"] = thumb
		s.call(role, "POST", "/images/confirm", in, 400)
		s.o.sizes[k] = maxBytes + 1
		s.o.sizes[thumb] = 12
		s.call(role, "POST", "/images/confirm", in, 400)
		s.o.sizes[k] = 123
		if i == 0 {
			s.call("admin", "POST", "/images/confirm", in, 400)
		}
		v := s.call(role, "POST", "/images/confirm", in, 200).(body)
		s.call(role, "POST", "/images/confirm", in, 409)
		s.call(role, "POST", "/images/presign", in, 409)
		if i > 0 {
			if v["status"] != "active" {
				t.Fatal(v)
			}
			s.count(i)
			continue
		}
		if v["status"] != "pending" || s.call(role, "GET", "/overview", nil, 200).(body)["pending_image_total"] != float64(1) {
			t.Fatal(v)
		}
		s.count(0)
		s.call(role, "PATCH", "/images/1", nil, 403)
		for _, status := range []string{"active", "rejected", "active"} {
			s.call("trusted", "PATCH", "/images/1", body{"status": status}, 200)
			if status == "active" {
				s.count(1)
			} else {
				s.count(0)
			}
		}
		list := s.call(role, "GET", "/images?status=active&is_active=true&voice_actor_id=1&search=Actor&page=1&page_size=2", nil, 200).(body)
		item := list["items"].([]any)[0].(body)
		if item["url"] != "https://cdn.invalid/"+k || item["thumb_url"] != "https://cdn.invalid/"+thumb {
			t.Fatal(item)
		}
		s.call("trusted", "DELETE", "/images/1", nil, 403)
		s.call("admin", "DELETE", "/images/1", nil, 200)
		s.count(0)
		if len(s.o.sizes) != 0 || s.call(role, "GET", "/images", nil, 200).(body)["total"] != float64(0) {
			t.Fatal("delete failed")
		}
	}
}
func TestObservability(t *testing.T) {
	s := setup(t)
	id := int64(1)
	for i, d := range []int{0, 0, 2, 10, 40} {
		ms := i * 100
		row := model.RequestLog{Status: "success", UserID: 1, VoiceActorID: &id, ResponseTimeMS: &ms, CreatedAt: time.Now().UTC().AddDate(0, 0, -d)}
		if i == 1 {
			row.Status = "error"
			row.ErrorCode = "test"
		}
		if e := s.db.Create(&row).Error; e != nil {
			t.Fatal(e)
		}
	}
	if v := s.call("trusted", "GET", "/overview", nil, 200).(body); v["success_rate_24h"] != float64(50) {
		t.Fatal(v)
	}
	for key, n := range map[string]int{"24h": 2, "7d": 3, "30d": 4} {
		v := s.call("contributor", "GET", "/metrics?range="+key, nil, 200).(body)
		p := v["duration_ms"].(body)
		if v["total_requests"] != float64(n) || p["p50"] != float64((n-1)*50) || p["p95"] != float64((n-1)*95) || p["p99"] != float64((n-1)*99) {
			t.Fatal(v)
		}
	}
	s.call("admin", "GET", "/metrics?range=all", nil, 400)
	s.call("admin", "GET", "/readiness", nil, 200)
	s.call("", "GET", "/system", nil, 401)
	if sys := s.call("contributor", "GET", "/system", nil, 200).(body); sys["runtime"] == nil || sys["dependencies"] == nil {
		t.Fatal(sys)
	}
	s.o.down = true
	s.call("admin", "GET", "/readiness", nil, 503)
}

func TestImageActorUnion(t *testing.T) {
	s := setup(t)
	for _, name := range []string{"Second", "Third"} {
		s.call("admin", "POST", "/voice-actors", body{"name": name}, 200)
	}
	for i, actor := range []int64{1, 2, 3, 1} {
		img := model.Image{VoiceActorID: actor, Filename: fmt.Sprint(i), Status: "active"}
		if err := s.db.Create(&img).Error; err != nil {
			t.Fatal(err)
		}
	}
	const path = "/images?voice_actor_id=1&voice_actor_id=2&voice_actor_id=1&status=active&page_size=1"
	for i, want := range []float64{4, 2, 1} {
		page := s.call("admin", "GET", fmt.Sprintf("%s&page=%d", path, i+1), nil, 200).(body)
		items := page["items"].([]any)
		if page["total"] != float64(3) || len(items) != 1 || items[0].(body)["id"] != want {
			t.Fatalf("unexpected page: %v", page)
		}
	}
	s.call("admin", "GET", "/images?voice_actor_id=1&voice_actor_id=0", nil, 400)
}

func TestLoginRateLimitTrustedProxies(t *testing.T) {
	s := setup(t)
	postLogin := func(handler http.Handler, remoteAddr, xff string) int {
		t.Helper()
		req := httptest.NewRequest("POST", "/admin/api/auth/login", bytes.NewReader([]byte(`{}`)))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = remoteAddr
		if xff != "" {
			req.Header.Set("X-Forwarded-For", xff)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		return w.Code
	}

	// Default setup has no trusted proxies: X-Forwarded-For is ignored.
	untrusted := New(s.db, s.o, config.Config{Username: "admin", TTL: time.Hour, Secret: rand.Text() + rand.Text(), PublicURL: "https://cdn.invalid"})
	for range 5 {
		if code := postLogin(untrusted, "172.18.0.10:1234", "203.0.113.1"); code != 400 {
			t.Fatalf("got %d want 400", code)
		}
	}
	if code := postLogin(untrusted, "172.18.0.10:1234", "203.0.113.2"); code != 429 {
		t.Fatalf("expected untrusted XFF to be ignored, got %d want 429", code)
	}

	// Trusted proxy setup: different real client IPs get separate buckets.
	trusted := New(s.db, s.o, config.Config{Username: "admin", TTL: time.Hour, Secret: rand.Text() + rand.Text(), PublicURL: "https://cdn.invalid", TrustedProxies: []string{"172.18.0.10/32"}})
	for range 5 {
		if code := postLogin(trusted, "172.18.0.10:1234", "203.0.113.1"); code != 400 {
			t.Fatalf("got %d want 400", code)
		}
	}
	if code := postLogin(trusted, "172.18.0.10:1234", "203.0.113.1"); code != 429 {
		t.Fatalf("expected client A to be rate limited, got %d want 429", code)
	}
	if code := postLogin(trusted, "172.18.0.10:1234", "203.0.113.2"); code != 400 {
		t.Fatalf("expected client B to have a separate bucket, got %d want 400", code)
	}

	// Requests from an untrusted remote IP cannot spoof X-Forwarded-For.
	for range 5 {
		if code := postLogin(trusted, "198.51.100.5:1234", "203.0.113.10"); code != 400 {
			t.Fatalf("got %d want 400", code)
		}
	}
	if code := postLogin(trusted, "198.51.100.5:1234", "203.0.113.11"); code != 429 {
		t.Fatalf("expected spoofed XFF from untrusted IP to be ignored, got %d want 429", code)
	}
}
