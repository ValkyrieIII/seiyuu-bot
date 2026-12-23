package handler

import (
	"errors"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"net/http"
	"seiyuu/admin-api/internal/auth"
	"seiyuu/admin-api/internal/config"
	"seiyuu/admin-api/internal/ratelimit"
	"seiyuu/admin-api/internal/storage"
	"strconv"
	"time"
)

type api struct {
	db       *gorm.DB
	objects  storage.ObjectStorage
	base     string
	sessions auth.Sessions
}

func New(db *gorm.DB, o storage.ObjectStorage, cfg config.Config) *gin.Engine {
	a := api{db, o, cfg.PublicURL, auth.Sessions{DB: db, Secret: []byte(cfg.Secret), TTL: cfg.TTL, Secure: cfg.Secure}}
	r := gin.New()
	_ = r.SetTrustedProxies(nil)
	r.Use(gin.CustomRecovery(func(c *gin.Context, _ any) { fail(c, 500, "internal error") }), func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 64<<10)
		c.Header("Cache-Control", "no-store")
	})
	r.NoRoute(func(c *gin.Context) { fail(c, 404, "not found") })
	r.GET("/health", func(c *gin.Context) { ok(c, true) })
	p := r.Group("/admin/api")
	p.POST("/auth/login", ratelimit.Limit((*gin.Context).ClientIP, 12*time.Second, 5), a.login)
	p.POST("/auth/logout", func(c *gin.Context) { a.sessions.SetCookie(c, "", -1); ok(c, true) })
	p.Use(a.sessions.Authenticate)
	p.GET("/auth/me", func(c *gin.Context) { ok(c, auth.User(c)) })
	p.POST("/auth/change-password", a.changePassword)
	admin := auth.RequireRole("admin")
	editor := auth.RequireRole("admin", "trusted")
	p.GET("/users", admin, a.users)
	p.POST("/users", admin, a.createUser)
	p.PATCH("/users/:id", admin, a.patchUser)
	p.GET("/voice-actors", a.actors)
	p.POST("/voice-actors", editor, a.createActor)
	p.PATCH("/voice-actors/:id", editor, a.patchActor)
	p.GET("/aliases", a.aliases)
	p.POST("/aliases", editor, a.createAlias)
	p.DELETE("/aliases/:alias_id", editor, a.deleteAlias)
	p.GET("/images", a.images)
	p.POST("/images/presign", ratelimit.Limit(func(c *gin.Context) string { return strconv.FormatInt(auth.User(c).ID, 10) }, time.Second, 20), a.presign)
	p.POST("/images/confirm", a.confirm)
	p.PATCH("/images/:id", editor, a.patchImage)
	p.DELETE("/images/:id", admin, a.deleteImage)
	p.GET("/overview", a.overview)
	p.GET("/metrics", a.metrics)
	p.GET("/readiness", a.readiness)
	p.GET("/system", a.system)
	return r
}
func (a api) query(c *gin.Context) *gorm.DB { return a.db.WithContext(c.Request.Context()) }
func ok(c *gin.Context, data any)           { c.JSON(200, gin.H{"status": "ok", "data": data}) }
func fail(c *gin.Context, code int, msg string) {
	c.AbortWithStatusJSON(code, gin.H{"status": "error", "detail": msg})
}
func check(c *gin.Context, e error) bool {
	switch {
	case e == nil:
		return true
	case errors.Is(e, gorm.ErrRecordNotFound):
		fail(c, 404, "not found")
	case errors.Is(e, gorm.ErrDuplicatedKey):
		fail(c, 409, "duplicate")
	default:
		fail(c, 500, "operation failed")
	}
	return false
}
func bind(c *gin.Context, p any) bool {
	if c.ShouldBindJSON(p) != nil {
		fail(c, 400, "invalid body")
		return false
	}
	return true
}
func param(c *gin.Context, key string) int64 {
	id, e := strconv.ParseInt(c.Param(key), 10, 64)
	if e != nil || id < 1 {
		fail(c, 400, "invalid id")
		return 0
	}
	return id
}
func (a api) patch(c *gin.Context, m any, changes map[string]any) {
	id := param(c, "id")
	if id == 0 {
		return
	}
	if len(changes) == 0 {
		fail(c, 400, "empty update")
		return
	}
	db := a.query(c)
	if check(c, db.First(m, id).Error) && check(c, db.Model(m).Updates(changes).Error) {
		ok(c, m)
	}
}
