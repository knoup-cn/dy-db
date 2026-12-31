package main

import (
	"context"
	"crypto/tls"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/go-sql-driver/mysql"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/knoup-cn/dockyard/pkg/plugin"
	"github.com/redis/go-redis/v9"
	_ "modernc.org/sqlite"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Operation struct {
	ID         string     `json:"id"`
	Connection Connection `json:"connection"`
	Password   string     `json:"password"`
	Query      string     `json:"query"`
	Args       []any      `json:"args"`
	Mode       string     `json:"mode"`
}

func operate(ctx context.Context, v Operation, test bool) (any, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	c := v.Connection
	address := net.JoinHostPort(c.Host, strconv.Itoa(c.Port))
	if c.Type == "redis" {
		n, _ := strconv.Atoi(c.Database)
		opts := &redis.Options{Addr: address, Username: c.User, Password: v.Password, DB: n, DialTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second, ContextTimeoutEnabled: true, MaxRetries: -1}
		if c.TLS {
			opts.TLSConfig = &tls.Config{MinVersion: tls.VersionTLS12, ServerName: c.Host}
		}
		client := redis.NewClient(opts)
		defer client.Close()
		if test {
			err := client.Ping(ctx).Err()
			return map[string]bool{"connected": err == nil}, err
		}
		if len(v.Args) == 0 || len(v.Args) > 256 {
			return nil, plugin.InvalidParamsf("Redis 命令需要 1–256 个参数")
		}
		for _, a := range v.Args {
			if _, ok := a.(string); !ok {
				return nil, plugin.InvalidParamsf("Redis 命令参数必须是字符串")
			}
		}
		r, err := client.Do(ctx, v.Args...).Result()
		if err == redis.Nil {
			return map[string]any{"value": nil}, nil
		}
		if err != nil {
			return nil, err
		}
		b, err := json.Marshal(r)
		if err != nil {
			return nil, err
		}
		if len(b) > 2<<20 {
			return nil, fmt.Errorf("结果超过 2 MiB，请缩小查询范围")
		}
		return map[string]any{"value": r}, nil
	}
	var driver, dsn string
	switch c.Type {
	case "sqlite":
		info, err := os.Stat(c.Path)
		if err != nil {
			return nil, fmt.Errorf("读取 SQLite 文件: %w", err)
		}
		if !info.Mode().IsRegular() {
			return nil, plugin.InvalidParamsf("SQLite 路径必须为已有普通文件")
		}
		driver = "sqlite"
		u := url.URL{Scheme: "file", Path: c.Path}
		q := url.Values{"mode": {"rw"}, "_pragma": {"busy_timeout(5000)"}}
		u.RawQuery = q.Encode()
		dsn = u.String()
	case "mysql":
		driver = "mysql"
		cfg := mysql.NewConfig()
		cfg.User = c.User
		cfg.Passwd = v.Password
		cfg.Net = "tcp"
		cfg.Addr = address
		cfg.DBName = c.Database
		cfg.Timeout = 5 * time.Second
		cfg.ReadTimeout = 10 * time.Second
		cfg.WriteTimeout = 10 * time.Second
		if c.TLS {
			cfg.TLSConfig = "true"
		}
		dsn = cfg.FormatDSN()
	case "pgsql":
		driver = "pgx"
		u := url.URL{Scheme: "postgres", Host: address, Path: "/" + c.Database, User: url.UserPassword(c.User, v.Password)}
		q := url.Values{"connect_timeout": {"5"}, "sslmode": {"disable"}}
		if c.TLS {
			q.Set("sslmode", "verify-full")
		}
		u.RawQuery = q.Encode()
		dsn = u.String()
	}
	db, err := sql.Open(driver, dsn)
	if err != nil {
		return nil, err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if err = db.PingContext(ctx); err != nil {
		return nil, err
	}
	if test {
		return map[string]bool{"connected": true}, nil
	}
	if strings.TrimSpace(v.Query) == "" || len(v.Query) > 1<<20 {
		return nil, plugin.InvalidParamsf("请输入 SQL（最多 1 MiB）")
	}
	if v.Mode == "exec" {
		r, err := db.ExecContext(ctx, v.Query, v.Args...)
		if err != nil {
			return nil, err
		}
		n, err := r.RowsAffected()
		return map[string]any{"affected": n}, err
	}
	if v.Mode != "" && v.Mode != "query" {
		return nil, plugin.InvalidParamsf("mode 必须为 query 或 exec")
	}
	rows, err := db.QueryContext(ctx, v.Query, v.Args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	columns, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	data := [][]any{}
	size := 0
	truncated := false
	for rows.Next() {
		if len(data) >= 500 {
			truncated = true
			break
		}
		values := make([]any, len(columns))
		ptrs := make([]any, len(columns))
		for i := range values {
			ptrs[i] = &values[i]
		}
		if err = rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		for i, x := range values {
			if b, ok := x.([]byte); ok {
				values[i] = string(b)
			}
		}
		b, err := json.Marshal(values)
		if err != nil {
			return nil, err
		}
		size += len(b)
		if size > 2<<20 {
			truncated = true
			break
		}
		data = append(data, values)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	return map[string]any{"columns": columns, "rows": data, "truncated": truncated}, nil
}
