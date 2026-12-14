package model

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"math"
	"regexp"
	"strings"
)

var color = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func coordinate(n float64) bool { return !math.IsNaN(n) && !math.IsInf(n, 0) && n >= -10 && n <= 10 }
func ValidStroke(tool, shade string, width float64, points []Point) bool {
	if tool != "pen" && tool != "eraser" {
		return false
	}
	if tool == "pen" && !color.MatchString(shade) {
		return false
	}
	if !(width >= 1 && width <= 96) || len(points) == 0 || len(points) > 10000 {
		return false
	}
	for _, p := range points {
		if !coordinate(p.X) || !coordinate(p.Y) {
			return false
		}
	}
	return true
}
func Validate(el Element) error {
	if el.ID == "" || len(el.ID) > 100 {
		return fmt.Errorf("invalid element id")
	}
	if el.Type == "stroke" && ValidStroke(el.Tool, el.Color, el.Width, el.Points) {
		return nil
	}
	if el.Type == "text" && coordinate(el.X) && coordinate(el.Y) && len(strings.TrimSpace(el.Text)) > 0 && len(el.Text) <= 10000 && color.MatchString(el.Color) && el.FontSize >= 1 && el.FontSize <= 96 && el.W > 0 && el.W <= 20 && el.H > 0 && el.H <= 20 {
		return nil
	}
	if el.Type == "image" && coordinate(el.X) && coordinate(el.Y) && el.W > 0 && el.W <= 10 && el.H > 0 && el.H <= 10 {
		parts := strings.SplitN(el.Src, ",", 2)
		if len(parts) != 2 || (parts[0] != "data:image/png;base64" && parts[0] != "data:image/jpeg;base64") || len(parts[1]) > 700000 {
			return fmt.Errorf("image too large or unsupported")
		}
		data, err := base64.StdEncoding.DecodeString(parts[1])
		if err != nil {
			return err
		}
		cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
		if err == nil && cfg.Width > 0 && cfg.Height > 0 && cfg.Width <= 1600 && cfg.Height <= 1600 {
			return nil
		}
	}
	return fmt.Errorf("invalid element")
}
