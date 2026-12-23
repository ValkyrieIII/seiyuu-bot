package handler

import (
	"errors"
	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"seiyuu/admin-api/internal/auth"
	"seiyuu/admin-api/internal/config"
	"seiyuu/admin-api/internal/model"
	"strings"
)

func Bootstrap(db *gorm.DB, c config.Config) error {
	// 显式选择所有模型列，缺少迁移时启动失败。
	for _, m := range []any{&model.AdminUser{}, &model.Image{}, &model.VoiceActor{}, &model.Alias{}, &model.RequestLog{}} {
		if e := db.Session(&gorm.Session{QueryFields: true}).Limit(0).Find(m).Error; e != nil {
			return e
		}
	}
	var n int64
	if e := db.Model(&model.AdminUser{}).Where("role = ? AND is_active = ?", "admin", true).Count(&n).Error; e != nil || n > 0 {
		return e
	}
	if c.Password == "" {
		if c.Env == "production" {
			return errors.New("ADMIN_PASSWORD required to bootstrap admin")
		}
		return nil
	}
	h, e := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
	if e != nil {
		return e
	}
	var existing model.AdminUser
	err := db.Where("username = ?", c.Username).First(&existing).Error
	if err == nil {
		if existing.Role != "admin" {
			return errors.New("bootstrap username exists with non-admin role")
		}
		return db.Model(&existing).Updates(map[string]any{"password_hash": string(h), "is_active": true}).Error
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	return db.Create(&model.AdminUser{Username: c.Username, PasswordHash: string(h), Role: "admin", IsActive: true}).Error
}
func (a api) login(c *gin.Context) {
	var in struct {
		Username string `binding:"required,max=64"`
		Password string `binding:"required"`
	}
	if !bind(c, &in) {
		return
	}
	var u model.AdminUser
	e := a.query(c).Where("username = ?", in.Username).First(&u).Error
	if e != gorm.ErrRecordNotFound && !check(c, e) {
		return
	}
	if !u.IsActive || len(in.Password) > 72 || bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(in.Password)) != nil {
		fail(c, 401, "invalid credentials")
		return
	}
	t, e := a.sessions.Issue(c, u)
	if check(c, e) {
		ok(c, gin.H{"token": t, "user": u})
	}
}
func hash(c *gin.Context, p string) string {
	if len(p) < 8 || len(p) > 72 {
		fail(c, 400, "password must be 8-72 bytes")
		return ""
	}
	b, e := bcrypt.GenerateFromPassword([]byte(p), bcrypt.DefaultCost)
	if !check(c, e) {
		return ""
	}
	return string(b)
}
func (a api) changePassword(c *gin.Context) {
	var in struct {
		Old string `json:"old_password" binding:"required"`
		New string `json:"new_password" binding:"required"`
	}
	if !bind(c, &in) {
		return
	}
	u := auth.User(c)
	if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(in.Old)) != nil {
		fail(c, 403, "wrong password")
		return
	}
	h := hash(c, in.New)
	if h == "" {
		return
	}
	res := a.query(c).Model(&u).Where("password_hash = ?", u.PasswordHash).Update("password_hash", h)
	if !check(c, res.Error) {
		return
	}
	if res.RowsAffected == 0 {
		fail(c, 409, "password changed")
		return
	}
	a.sessions.SetCookie(c, "", -1)
	ok(c, true)
}
func (a api) users(c *gin.Context) {
	var users []model.AdminUser
	if check(c, a.query(c).Order("id").Find(&users).Error) {
		ok(c, users)
	}
}

type userInput struct {
	Nickname *string `binding:"omitempty,max=128"`
	Role     string  `binding:"omitempty,oneof=admin trusted contributor"`
	Active   *bool   `json:"is_active"`
	Password string
}

func (a api) createUser(c *gin.Context) {
	var in struct {
		userInput
		Username string `binding:"required,max=64"`
	}
	if !bind(c, &in) {
		return
	}
	u := model.AdminUser{Username: strings.TrimSpace(in.Username), Role: in.Role, IsActive: true}
	if u.Username == "" {
		fail(c, 400, "invalid username")
		return
	}
	if u.Role == "" {
		u.Role = "contributor"
	}
	if in.Nickname != nil {
		u.Nickname = *in.Nickname
	}
	if in.Active != nil {
		u.IsActive = *in.Active
	}
	u.PasswordHash = hash(c, in.Password)
	if u.PasswordHash != "" && check(c, a.query(c).Create(&u).Error) {
		ok(c, u)
	}
}

var errLastAdmin = errors.New("cannot disable or demote the last active admin")

func (a api) patchUser(c *gin.Context) {
	var in userInput
	if !bind(c, &in) {
		return
	}
	m := map[string]any{}
	if in.Nickname != nil {
		m["nickname"] = *in.Nickname
	}
	if in.Role != "" {
		m["role"] = in.Role
	}
	if in.Active != nil {
		m["is_active"] = *in.Active
	}
	if in.Password != "" {
		h := hash(c, in.Password)
		if h == "" {
			return
		}
		m["password_hash"] = h
	}
	id := param(c, "id")
	if id == 0 {
		return
	}
	if len(m) == 0 {
		fail(c, 400, "empty update")
		return
	}
	var u model.AdminUser
	// 串行检查和更新，避免两个管理员同时操作时互相计入剩余人数。
	err := withNamedLock(a.query(c), "admin-api.active-admins", func(conn *gorm.DB) error {
		return conn.Transaction(func(tx *gorm.DB) error {
			if err := tx.First(&u, id).Error; err != nil {
				return err
			}
			demote := in.Role != "" && in.Role != "admin"
			disable := in.Active != nil && !*in.Active
			if u.IsActive && u.Role == "admin" && (demote || disable) {
				var n int64
				if err := tx.Model(&model.AdminUser{}).Where("role=? AND is_active=? AND id<>?", "admin", true, id).Count(&n).Error; err != nil {
					return err
				}
				if n == 0 {
					return errLastAdmin
				}
			}
			return tx.Model(&u).Updates(m).Error
		})
	})
	if errors.Is(err, errLastAdmin) {
		fail(c, 409, err.Error())
		return
	}
	if check(c, err) {
		ok(c, u)
	}
}
