FROM golang:1.22-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY . .
RUN go mod download
RUN CGO_ENABLED=0 go build -o /out/server ./cmd/server

FROM alpine:3.19
WORKDIR /app
COPY --from=build /out/server ./server
COPY web ./web
ENV PORT=8080
ENV STATIC_DIR=/app/web
EXPOSE 8080
ENTRYPOINT ["./server"]
