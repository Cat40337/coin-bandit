package main

import (
	"context"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
)

func run() error {
	root, err := filepath.Abs("..")
	if err != nil {
		return err
	}
	addr := os.Getenv("COIN_SERVER_ADDR")
	if addr == "" {
		addr = "127.0.0.1:4174"
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	defer listener.Close()
	dir, err := os.MkdirTemp("", "coinbandit-solo-")
	if err != nil {
		return err
	}
	socket := filepath.Join(dir, "physics.sock")
	defer os.Remove(dir)
	defer os.Remove(socket)
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	child := exec.CommandContext(ctx, "node", "--import", "tsx", "../server/solo/service.mts", socket)
	child.Dir = filepath.Join(root, "games")
	child.Stdout = os.Stdout
	child.Stderr = os.Stderr
	if err = child.Start(); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() { done <- child.Wait(); cancel() }()
	defer func() { cancel(); <-done }()
	dial := func(ctx context.Context, _, _ string) (net.Conn, error) {
		var d net.Dialer
		return d.DialContext(ctx, "unix", socket)
	}
	for i := 0; ; i++ {
		c, e := dial(ctx, "", "")
		if e == nil {
			c.Close()
			break
		}
		if ctx.Err() != nil || i >= 200 {
			return fmt.Errorf("无法启动单人机台: %w", e)
		}
		time.Sleep(50 * time.Millisecond)
	}
	proxy := httputil.NewSingleHostReverseProxy(&url.URL{Scheme: "http", Host: "solo"})
	proxy.Transport = &http.Transport{DialContext: dial, DisableCompression: true}
	proxy.FlushInterval = -1
	mux := http.NewServeMux()
	mux.Handle("/api/solo/", proxy)
	mux.HandleFunc("GET /solo", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, filepath.Join(root, "games", "浣熊推币机-单人转盘.html"))
	})
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprintln(w, "ok") })
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() { <-ctx.Done(); server.Close() }()
	log.Printf("单人机台 http://%s/solo", addr)
	err = server.Serve(listener)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}
func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
