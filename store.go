package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/knoup-cn/dockyard/pkg/plugin"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

type Connection struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Type     string `json:"type"`
	Host     string `json:"host"`
	Port     int    `json:"port"`
	User     string `json:"user"`
	Database string `json:"database"`
	Path     string `json:"path"`
	TLS      bool   `json:"tls"`
}
type Store struct {
	dir string
	mu  sync.Mutex
}

func (s *Store) read() ([]Connection, error) {
	if s.dir == "" {
		return nil, fmt.Errorf("宿主未设置 DOCKYARD_PLUGIN_DATA_DIR")
	}
	b, err := os.ReadFile(filepath.Join(s.dir, "connections.json"))
	if os.IsNotExist(err) {
		return []Connection{}, nil
	}
	if err != nil {
		return nil, err
	}
	var cs []Connection
	err = json.Unmarshal(b, &cs)
	if cs == nil {
		cs = []Connection{}
	}
	return cs, err
}
func (s *Store) list() ([]Connection, error) { s.mu.Lock(); defer s.mu.Unlock(); return s.read() }
func (s *Store) write(cs []Connection) error {
	if err := os.MkdirAll(s.dir, 0700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(cs, "", "  ")
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(s.dir, ".connections-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(b); err != nil {
		f.Close()
		return err
	}
	if err = f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(s.dir, "connections.json"))
}
func validate(c *Connection) error {
	c.Name = strings.TrimSpace(c.Name)
	c.Host = strings.TrimSpace(c.Host)
	if c.Name == "" || len(c.Name) > 128 {
		return plugin.InvalidParamsf("请填写连接名称（最多 128 字符）")
	}
	switch c.Type {
	case "sqlite":
		if !filepath.IsAbs(c.Path) || strings.ContainsRune(c.Path, 0) {
			return plugin.InvalidParamsf("SQLite 需要绝对文件路径")
		}
	case "mysql", "pgsql", "redis":
		if c.Port == 0 {
			c.Port = map[string]int{"mysql": 3306, "pgsql": 5432, "redis": 6379}[c.Type]
		}
		if c.Host == "" || strings.ContainsAny(c.Host, " /\\\t\r\n\x00") || c.Port < 1 || c.Port > 65535 {
			return plugin.InvalidParamsf("请填写有效主机和端口")
		}
		if c.Type == "redis" {
			n, err := strconv.Atoi(c.Database)
			if c.Database != "" && (err != nil || n < 0) {
				return plugin.InvalidParamsf("Redis 数据库必须为非负整数")
			}
		}
	default:
		return plugin.InvalidParamsf("不支持的数据库类型")
	}
	return nil
}
func (s *Store) save(c Connection) (Connection, error) {
	if err := validate(&c); err != nil {
		return c, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cs, err := s.read()
	if err != nil {
		return c, err
	}
	found := false
	for i := range cs {
		if c.ID != "" && cs[i].ID == c.ID {
			cs[i] = c
			found = true
			break
		}
	}
	if !found {
		if c.ID != "" {
			return c, plugin.InvalidParamsf("连接不存在")
		}
		b := make([]byte, 16)
		if _, err = rand.Read(b); err != nil {
			return c, err
		}
		c.ID = hex.EncodeToString(b)
		cs = append(cs, c)
	}
	return c, s.write(cs)
}
func (s *Store) remove(id string) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cs, err := s.read()
	if err != nil {
		return nil, err
	}
	for i, c := range cs {
		if c.ID == id {
			return map[string]bool{"deleted": true}, s.write(append(cs[:i], cs[i+1:]...))
		}
	}
	return nil, plugin.InvalidParamsf("连接不存在")
}
func (s *Store) find(id string) (Connection, error) {
	cs, err := s.list()
	if err != nil {
		return Connection{}, err
	}
	for _, c := range cs {
		if c.ID == id {
			return c, nil
		}
	}
	return Connection{}, plugin.InvalidParamsf("连接不存在")
}
