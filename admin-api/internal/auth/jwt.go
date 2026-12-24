package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"gorm.io/gorm"
	"net/http"
	"seiyuu/admin-api/internal/model"
	"slices"
	"strconv"
	"strings"
	"time"
)

const Cookie = "seiyuu_admin_token"

type Sessions struct {
	DB     *gorm.DB
	Secret []byte
	TTL    time.Duration
	Secure bool
}

// 密码更新后旧令牌立即失效。
func (s Sessions) version(u model.AdminUser) string {
	h := hmac.New(sha256.New, s.Secret)
	h.Write([]byte(u.PasswordHash))
	return hex.EncodeToString(h.Sum(nil))
}
func (s Sessions) Issue(c *gin.Context, u model.AdminUser) (string, error) {
	claims := jwt.RegisteredClaims{Subject: strconv.FormatInt(u.ID, 10), ID: s.version(u), ExpiresAt: jwt.NewNumericDate(time.Now().Add(s.TTL))}
	token, e := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(s.Secret)
	if e == nil {
		s.SetCookie(c, token, int(s.TTL.Seconds()))
	}
	return token, e
}
func (s Sessions) SetCookie(c *gin.Context, t string, age int) {
	c.SetSameSite(http.SameSiteStrictMode)
	c.SetCookie(Cookie, t, age, "/admin/api", "", s.Secure, true)
}
func reject(c *gin.Context, code int) {
	c.AbortWithStatusJSON(code, gin.H{"status": "error", "detail": http.StatusText(code)})
}
func (s Sessions) Authenticate(c *gin.Context) {
	raw, _ := c.Cookie(Cookie)
	if h := c.GetHeader("Authorization"); h != "" {
		parts := strings.Fields(h)
		if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
			reject(c, 401)
			return
		}
		raw = parts[1]
	}
	var claims jwt.RegisteredClaims
	_, e := jwt.ParseWithClaims(raw, &claims, func(*jwt.Token) (any, error) { return s.Secret, nil }, jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired())
	id, err := strconv.ParseInt(claims.Subject, 10, 64)
	if e != nil || err != nil || id <= 0 {
		reject(c, 401)
		return
	}
	var u model.AdminUser
	e = s.DB.WithContext(c.Request.Context()).First(&u, id).Error
	if e != nil && e != gorm.ErrRecordNotFound {
		reject(c, 503)
		return
	}
	if !u.IsActive || claims.ID != s.version(u) {
		reject(c, 401)
		return
	}
	c.Set("user", u)
}
func User(c *gin.Context) model.AdminUser { return c.MustGet("user").(model.AdminUser) }
func RequireRole(roles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !slices.Contains(roles, User(c).Role) {
			reject(c, 403)
		}
	}
}
