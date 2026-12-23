package config

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port, Env, DBHost, DBPort, DBName, DBUser, DBPassword, Secret, Username, Password string
	TTL                                                                               time.Duration
	Secure                                                                            bool
	Endpoint, Bucket, AccessKey, SecretKey, PublicURL, Region                         string
}

func value(k, d string) string {
	if s := os.Getenv(k); s != "" {
		return s
	}
	return d
}
func Load() (Config, error) {
	get := os.Getenv
	c := Config{Port: value("PORT", "8000"), Env: value("APP_ENV", "development"), DBHost: value("DB_HOST", "localhost"), DBPort: value("DB_PORT", "3306"), DBName: get("DB_NAME"), DBUser: get("DB_USER"), DBPassword: get("DB_PASSWORD"), Secret: get("JWT_SECRET"), Username: value("ADMIN_USERNAME", "admin"), Password: get("ADMIN_PASSWORD"), Endpoint: get("R2_ENDPOINT"), Bucket: get("R2_BUCKET"), AccessKey: get("R2_ACCESS_KEY_ID"), SecretKey: get("R2_SECRET_ACCESS_KEY"), PublicURL: strings.TrimRight(get("R2_PUBLIC_BASE_URL"), "/"), Region: value("R2_REGION", "auto")}
	hours, err := strconv.Atoi(value("JWT_TTL_HOURS", "24"))
	if err != nil || hours < 1 || hours > 8760 {
		return c, errors.New("invalid JWT_TTL_HOURS")
	}
	c.TTL = time.Duration(hours) * time.Hour
	if len(c.Secret) < 32 {
		return c, errors.New("JWT_SECRET must contain at least 32 bytes")
	}
	c.Secure, err = strconv.ParseBool(value("COOKIE_SECURE", strconv.FormatBool(c.Env == "production")))
	return c, err
}
