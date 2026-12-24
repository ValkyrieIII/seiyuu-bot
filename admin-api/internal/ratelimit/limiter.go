package ratelimit

import (
	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
	"sync"
	"time"
)

type entry struct {
	bucket *rate.Limiter
	last   time.Time
}

func Limit(key func(*gin.Context) string, interval time.Duration, burst int) gin.HandlerFunc {
	var mu sync.Mutex
	entries := map[string]*entry{}
	next := time.Now().Add(time.Minute)
	return func(c *gin.Context) {
		k := key(c)
		mu.Lock()
		now := time.Now()
		if now.After(next) {
			for id, v := range entries {
				if now.Sub(v.last) > interval*time.Duration(burst) {
					delete(entries, id)
				}
			}
			next = now.Add(time.Minute)
		}
		v := entries[k]
		if v == nil {
			v = &entry{bucket: rate.NewLimiter(rate.Every(interval), burst)}
			entries[k] = v
		}
		v.last = now
		allowed := v.bucket.Allow()
		mu.Unlock()
		if !allowed {
			c.AbortWithStatusJSON(429, gin.H{"status": "error", "detail": "too many requests"})
		}
	}
}
