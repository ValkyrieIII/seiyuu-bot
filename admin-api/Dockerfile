FROM golang:1.25-alpine AS build
ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=${GOPROXY}
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -o /server ./cmd/server

FROM alpine:3.21
RUN apk add --no-cache ca-certificates && adduser -D -H adminapi
COPY --from=build /server /usr/local/bin/server
USER adminapi
EXPOSE 8000
ENTRYPOINT ["/usr/local/bin/server"]
