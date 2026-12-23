//go:build linux

package handler

import (
	"math"
	"os"
	"strconv"
	"strings"
	"syscall"
)

func hostStats() map[string]any {
	out := map[string]any{}
	if b, err := os.ReadFile("/proc/meminfo"); err == nil {
		vals := map[string]uint64{}
		for _, line := range strings.Split(string(b), "\n") {
			fields := strings.Fields(line)
			if len(fields) >= 2 {
				key := strings.TrimSuffix(fields[0], ":")
				if v, err := strconv.ParseUint(fields[1], 10, 64); err == nil {
					vals[key] = v
				}
			}
		}
		if totalKB := vals["MemTotal"]; totalKB > 0 {
			availKB := vals["MemAvailable"]
			usedKB := totalKB - availKB
			out["mem"] = map[string]any{
				"total_mb":     totalKB / 1024,
				"used_mb":      usedKB / 1024,
				"available_mb": availKB / 1024,
				"used_percent": math.Round(float64(usedKB)*1000/float64(totalKB)) / 10,
			}
		}
	}
	if b, err := os.ReadFile("/proc/loadavg"); err == nil {
		fields := strings.Fields(string(b))
		if len(fields) >= 3 {
			out["load_avg"] = []string{fields[0], fields[1], fields[2]}
		}
	}
	var st syscall.Statfs_t
	if err := syscall.Statfs("/", &st); err == nil && st.Blocks > 0 {
		total := st.Blocks * uint64(st.Bsize)
		free := st.Bavail * uint64(st.Bsize)
		used := total - free
		const gb = 1024 * 1024 * 1024
		out["disk"] = map[string]any{
			"total_gb":     math.Round(float64(total)*10/gb) / 10,
			"free_gb":      math.Round(float64(free)*10/gb) / 10,
			"used_percent": math.Round(float64(used)*1000/float64(total)) / 10,
		}
	}
	return out
}
