package main

import (
	"context"
	"embed"
	"encoding/json"
	"github.com/knoup-cn/dockyard/pkg/plugin"
	"github.com/knoup-cn/dockyard/pkg/uibridge"
	"io/fs"
	"log"
	"os"
)

//go:embed ui/dist
var assets embed.FS

func main() {
	log.SetOutput(os.Stderr)
	s := plugin.NewServer(os.Stdin, os.Stdout)
	store := &Store{dir: os.Getenv("DOCKYARD_PLUGIN_DATA_DIR")}
	s.Handle("db.list", func(ctx context.Context, p json.RawMessage) (any, error) { return store.list() })
	s.Handle("db.save", func(ctx context.Context, p json.RawMessage) (any, error) {
		var c Connection
		if err := decode(p, &c); err != nil {
			return nil, err
		}
		return store.save(c)
	})
	s.Handle("db.delete", func(ctx context.Context, p json.RawMessage) (any, error) {
		var v struct {
			ID string `json:"id"`
		}
		if err := decode(p, &v); err != nil {
			return nil, err
		}
		return store.remove(v.ID)
	})
	for _, method := range []string{"db.test", "db.execute"} {
		m := method
		s.Handle(m, func(ctx context.Context, p json.RawMessage) (any, error) {
			var v Operation
			if err := decode(p, &v); err != nil {
				return nil, err
			}
			if v.ID != "" {
				c, err := store.find(v.ID)
				if err != nil {
					return nil, err
				}
				v.Connection = c
			}
			if err := validate(&v.Connection); err != nil {
				return nil, err
			}
			return operate(ctx, v, m == "db.test")
		})
	}
	f, err := fs.Sub(assets, "ui/dist")
	if err != nil {
		log.Fatal(err)
	}
	if _, err = s.AttachUI(uibridge.WithBridge(f)); err != nil {
		log.Fatal(err)
	}
	if err = s.Serve(context.Background()); err != nil {
		log.Fatal(err)
	}
}
func decode(p json.RawMessage, v any) error {
	if len(p) == 0 || string(p) == "null" || p[0] != '{' {
		return plugin.InvalidParamsf("参数必须为对象")
	}
	if err := json.Unmarshal(p, v); err != nil {
		return plugin.InvalidParamsf("参数格式错误: %v", err)
	}
	return nil
}
