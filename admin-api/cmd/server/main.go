package main

import (
	"context"
	"errors"
	driver "github.com/go-sql-driver/mysql"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"log"
	"net"
	"net/http"
	"os/signal"
	"seiyuu/admin-api/internal/config"
	"seiyuu/admin-api/internal/handler"
	"seiyuu/admin-api/internal/storage"
	"syscall"
	"time"
)

func main() {
	if e := run(); e != nil {
		log.Fatal(e)
	}
}
func run() error {
	c, e := config.Load()
	if e != nil {
		return e
	}
	d := driver.NewConfig()
	d.User = c.DBUser
	d.Passwd = c.DBPassword
	d.Net = "tcp"
	d.Addr = net.JoinHostPort(c.DBHost, c.DBPort)
	d.DBName = c.DBName
	d.ParseTime = true
	d.Timeout = 5 * time.Second
	d.ReadTimeout = 15 * time.Second
	d.WriteTimeout = 15 * time.Second
	d.Params = map[string]string{"time_zone": "'+00:00'"}
	db, e := gorm.Open(mysql.Open(d.FormatDSN()), &gorm.Config{TranslateError: true, Logger: logger.Default.LogMode(logger.Silent)})
	if e != nil {
		return e
	}
	pool, e := db.DB()
	if e != nil {
		return e
	}
	defer pool.Close()
	pool.SetMaxOpenConns(25)
	pool.SetConnMaxLifetime(3 * time.Minute)
	if e = handler.Bootstrap(db, c); e != nil {
		return e
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	objects, e := storage.New(ctx, c)
	if e != nil {
		return e
	}
	srv := http.Server{Addr: ":" + c.Port, Handler: handler.New(db, objects, c), ReadTimeout: 10 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second}
	done := make(chan error, 1)
	go func() { done <- srv.ListenAndServe() }()
	select {
	case e = <-done:
		if errors.Is(e, http.ErrServerClosed) {
			return nil
		}
		return e
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		return srv.Shutdown(shutdown)
	}
}
