package main

import (
	"flag"
	"fmt"
	"os"
	"time"

	"whiteboard/internal/auth"
)

func main() {
	board := flag.String("board", "demo-board", "")
	user := flag.String("user", "user-1", "")
	name := flag.String("name", "Гость", "")
	role := flag.String("role", "student", "")
	ttl := flag.Duration("ttl", 2*time.Hour, "")
	flag.Parse()

	secret := os.Getenv("WHITEBOARD_SECRET")
	if secret == "" {
		fmt.Fprintln(os.Stderr, "ошибка: задайте WHITEBOARD_SECRET")
		os.Exit(1)
	}

	token, err := auth.Sign(auth.Claims{
		BoardID: *board,
		UserID:  *user,
		Name:    *name,
		Role:    *role,
		Exp:     time.Now().Add(*ttl).Unix(),
	}, []byte(secret))
	if err != nil {
		fmt.Fprintln(os.Stderr, "ошибка подписи токена:", err)
		os.Exit(1)
	}

	fmt.Println(token)
	fmt.Fprintf(os.Stderr, "\nURL виджета:\n/b/?board=%s&token=%s\n", *board, token)
}
