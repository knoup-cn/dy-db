package main

import (
	"errors"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/knoup-cn/dockyard/pkg/plugin"
	"github.com/knoup-cn/dockyard/pkg/pluginstore"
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

func newConnectionStore(dir string) *pluginstore.Store[Connection] {
	return pluginstore.New(dir, "connections.json",
		func(c *Connection) string { return c.ID },
		func(c *Connection, id string) { c.ID = id })
}

func mapStoreError(err error) error {
	if errors.Is(err, pluginstore.ErrNotFound) {
		return plugin.InvalidParamsf("连接不存在")
	}
	return err
}

func saveConnection(store *pluginstore.Store[Connection], c Connection) (Connection, error) {
	if err := validate(&c); err != nil {
		return c, err
	}
	saved, err := store.Save(c)
	return saved, mapStoreError(err)
}

func removeConnection(store *pluginstore.Store[Connection], id string) error {
	return mapStoreError(store.Remove(id))
}

func findConnection(store *pluginstore.Store[Connection], id string) (Connection, error) {
	c, err := store.Find(id)
	return c, mapStoreError(err)
}
