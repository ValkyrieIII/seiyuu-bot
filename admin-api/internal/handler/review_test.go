package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"seiyuu/admin-api/internal/config"
	"seiyuu/admin-api/internal/model"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestDeleteFailures(t *testing.T) {
	s := setup(t)
	in := body{"voice_actor_id": 1, "content_type": "image/png", "size_bytes": 42, "thumb_size_bytes": 12, "file_hash": strings.Repeat("a", 64)}
	p := s.call("admin", "POST", "/images/presign", in, 200).(body)
	k, tk := p["storage_key"].(string), p["thumb_key"].(string)
	in["storage_key"], in["thumb_key"] = k, tk
	s.o.sizes[k], s.o.sizes[tk] = 42, 12
	s.call("admin", "POST", "/images/confirm", in, 200)
	if err := s.db.Exec("CREATE TRIGGER fail_count BEFORE UPDATE OF image_count ON voice_actors BEGIN SELECT RAISE(ABORT, 'count failed'); END").Error; err != nil {
		t.Fatal(err)
	}
	s.call("admin", "DELETE", "/images/1", nil, 500)
	s.count(1)
	if len(s.o.deletes) != 0 {
		t.Fatal(s.o.deletes)
	}
	if err := s.db.Exec("DROP TRIGGER fail_count").Error; err != nil {
		t.Fatal(err)
	}
	s.o.down = true
	s.call("admin", "DELETE", "/images/1", nil, 200)
	s.count(0)
	if len(s.o.deletes) != 2 || s.o.deletes[0] == s.o.deletes[1] {
		t.Fatal(s.o.deletes)
	}
	if s.call("admin", "GET", "/images", nil, 200).(body)["total"] != float64(0) {
		t.Fatal("image still present")
	}
}

func TestThumbnailAndHashValidation(t *testing.T) {
	s := setup(t)
	in := body{"voice_actor_id": 1, "content_type": "image/png", "size_bytes": 42, "with_thumb": true}
	presign := func(code int) any { return s.call("admin", "POST", "/images/presign", in, code) }
	presign(400)
	for _, n := range []int{0, -1, maxBytes + 1} {
		in["thumb_size_bytes"] = n
		presign(400)
	}
	delete(in, "with_thumb")
	for _, n := range []int{1, maxBytes} {
		in["thumb_size_bytes"] = n
		p := presign(200).(body)
		h := p["thumb_headers"].(body)
		if p["thumb_key"] == "" || h["Content-Length"] != fmt.Sprint(n) || h["Content-Type"] != "image/webp" {
			t.Fatal(p)
		}
	}
	delete(in, "thumb_size_bytes")
	for _, hash := range []string{strings.Repeat("A", 64), strings.Repeat("b", 64)} {
		in["file_hash"] = hash
		p := presign(200).(body)
		k := p["storage_key"].(string)
		in["storage_key"] = k
		s.o.sizes[k] = 42
		for _, bad := range []string{"0x" + hash[:62], "z" + hash[1:], hash[:63], hash + "0"} {
			in["file_hash"] = bad
			presign(400)
			s.call("admin", "POST", "/images/confirm", in, 400)
		}
		in["file_hash"] = hash
		s.call("admin", "POST", "/images/confirm", in, 200)
	}
}

func TestActiveAdmin(t *testing.T) {
	s := setup(t)
	disable := body{"is_active": false}
	demote := body{"role": "trusted"}
	s.call("admin", "PATCH", "/users/1", disable, 409)
	s.call("admin", "PATCH", "/users/1", demote, 409)
	s.call("admin", "PATCH", "/users/2", body{"role": "admin"}, 200)
	s.call("admin", "PATCH", "/users/2", disable, 200)
	s.call("admin", "PATCH", "/users/1", demote, 409)
	s.call("admin", "PATCH", "/users/2", body{"is_active": true}, 200)
	s.call("admin", "PATCH", "/users/1", demote, 200)
	s.call("admin", "GET", "/users", nil, 403)
	if err := s.db.Model(&model.AdminUser{}).Where("id=?", 2).Update("is_active", false).Error; err != nil {
		t.Fatal(err)
	}
	if err := Bootstrap(s.db, config.Config{Username: "recovery", Password: s.password}); err != nil {
		t.Fatal(err)
	}
	if err := s.db.Where("username=? AND role=? AND is_active=?", "recovery", "admin", true).First(&model.AdminUser{}).Error; err != nil {
		t.Fatal(err)
	}
}

func TestDuplicateUnicodeGlobalAlias(t *testing.T) {
	s := setup(t)
	create := func(name string, want int) {
		t.Helper()
		s.call("admin", "POST", "/aliases", body{"alias_name": name, "target_voice_actor_id": 1}, want)
	}
	create("Älias", 200)
	create("Älias", 409)
	create("\u3000äLIAS\u3000", 409)
	var aliases []model.Alias
	if err := s.db.Find(&aliases).Error; err != nil || len(aliases) != 1 || aliases[0].AliasName != "Älias" {
		t.Fatal(err, aliases)
	}
}

func TestConcurrentGlobalAlias(t *testing.T) {
	t.Run("ASCII", func(t *testing.T) { checkConcurrentAlias(t, []string{" Alias ", "alias", "ALIAS"}) })
	t.Run("Unicode", func(t *testing.T) { checkConcurrentAlias(t, []string{" Älias ", "Älias", "ÄLIAS", "älias"}) })
}

func checkConcurrentAlias(t *testing.T, names []string) {
	s := setup(t)
	var wg sync.WaitGroup
	start := make(chan struct{})
	codes := make(chan int, 12)
	for i := range cap(codes) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			name := names[i%len(names)]
			req := httptest.NewRequest("POST", "/admin/api/aliases", strings.NewReader(fmt.Sprintf(`{"alias_name":%q,"target_voice_actor_id":1}`, name)))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+s.tokens["admin"])
			w := httptest.NewRecorder()
			<-start
			s.r.ServeHTTP(w, req)
			codes <- w.Code
		}()
	}
	close(start)
	wg.Wait()
	close(codes)
	successes := 0
	for code := range codes {
		switch code {
		case 200:
			successes++
		case 409:
		default:
			t.Errorf("unexpected status %d", code)
		}
	}
	var n int64
	if err := s.db.Model(&model.Alias{}).Count(&n).Error; err != nil || n != 1 || successes != 1 {
		t.Fatal(err, n, successes)
	}
}

func TestBootstrapDisabledAdminRecovery(t *testing.T) {
	s := setup(t)
	if err := s.db.Model(&model.AdminUser{}).Where("username = ?", "admin").Update("is_active", false).Error; err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{Env: "production", Username: "admin", Password: "new-secret-password"}
	if err := Bootstrap(s.db, cfg); err != nil {
		t.Fatalf("expected disabled admin recovery to succeed, got %v", err)
	}
	var recovered model.AdminUser
	if err := s.db.Where("username = ?", "admin").First(&recovered).Error; err != nil || !recovered.IsActive {
		t.Fatalf("expected admin to be re-enabled, err=%v active=%v", err, recovered.IsActive)
	}
	s.call("guest", "POST", "/auth/login", body{"username": "admin", "password": "new-secret-password"}, 200)

	// 同名非管理员账号不应被静默提权
	if err := s.db.Model(&model.AdminUser{}).Where("username = ?", "admin").Update("is_active", false).Error; err != nil {
		t.Fatal(err)
	}
	if err := Bootstrap(s.db, config.Config{Env: "production", Username: "contributor", Password: "new-secret-password"}); err == nil {
		t.Fatal("expected error when bootstrap username belongs to non-admin")
	}
}

type blockingDeleteStorage struct {
	*objects
	deleteStarted chan struct{}
	unblockDelete chan struct{}
}

func (b *blockingDeleteStorage) DeleteObject(ctx context.Context, key string) error {
	select {
	case <-b.deleteStarted:
	default:
		close(b.deleteStarted)
	}
	<-b.unblockDelete
	return b.objects.DeleteObject(ctx, key)
}

func TestDeleteAndConfirmStorageLock(t *testing.T) {
	s := setup(t)
	bs := &blockingDeleteStorage{
		objects:       s.o,
		deleteStarted: make(chan struct{}),
		unblockDelete: make(chan struct{}),
	}
	r := New(s.db, bs, config.Config{Secret: "test-secret", TTL: time.Hour})
	// Login against r so token matches r's JWT secret
	loginReq := httptest.NewRequest("POST", "/admin/api/auth/login", strings.NewReader(fmt.Sprintf(`{"username":"admin","password":%q}`, s.password)))
	loginReq.Header.Set("Content-Type", "application/json")
	lw := httptest.NewRecorder()
	r.ServeHTTP(lw, loginReq)
	if lw.Code != 200 {
		t.Fatalf("login failed: %d %s", lw.Code, lw.Body.String())
	}
	s.r = r
	var loginOut struct {
		Data struct {
			Token string `json:"token"`
		} `json:"data"`
	}
	if err := json.Unmarshal(lw.Body.Bytes(), &loginOut); err != nil {
		t.Fatal(err)
	}
	token := loginOut.Data.Token
	s.tokens["admin"] = token

	hash := strings.Repeat("a", 64)
	in := body{"voice_actor_id": 1, "content_type": "image/webp", "size_bytes": 1024, "file_hash": hash}
	p := s.call("admin", "POST", "/images/presign", in, 200).(body)
	key := p["storage_key"].(string)
	s.o.sizes[key] = 1024
	in["storage_key"] = key
	created := s.call("admin", "POST", "/images/confirm", in, 200).(body)
	imgID := int(created["id"].(float64))

	delDone := make(chan int, 1)
	go func() {
		req := httptest.NewRequest("DELETE", fmt.Sprintf("/admin/api/images/%d", imgID), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		delDone <- w.Code
	}()

	<-bs.deleteStarted
	confirmDone := make(chan int, 1)
	go func() {
		payload := fmt.Sprintf(`{"voice_actor_id":1,"storage_key":%q,"file_hash":%q}`, key, hash)
		req := httptest.NewRequest("POST", "/admin/api/images/confirm", strings.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		confirmDone <- w.Code
	}()

	close(bs.unblockDelete)
	if code := <-delDone; code != 200 {
		t.Fatalf("expected delete 200, got %d", code)
	}
	if code := <-confirmDone; code != 400 {
		t.Fatalf("expected confirm after delete to fail 400 (missing object), got %d", code)
	}
	var count int64
	if err := s.db.Model(&model.Image{}).Count(&count).Error; err != nil || count != 0 {
		t.Fatalf("expected 0 images remaining, got count=%d err=%v", count, err)
	}
}
