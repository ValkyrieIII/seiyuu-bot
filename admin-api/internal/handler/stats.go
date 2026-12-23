package handler

import (
	"context"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"math"
	"runtime"
	"seiyuu/admin-api/internal/model"
	"time"
)

var startedAt = time.Now()

func ratePercent(success, total int64) float64 {
	if total == 0 {
		return 0
	}
	return math.Round(float64(success)*10000/float64(total)) / 100
}
func (a api) overview(c *gin.Context) {
	db := a.query(c)
	out := gin.H{}
	for k, q := range map[string]string{"voice_actor_total": "voice_actors", "image_total": "images", "alias_total": "aliases", "pending_image_total": "images WHERE status='pending'"} {
		var n int64
		if !check(c, db.Raw("SELECT COUNT(*) FROM "+q).Scan(&n).Error) {
			return
		}
		out[k] = n
	}
	var logs []model.RequestLog
	var stats struct{ Total, Success int64 }
	now := time.Now().UTC()
	if !check(c, db.Raw("SELECT COUNT(*) AS total, COUNT(CASE WHEN status='success' THEN 1 END) AS success FROM request_logs WHERE created_at BETWEEN ? AND ?", now.Add(-24*time.Hour), now).Scan(&stats).Error) || !check(c, db.Order("created_at DESC").Limit(20).Find(&logs).Error) {
		return
	}
	out["recent_logs"] = logs
	out["request_24h"] = stats.Total
	out["success_rate_24h"] = ratePercent(stats.Success, stats.Total)
	ok(c, out)
}
func percentiles(sorted []int) gin.H {
	out := gin.H{}
	for k, p := range map[string]float64{"p50": .5, "p95": .95, "p99": .99} {
		if len(sorted) == 0 {
			out[k] = nil
			continue
		}
		x := float64(len(sorted)-1) * p
		lo, hi := int(x), int(math.Ceil(x))
		out[k] = int(math.RoundToEven(float64(sorted[lo]) + float64(sorted[hi]-sorted[lo])*(x-float64(lo))))
	}
	return out
}

type bucket struct {
	Bucket  string `json:"bucket"`
	Total   int64  `json:"total"`
	Success int64  `json:"success"`
}

func (a api) metrics(c *gin.Context) {
	key := c.DefaultQuery("range", "24h")
	count := map[string]int{"24h": 24, "7d": 7, "30d": 30}[key]
	if count == 0 {
		fail(c, 400, "invalid range")
		return
	}
	step := 24 * time.Hour
	if key == "24h" {
		step = time.Hour
	}
	now := time.Now().UTC()
	start := now.Truncate(step).Add(-time.Duration(count-1) * step)
	db := a.query(c)
	logs := db.Model(&model.RequestLog{}).Where("request_logs.created_at BETWEEN ? AND ?", start, now).Session(&gorm.Session{})
	var totals struct{ Total, Users, GroupsCount int64 }
	if !check(c, logs.Select("COUNT(*) AS total, COUNT(DISTINCT user_id) AS users, COUNT(DISTINCT group_id) AS groups_count").Scan(&totals).Error) {
		return
	}
	var status []struct {
		Status string
		N      int64
	}
	if !check(c, logs.Select("status, COUNT(*) AS n").Group("status").Scan(&status).Error) {
		return
	}
	dist := map[string]int64{"success": 0, "error": 0, "cooldown": 0, "notfound": 0}
	for _, row := range status {
		dist[row.Status] = row.N
	}
	var durations []int
	if !check(c, logs.Where("response_time_ms IS NOT NULL").Order("response_time_ms").Pluck("response_time_ms", &durations).Error) {
		return
	}
	series := make([]bucket, count)
	for i := range series {
		series[i].Bucket = start.Add(time.Duration(i) * step).Format("2006-01-02T15:04:05")
	}
	expr := "DATE_FORMAT(created_at, '%Y-%m-%dT"
	if db.Dialector.Name() == "sqlite" {
		expr = "strftime('%Y-%m-%dT"
	}
	if step == time.Hour {
		expr += "%H"
	} else {
		expr += "00"
	}
	expr += ":00:00'"
	if db.Dialector.Name() == "sqlite" {
		expr += ", created_at"
	}
	expr += ")"
	var rows []bucket
	if !check(c, logs.Select(expr+" AS bucket, COUNT(*) AS total, SUM(CASE WHEN status='success' THEN 1 ELSE 0 END) AS success").Group("bucket").Scan(&rows).Error) {
		return
	}
	for _, v := range rows {
		for i := range series {
			if series[i].Bucket == v.Bucket {
				series[i] = v
			}
		}
	}
	top := []map[string]any{}
	codes := []map[string]any{}
	if !check(c, logs.Joins("JOIN voice_actors v ON v.id=request_logs.voice_actor_id").Select("v.id, v.name, COUNT(*) AS requests").Group("v.id, v.name").Order("requests DESC, v.id").Limit(10).Scan(&top).Error) {
		return
	}
	if !check(c, logs.Where("error_code <> ''").Select("error_code, COUNT(*) AS count, MAX(created_at) AS last_seen_at").Group("error_code").Order("last_seen_at DESC").Limit(10).Scan(&codes).Error) {
		return
	}
	ok(c, gin.H{"range": key, "from": start, "to": now, "total_requests": totals.Total, "success_rate": ratePercent(dist["success"], totals.Total), "active_users": totals.Users, "active_groups": totals.GroupsCount, "status_distribution": dist, "duration_ms": percentiles(durations), "time_series": series, "top_voice_actors": top, "recent_error_codes": codes})
}
func (a api) readiness(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 4*time.Second)
	defer cancel()
	db, e := a.db.DB()
	dbOK := e == nil && db.PingContext(ctx) == nil
	r2OK := a.objects.Check(ctx) == nil
	data := gin.H{"db": dbOK, "r2": r2OK}
	if !dbOK || !r2OK {
		c.JSON(503, gin.H{"status": "error", "detail": "dependency unavailable", "data": data})
		return
	}
	ok(c, data)
}
func (a api) system(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 4*time.Second)
	defer cancel()
	db, e := a.db.DB()
	dbOK := e == nil && db.PingContext(ctx) == nil
	r2OK := a.objects.Check(ctx) == nil
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	const mb = 1024 * 1024
	ok(c, gin.H{
		"uptime_seconds": int64(time.Since(startedAt).Seconds()),
		"runtime": gin.H{
			"go_version": runtime.Version(),
			"os":         runtime.GOOS,
			"arch":       runtime.GOARCH,
			"num_cpu":    runtime.NumCPU(),
			"goroutines": runtime.NumGoroutine(),
			"alloc_mb":   math.Round(float64(m.Alloc)*10/mb) / 10,
			"sys_mb":     math.Round(float64(m.Sys)*10/mb) / 10,
		},
		"dependencies": gin.H{"db": dbOK, "r2": r2OK},
		"host":         hostStats(),
	})
}
