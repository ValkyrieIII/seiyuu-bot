package handler

import (
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"seiyuu/admin-api/internal/model"
)

func (a api) actors(c *gin.Context) {
	var v []model.VoiceActor
	if check(c, a.query(c).Order("name").Find(&v).Error) {
		ok(c, v)
	}
}
func (a api) createActor(c *gin.Context) {
	var in struct {
		Name        string `binding:"required,max=255"`
		Description string `binding:"max=2000"`
	}
	if !bind(c, &in) {
		return
	}
	v := model.VoiceActor{Name: strings.TrimSpace(in.Name), Description: in.Description, IsActive: true}
	if v.Name == "" {
		fail(c, 400, "empty name")
		return
	}
	if check(c, a.query(c).Create(&v).Error) {
		a.notifyBotCacheInvalidate()
		ok(c, v)
	}
}
func (a api) patchActor(c *gin.Context) {
	var in struct {
		Description *string `binding:"omitempty,max=2000"`
		Active      *bool   `json:"is_active"`
	}
	if !bind(c, &in) {
		return
	}
	m := map[string]any{}
	if in.Description != nil {
		m["description"] = *in.Description
	}
	if in.Active != nil {
		m["is_active"] = *in.Active
	}
	if a.patch(c, &model.VoiceActor{}, m) {
		a.notifyBotCacheInvalidate()
	}
}
func (a api) aliases(c *gin.Context) {
	var v []struct {
		model.Alias
		TargetVoiceActorName string `json:"target_voice_actor_name"`
	}
	if check(c, a.query(c).Table("aliases").Select("aliases.*, v.name as target_voice_actor_name").Joins("JOIN voice_actors v ON v.id=aliases.target_voice_actor_id").Order("aliases.id").Scan(&v).Error) {
		ok(c, v)
	}
}
func (a api) createAlias(c *gin.Context) {
	var in struct {
		Name        string `json:"alias_name" binding:"required,max=255"`
		Actor       int64  `json:"target_voice_actor_id" binding:"gt=0"`
		Priority    int
		Description string `binding:"max=2000"`
	}
	if !bind(c, &in) {
		return
	}
	v := model.Alias{AliasName: strings.TrimSpace(in.Name), TargetVoiceActorID: in.Actor, Priority: in.Priority, Description: in.Description, IsGlobal: true, IsActive: true}
	if v.AliasName == "" {
		fail(c, 400, "empty alias")
		return
	}
	db := a.query(c)
	if !check(c, db.First(&model.VoiceActor{}, in.Actor).Error) {
		return
	}

	// MySQL 排序规则可能将不同的 Go 字符串视为相同别名，所有全局创建共用一把锁。
	err := withNamedLock(db, "admin-api.global-aliases", func(conn *gorm.DB) error {
		return conn.Transaction(func(tx *gorm.DB) error {
			if err := checkGlobalAlias(tx, v.AliasName); err != nil {
				return err
			}
			return tx.Create(&v).Error
		})
	})
	if check(c, err) {
		a.notifyBotCacheInvalidate()
		ok(c, v)
	}
}

func checkGlobalAlias(tx *gorm.DB, name string) error {
	globals := tx.Model(&model.Alias{}).Where("is_global=?", true)
	if tx.Dialector.Name() == "mysql" {
		// 由列的排序规则处理大小写和重音等价关系。
		var n int64
		if err := globals.Where("TRIM(alias_name) = ?", strings.TrimSpace(name)).Count(&n).Error; err != nil {
			return err
		}
		if n > 0 {
			return gorm.ErrDuplicatedKey
		}
		return nil
	}

	// SQLite 内置 LOWER 只支持 ASCII，两侧均在 Go 中规范化。
	normalize := func(s string) string { return strings.ToLower(strings.TrimSpace(s)) }
	key := normalize(name)
	rows, err := globals.Select("alias_name").Rows()
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var existing string
		if err := rows.Scan(&existing); err != nil {
			return err
		}
		if normalize(existing) == key {
			return gorm.ErrDuplicatedKey
		}
	}
	return rows.Err()
}

func (a api) deleteAlias(c *gin.Context) {
	id := param(c, "alias_id")
	if id == 0 {
		return
	}
	r := a.query(c).Delete(&model.Alias{}, id)
	if !check(c, r.Error) {
		return
	}
	if r.RowsAffected == 0 {
		check(c, gorm.ErrRecordNotFound)
		return
	}
	a.notifyBotCacheInvalidate()
	ok(c, true)
}
