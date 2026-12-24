package handler

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"log"
	"path"
	"seiyuu/admin-api/internal/auth"
	"seiyuu/admin-api/internal/model"
	"seiyuu/admin-api/internal/storage"
	"strconv"
	"strings"
)

const maxBytes = 5 << 20

var extensions = map[string]string{"image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "video/mp4": "mp4"}

func (a api) images(c *gin.Context) {
	var q struct {
		Actors []int64 `form:"voice_actor_id" binding:"omitempty,dive,gt=0"`
		Active *bool   `form:"is_active"`
		Status string  `form:"status" binding:"omitempty,oneof=active pending rejected"`
		Search string  `form:"search" binding:"max=255"`
		Page   int     `form:"page,default=1" binding:"min=1,max=10000000"`
		Size   int     `form:"page_size,default=30" binding:"min=1,max=200"`
	}
	if c.ShouldBindQuery(&q) != nil {
		fail(c, 400, "invalid filter")
		return
	}
	db := a.query(c).Model(&model.Image{}).Joins("JOIN voice_actors v ON images.voice_actor_id=v.id")
	if len(q.Actors) > 0 {
		db = db.Where("images.voice_actor_id IN ?", q.Actors)
	}
	if q.Active != nil {
		db = db.Where("images.is_active=?", *q.Active)
	}
	if q.Status != "" {
		db = db.Where("images.status=?", q.Status)
	}
	if q.Search != "" {
		s := "%" + q.Search + "%"
		db = db.Where("(images.filename LIKE ? OR v.name LIKE ?)", s, s)
	}
	var total int64
	if !check(c, db.Count(&total).Error) {
		return
	}
	var items []struct {
		model.Image
		VoiceActorName string `json:"voice_actor_name"`
		URL            string `json:"url" gorm:"-"`
		ThumbURL       string `json:"thumb_url" gorm:"-"`
	}
	if !check(c, db.Select("images.*, v.name as voice_actor_name").Order("images.id DESC").Offset((q.Page-1)*q.Size).Limit(q.Size).Scan(&items).Error) {
		return
	}
	for i := range items {
		v := &items[i]
		if v.StorageKey != "" {
			v.URL = a.base + "/" + strings.TrimLeft(v.StorageKey, "/")
		}
		v.ThumbURL = v.URL
		if v.ThumbKey != "" {
			v.ThumbURL = a.base + "/" + strings.TrimLeft(v.ThumbKey, "/")
		}
	}
	ok(c, gin.H{"page": q.Page, "page_size": q.Size, "total": total, "items": items})
}

// 将上传者和声优绑定到对象键，防止用其他用户的对象完成确认。
func (a api) key(uid, actor int64, nonce string) string {
	h := hmac.New(sha256.New, a.sessions.Secret)
	fmt.Fprintf(h, "upload/%d/%d/%s", uid, actor, nonce)
	return fmt.Sprintf("images/%d/%s-%x", actor, nonce, h.Sum(nil)[:16])
}
func thumb(k string) string { return "thumbs/" + strings.TrimPrefix(k, "images/") + ".webp" }
func duplicate(db *gorm.DB, hash string) error {
	if hash == "" {
		return nil
	}
	var n int64
	if e := db.Model(&model.Image{}).Where("file_hash=?", strings.ToLower(hash)).Count(&n).Error; e != nil {
		return e
	}
	if n != 0 {
		return gorm.ErrDuplicatedKey
	}
	return nil
}
func isValidSHA256(s string) bool {
	if len(s) != 64 {
		return false
	}
	b, err := hex.DecodeString(s)
	return err == nil && len(b) == sha256.Size
}

func (a api) presign(c *gin.Context) {
	var in struct {
		Actor     int64  `json:"voice_actor_id" binding:"gt=0"`
		MIME      string `json:"content_type"`
		Size      int64  `json:"size_bytes" binding:"min=1,max=5242880"`
		Hash      string `json:"file_hash"`
		ThumbSize int64  `json:"thumb_size_bytes" binding:"min=0,max=5242880"`
		WithThumb bool   `json:"with_thumb"`
	}
	if !bind(c, &in) {
		return
	}
	if in.WithThumb && in.ThumbSize == 0 {
		fail(c, 400, "thumb_size_bytes required")
		return
	}
	if in.Hash != "" && !isValidSHA256(in.Hash) {
		fail(c, 400, "invalid file_hash")
		return
	}
	ext := extensions[in.MIME]
	if ext == "" {
		fail(c, 400, "unsupported content type")
		return
	}
	db := a.query(c)
	if !check(c, db.First(&model.VoiceActor{}, in.Actor).Error) || !check(c, duplicate(db, in.Hash)) {
		return
	}
	k := a.key(auth.User(c).ID, in.Actor, rand.Text()) + "." + ext
	ctx := c.Request.Context()
	url, e := a.objects.PresignPut(ctx, k, in.MIME, in.Size)
	if !check(c, e) {
		return
	}
	var tk, tu string
	thumbHeaders := gin.H{}
	if in.ThumbSize > 0 {
		thumbHeaders = gin.H{"Content-Type": "image/webp", "Content-Length": strconv.FormatInt(in.ThumbSize, 10), "If-None-Match": "*"}
		tk = thumb(k)
		tu, e = a.objects.PresignPut(ctx, tk, "image/webp", in.ThumbSize)
		if !check(c, e) {
			return
		}
	}
	ok(c, gin.H{"upload_url": url, "storage_key": k, "thumb_key": tk, "thumb_upload_url": tu, "expires_in": int(storage.Lifetime.Seconds()), "headers": gin.H{"Content-Type": in.MIME, "If-None-Match": "*"}, "thumb_headers": thumbHeaders})
}
func (a api) validKey(uid, actor int64, k string) bool {
	nonce, _, found := strings.Cut(path.Base(k), "-")
	if !found || len(nonce) < 20 {
		return false
	}
	base := a.key(uid, actor, nonce)
	for _, ext := range extensions {
		if k == base+"."+ext {
			return true
		}
	}
	return false
}
func (a api) confirm(c *gin.Context) {
	var in struct {
		Actor int64  `json:"voice_actor_id" binding:"gt=0"`
		Hash  string `json:"file_hash"`
		Key   string `json:"storage_key" binding:"required"`
		Thumb string `json:"thumb_key"`
	}
	if !bind(c, &in) {
		return
	}
	if !isValidSHA256(in.Hash) {
		fail(c, 400, "invalid file_hash")
		return
	}
	u := auth.User(c)
	db := a.query(c)
	in.Hash = strings.ToLower(in.Hash)
	if !check(c, duplicate(db, in.Hash)) {
		return
	}
	if !a.validKey(u.ID, in.Actor, in.Key) || in.Thumb != "" && in.Thumb != thumb(in.Key) {
		fail(c, 400, "invalid upload key")
		return
	}
	img := model.Image{StorageKey: in.Key, ThumbKey: in.Thumb, FilePath: in.Key, Filename: path.Base(in.Key), FileHash: in.Hash, VoiceActorID: in.Actor, UploadedBy: &u.ID, Status: "pending"}
	if u.Role == "trusted" || u.Role == "admin" {
		img.Status = "active"
		img.IsActive = true
	}
	unlock := lockStorageKey(in.Key)
	defer unlock()
	for _, k := range []string{in.Key, in.Thumb} {
		if k == "" {
			continue
		}
		n, e := a.objects.HeadObject(c.Request.Context(), k)
		if e != nil || n < 1 || n > maxBytes {
			fail(c, 400, "missing object or invalid size")
			return
		}
		if k == in.Key {
			img.SizeKB = (n + 1023) / 1024
		}
	}
	e := withNamedLock(db, in.Hash, func(conn *gorm.DB) error {
		return mutate(conn, in.Actor, func(tx *gorm.DB) error {
			if err := duplicate(tx, in.Hash); err != nil {
				return err
			}
			return tx.Create(&img).Error
		})
	})
	if check(c, e) {
		ok(c, img)
	}
}

// 先锁定声优，再修改图片。同一声优的并发审核按顺序重算计数。
func mutate(db *gorm.DB, actor int64, fn func(*gorm.DB) error) error {
	return db.Transaction(func(tx *gorm.DB) error {
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&model.VoiceActor{}, actor).Error; e != nil {
			return e
		}
		if e := fn(tx); e != nil {
			return e
		}
		var n int64
		if e := tx.Model(&model.Image{}).Where("voice_actor_id=? AND is_active=? AND status='active'", actor, true).Count(&n).Error; e != nil {
			return e
		}
		return tx.Model(&model.VoiceActor{}).Where("id=?", actor).Update("image_count", n).Error
	})
}
func (a api) edit(c *gin.Context, fn func(*gorm.DB, *model.Image) error) *model.Image {
	id := param(c, "id")
	if id == 0 {
		return nil
	}
	var img model.Image
	db := a.query(c)
	if !check(c, db.First(&img, id).Error) {
		return nil
	}
	e := mutate(db, img.VoiceActorID, func(tx *gorm.DB) error {
		if e := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&img, id).Error; e != nil {
			return e
		}
		return fn(tx, &img)
	})
	if check(c, e) {
		return &img
	}
	return nil
}
func (a api) patchImage(c *gin.Context) {
	var in struct {
		Active *bool  `json:"is_active"`
		Status string `binding:"omitempty,oneof=active pending rejected"`
	}
	if !bind(c, &in) {
		return
	}
	if in.Active == nil && in.Status == "" {
		fail(c, 400, "empty update")
		return
	}
	img := a.edit(c, func(tx *gorm.DB, i *model.Image) error {
		if in.Status != "" {
			i.Status = in.Status
			i.IsActive = in.Status == "active"
		}
		if in.Active != nil {
			i.IsActive = *in.Active && i.Status == "active"
		}
		return tx.Model(i).Updates(map[string]any{"status": i.Status, "is_active": i.IsActive}).Error
	})

	if img != nil {
		ok(c, img)
	}
}
func (a api) deleteImage(c *gin.Context) {
	id := param(c, "id")
	if id == 0 {
		return
	}
	var target model.Image
	if !check(c, a.query(c).First(&target, id).Error) {
		return
	}
	unlock := lockStorageKey(target.StorageKey)
	defer unlock()
	img := a.edit(c, func(tx *gorm.DB, i *model.Image) error { return tx.Delete(i).Error })
	if img == nil {
		return
	}
	// 事务已提交且仍持有同一 storage_key 互斥锁，防止并发 confirm 复活即将删除的对象。
	for _, k := range []string{img.ThumbKey, img.StorageKey} {
		if k == "" {
			continue
		}
		if err := a.objects.DeleteObject(c.Request.Context(), k); err != nil {
			log.Printf("delete image %d object %q: %v", img.ID, k, err)
		}
	}
	ok(c, img)
}
