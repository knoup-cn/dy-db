package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/knoup-cn/dockyard/pkg/plugin"
)

func fixture(t *testing.T) Connection {
	t.Helper()
	path := filepath.Join(t.TempDir(), "test.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("CREATE TABLE items (id INTEGER, name TEXT); INSERT INTO items VALUES (1, '中文')"); err != nil {
		t.Fatal(err)
	}
	return Connection{Name: "test", Type: "sqlite", Path: path}
}
func TestSQLite(t *testing.T) {
	c := fixture(t)
	ctx := context.Background()
	if _, err := operate(ctx, Operation{Connection: c}, true); err != nil {
		t.Fatal(err)
	}
	r, err := operate(ctx, Operation{Connection: c, Query: "SELECT * FROM items"}, false)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(r)
	if !strings.Contains(string(b), "中文") {
		t.Fatal(string(b))
	}
	if _, err = operate(ctx, Operation{Connection: c, Query: "INSERT INTO items VALUES (?, ?)", Args: []any{2, "second"}, Mode: "exec"}, false); err != nil {
		t.Fatal(err)
	}
	r, err = operate(ctx, Operation{Connection: c, Query: "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<600) SELECT x FROM n"}, false)
	if err != nil {
		t.Fatal(err)
	}
	if !r.(map[string]any)["truncated"].(bool) {
		t.Fatal("missing row cap")
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err = operate(cancelled, Operation{Connection: c}, true); err == nil {
		t.Fatal("expected cancellation")
	}
}
func TestStore(t *testing.T) {
	dir := t.TempDir()
	s := newConnectionStore(dir)
	c := fixture(t)
	c, err := saveConnection(s, c)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = findConnection(s, c.ID); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(dir, "connections.json"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "password") {
		t.Fatal("password stored")
	}
	list, err := newConnectionStore(dir).List()
	if err != nil || len(list) != 1 {
		t.Fatal(list, err)
	}
	if err = removeConnection(s, c.ID); err != nil {
		t.Fatal(err)
	}
}

func TestStoreConcurrentUpdates(t *testing.T) {
	dir := t.TempDir()
	s := newConnectionStore(dir)
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := saveConnection(s, Connection{Name: "db", Type: "sqlite", Path: "/tmp/test.db"}); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	items, err := newConnectionStore(dir).List()
	if err != nil || len(items) != 16 {
		t.Fatalf("%v %d", err, len(items))
	}
	info, err := os.Stat(filepath.Join(dir, "connections.json"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("permissions = %o, want 600", info.Mode().Perm())
	}
}
func TestInvalid(t *testing.T) {
	for _, c := range []Connection{{Name: "x", Type: "unknown"}, {Name: "x", Type: "sqlite", Path: "relative"}, {Name: "x", Type: "redis", Host: "localhost", Database: "-1"}, {Name: "x", Type: "mysql", Host: "localhost", Port: 70000}} {
		if validate(&c) == nil {
			t.Fatal(c)
		}
	}
	if plugin.DecodeParams(json.RawMessage("[]"), &Connection{}) == nil {
		t.Fatal("array accepted")
	}
}
func TestRemote(t *testing.T) {
	for _, kind := range []string{"mysql", "pgsql", "redis"} {
		t.Run(kind, func(t *testing.T) {
			port := os.Getenv("DB_TEST_" + strings.ToUpper(kind))
			if port == "" {
				t.Skip("temporary service not configured")
			}
			n, err := strconv.Atoi(port)
			if err != nil {
				t.Fatal(err)
			}
			c := Connection{Name: "test", Type: kind, Host: "127.0.0.1", Port: n, User: "test", Database: "test"}
			password := "testpass"
			v := Operation{Connection: c, Password: password, Query: "SELECT 1", Args: []any{"PING"}}
			if kind == "redis" {
				v.Connection.User = ""
				v.Connection.Database = "0"
			}
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			if _, err := operate(ctx, v, true); err != nil {
				t.Fatal(err)
			}
			if _, err := operate(ctx, v, false); err != nil {
				t.Fatal(err)
			}
			v.Password = "wrong"
			if _, err := operate(ctx, v, true); err == nil {
				t.Fatal("wrong password accepted")
			}
		})
	}
}
