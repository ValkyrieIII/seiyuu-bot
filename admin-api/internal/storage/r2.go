package storage

import (
	"context"
	"errors"
	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	cfg "seiyuu/admin-api/internal/config"
	"time"
)

const Lifetime = 10 * time.Minute

type ObjectStorage interface {
	PresignPut(context.Context, string, string, int64) (string, error)
	HeadObject(context.Context, string) (int64, error)
	DeleteObject(context.Context, string) error
	Check(context.Context) error
}
type R2Storage struct {
	client *s3.Client
	bucket string
}

func New(ctx context.Context, c cfg.Config) (*R2Storage, error) {
	if c.Endpoint == "" || c.Bucket == "" || c.AccessKey == "" || c.SecretKey == "" || c.PublicURL == "" {
		return nil, errors.New("incomplete R2 configuration")
	}
	a, e := config.LoadDefaultConfig(ctx, config.WithRegion(c.Region), config.WithCredentialsProvider(credentials.NewStaticCredentialsProvider(c.AccessKey, c.SecretKey, "")))
	if e != nil {
		return nil, e
	}
	return &R2Storage{s3.NewFromConfig(a, func(o *s3.Options) {
		o.UsePathStyle = true
		o.BaseEndpoint = &c.Endpoint
		o.RequestChecksumCalculation = aws.RequestChecksumCalculationWhenRequired
	}), c.Bucket}, nil
}
func (r *R2Storage) PresignPut(ctx context.Context, k, mime string, size int64) (string, error) {
	in := &s3.PutObjectInput{Bucket: &r.bucket, Key: &k, ContentType: &mime, IfNoneMatch: aws.String("*")}
	if size > 0 {
		in.ContentLength = &size
	}
	p, e := s3.NewPresignClient(r.client).PresignPutObject(ctx, in, s3.WithPresignExpires(Lifetime))
	if e != nil {
		return "", e
	}
	return p.URL, nil
}
func (r *R2Storage) HeadObject(ctx context.Context, k string) (int64, error) {
	o, e := r.client.HeadObject(ctx, &s3.HeadObjectInput{Bucket: &r.bucket, Key: &k})
	if e != nil {
		return 0, e
	}
	return aws.ToInt64(o.ContentLength), nil
}
func (r *R2Storage) DeleteObject(ctx context.Context, k string) error {
	_, e := r.client.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: &r.bucket, Key: &k})
	return e
}
func (r *R2Storage) Check(ctx context.Context) error {
	_, e := r.client.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: &r.bucket})
	return e
}
