package model

import "time"

type VoiceActor struct {
	ID          int64     `json:"id"`
	Name        string    `json:"name" gorm:"uniqueIndex"`
	Description string    `json:"description"`
	ImageCount  int       `json:"image_count"`
	IsActive    bool      `json:"is_active"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}
type Alias struct {
	ID                 int64     `json:"id"`
	AliasName          string    `json:"alias_name"`
	TargetVoiceActorID int64     `json:"target_voice_actor_id"`
	IsGlobal           bool      `json:"is_global"`
	UserID             *int64    `json:"user_id"`
	Description        string    `json:"description"`
	Priority           int       `json:"priority"`
	IsActive           bool      `json:"is_active"`
	CreatedBy          *int64    `json:"created_by"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}
type Image struct {
	ID           int64     `json:"id"`
	VoiceActorID int64     `json:"voice_actor_id"`
	Filename     string    `json:"filename" gorm:"uniqueIndex"`
	FilePath     string    `json:"file_path"`
	StorageKey   string    `json:"storage_key"`
	ThumbKey     string    `json:"thumb_key"`
	SizeKB       int64     `json:"size_kb"`
	FileHash     string    `json:"file_hash"`
	IsActive     bool      `json:"is_active"`
	Status       string    `json:"status"`
	UploadedBy   *int64    `json:"uploaded_by"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}
type RequestLog struct {
	ID             int64     `json:"id"`
	UserID         int64     `json:"user_id"`
	GroupID        *int64    `json:"group_id"`
	Command        string    `json:"command"`
	VoiceActorID   *int64    `json:"voice_actor_id"`
	ImageID        *int64    `json:"image_id"`
	Status         string    `json:"status"`
	ResponseTimeMS *int      `json:"response_time_ms"`
	ErrorMessage   string    `json:"-"`
	ErrorCode      string    `json:"error_code"`
	CreatedAt      time.Time `json:"created_at"`
}
type AdminUser struct {
	ID           int64     `json:"id"`
	Username     string    `json:"username" gorm:"uniqueIndex"`
	PasswordHash string    `json:"-"`
	Nickname     string    `json:"nickname"`
	Role         string    `json:"role"`
	IsActive     bool      `json:"is_active"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}
