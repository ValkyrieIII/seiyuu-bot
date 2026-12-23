package handler

import (
	"context"
	"crypto/sha256"
	"errors"
	"sync"
	"time"

	"gorm.io/gorm"
)

// 非 MySQL 环境使用固定数量的锁，避免按用户输入无限分配。
var localLocks [256]sync.Mutex
var storageLocks [256]sync.Mutex

func lockStorageKey(key string) func() {
	index := sha256.Sum256([]byte(key))[0]
	storageLocks[index].Lock()
	return storageLocks[index].Unlock
}

// MySQL 命名锁属于连接，必须在同一连接上完成事务后再释放。
func withNamedLock(db *gorm.DB, name string, fn func(*gorm.DB) error) error {
	if db.Dialector.Name() != "mysql" {
		index := sha256.Sum256([]byte(name))[0]
		localLocks[index].Lock()
		defer localLocks[index].Unlock()
		return fn(db)
	}
	return db.Connection(func(conn *gorm.DB) error {
		var acquired int
		if e := conn.Raw("SELECT GET_LOCK(?, 5)", name).Scan(&acquired).Error; e != nil {
			return e
		}
		if acquired != 1 {
			return errors.New("named lock timeout")
		}
		defer func() {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			conn.WithContext(ctx).Exec("SELECT RELEASE_LOCK(?)", name)
		}()
		return fn(conn)
	})
}
