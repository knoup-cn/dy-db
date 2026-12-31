package main

import (
	"context"
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"os"

	"github.com/knoup-cn/dockyard/pkg/plugin"
	"github.com/knoup-cn/dockyard/pkg/uibridge"
)

//go:embed ui/dist
var assets embed.FS

func main() {
	log.SetOutput(os.Stderr)
	s := plugin.NewServer(os.Stdin, os.Stdout)
	store := newConnectionStore(os.Getenv("DOCKYARD_PLUGIN_DATA_DIR"))
	s.Handle("db.list", func(ctx context.Context, p json.RawMessage) (any, error) { return store.List() })
	s.Handle("db.save", func(ctx context.Context, p json.RawMessage) (any, error) {
		var c Connection
		if err := plugin.DecodeParams(p, &c); err != nil {
			return nil, err
		}
		return saveConnection(store, c)
	})
	s.Handle("db.delete", func(ctx context.Context, p json.RawMessage) (any, error) {
		var v struct {
			ID string `json:"id"`
		}
		if err := plugin.DecodeParams(p, &v); err != nil {
			return nil, err
		}
		if err := removeConnection(store, v.ID); err != nil {
			return nil, err
		}
		return map[string]bool{"deleted": true}, nil
	})
	for _, method := range []string{"db.test", "db.execute"} {
		m := method
		s.Handle(m, func(ctx context.Context, p json.RawMessage) (any, error) {
			var v Operation
			if err := plugin.DecodeParams(p, &v); err != nil {
				return nil, err
			}
			if v.ID != "" {
				c, err := findConnection(store, v.ID)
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
