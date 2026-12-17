// Package updater implements the self-hosted Kando update feed: parsing and
// validating the release feed, comparing semver versions, downloading and
// verifying release archives, staging the new binary, and swapping it with
// rollback support.
package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
)

// DefaultFeedURL is the public update feed used when KANDO_UPDATE_FEED is not set.
const DefaultFeedURL = "https://nom-nom-hub.github.io/kando-landing/updates.json"

// DefaultCheckInterval is how often the server checks the feed in the background.
const DefaultCheckInterval = 6 * time.Hour

// RequiredPlatforms are the download keys every release must provide.
var RequiredPlatforms = []string{"windows-amd64", "linux-amd64", "darwin-arm64", "darwin-amd64"}

// Feed is the top-level update feed document.
type Feed struct {
	SchemaVersion int       `json:"schemaVersion"`
	Releases      []Release `json:"releases"`
}

// Release is one Kando release in the update feed, newest first.
type Release struct {
	Version    string              `json:"version"`
	Date       string              `json:"date"`
	Title      string              `json:"title"`
	Summary    string              `json:"summary"`
	Changes    Changes             `json:"changes"`
	Downloads  map[string]Download `json:"downloads"`
	Migrations []string            `json:"migrations,omitempty"`
}

// Download describes a release archive for one platform.
type Download struct {
	URL    string `json:"url"`
	SHA256 string `json:"sha256"`
	Size   int64  `json:"size"`
}

// ChangeSection groups related change lines. A plain sentence in the feed is
// stored as a section with no heading and one item.
type ChangeSection struct {
	Heading string   `json:"heading,omitempty"`
	Items   []string `json:"items"`
}

// Changes is a list of change sections. In JSON it accepts either an array of
// plain sentences or an array of grouped sections:
//
//	"changes": ["One change.", "Another change."]
//	"changes": [{"heading": "Boards", "items": ["One change."]}]
type Changes []ChangeSection

// UnmarshalJSON accepts plain sentences or grouped change sections.
func (c *Changes) UnmarshalJSON(data []byte) error {
	var raw []json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return errors.New("changes must be a list of sentences or grouped sections")
	}
	out := make(Changes, 0, len(raw))
	for _, item := range raw {
		var sentence string
		if err := json.Unmarshal(item, &sentence); err == nil {
			sentence = strings.TrimSpace(sentence)
			if sentence == "" {
				return errors.New("changes must not contain an empty sentence")
			}
			out = append(out, ChangeSection{Items: []string{sentence}})
			continue
		}
		var group struct {
			Heading string   `json:"heading"`
			Title   string   `json:"title"`
			Items   []string `json:"items"`
		}
		if err := json.Unmarshal(item, &group); err != nil {
			return errors.New("each grouped change section needs a heading and an items list")
		}
		heading := strings.TrimSpace(group.Heading)
		if heading == "" {
			heading = strings.TrimSpace(group.Title)
		}
		if len(group.Items) == 0 {
			return errors.New("each grouped change section needs at least one item")
		}
		items := make([]string, 0, len(group.Items))
		for _, line := range group.Items {
			line = strings.TrimSpace(line)
			if line == "" {
				return errors.New("changes must not contain an empty sentence")
			}
			items = append(items, line)
		}
		out = append(out, ChangeSection{Heading: heading, Items: items})
	}
	*c = out
	return nil
}

// CurrentPlatform returns the feed download key for this machine.
func CurrentPlatform() string {
	return runtime.GOOS + "-" + runtime.GOARCH
}

// ParseFeed parses and validates an update feed document. Releases are sorted
// newest first.
func ParseFeed(data []byte) (*Feed, error) {
	var feed Feed
	if err := json.Unmarshal(data, &feed); err != nil {
		return nil, fmt.Errorf("could not read the update feed: %w", err)
	}
	if feed.SchemaVersion != 1 {
		return nil, fmt.Errorf("unsupported update feed schema version %d", feed.SchemaVersion)
	}
	seen := map[string]bool{}
	for i := range feed.Releases {
		release := &feed.Releases[i]
		version, err := NormalizeVersion(release.Version)
		if err != nil {
			return nil, fmt.Errorf("release %d has an invalid version %q: %w", i+1, release.Version, err)
		}
		release.Version = version
		if seen[version] {
			return nil, fmt.Errorf("release version %s appears more than once", version)
		}
		seen[version] = true
		if _, err := parseDate(release.Date); err != nil {
			return nil, fmt.Errorf("release %s has an invalid date: %w", version, err)
		}
		release.Title = strings.TrimSpace(release.Title)
		release.Summary = strings.TrimSpace(release.Summary)
		if release.Title == "" {
			return nil, fmt.Errorf("release %s is missing a title", version)
		}
		if release.Summary == "" {
			return nil, fmt.Errorf("release %s is missing a summary", version)
		}
		if len(release.Changes) == 0 {
			return nil, fmt.Errorf("release %s is missing its change list", version)
		}
		if len(release.Downloads) == 0 {
			return nil, fmt.Errorf("release %s is missing downloads", version)
		}
		for _, platform := range RequiredPlatforms {
			download, ok := release.Downloads[platform]
			if !ok {
				return nil, fmt.Errorf("release %s is missing a download for %s", version, platform)
			}
			if err := validateDownload(platform, download); err != nil {
				return nil, fmt.Errorf("release %s: %w", version, err)
			}
		}
		for platform, download := range release.Downloads {
			if err := validateDownload(platform, download); err != nil {
				return nil, fmt.Errorf("release %s: %w", version, err)
			}
		}
		for _, step := range release.Migrations {
			if err := ValidateMigrationStep(step); err != nil {
				return nil, fmt.Errorf("release %s: %w", version, err)
			}
		}
	}
	sort.SliceStable(feed.Releases, func(i, j int) bool {
		return compareVersionStrings(feed.Releases[i].Version, feed.Releases[j].Version) > 0
	})
	return &feed, nil
}

func parseDate(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}, errors.New("date is empty")
	}
	if t, err := time.Parse("2006-01-02", raw); err == nil {
		return t, nil
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t, nil
	}
	return time.Time{}, errors.New("use an ISO date like 2026-12-17")
}

func validateDownload(platform string, download Download) error {
	if strings.TrimSpace(platform) == "" {
		return errors.New("a download entry is missing its platform name")
	}
	parsed, err := url.Parse(strings.TrimSpace(download.URL))
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return fmt.Errorf("the download for %s needs an http or https URL", platform)
	}
	if !isSHA256Hex(download.SHA256) {
		return fmt.Errorf("the download for %s needs a 64-character sha256 checksum", platform)
	}
	if download.Size < 0 {
		return fmt.Errorf("the download for %s has an invalid size", platform)
	}
	return nil
}

func isSHA256Hex(value string) bool {
	value = strings.TrimSpace(value)
	if len(value) != 64 {
		return false
	}
	for _, r := range value {
		if !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') || (r >= 'A' && r <= 'F')) {
			return false
		}
	}
	return true
}

// Latest returns the newest release in the feed, or nil for an empty feed.
func (f *Feed) Latest() *Release {
	if f == nil || len(f.Releases) == 0 {
		return nil
	}
	best := 0
	for i := 1; i < len(f.Releases); i++ {
		if compareVersionStrings(f.Releases[i].Version, f.Releases[best].Version) > 0 {
			best = i
		}
	}
	release := f.Releases[best]
	return &release
}

// FetchFeed fetches and parses the feed with a plain GET. It sends no account,
// installation, or usage data.
func FetchFeed(ctx context.Context, client *http.Client, feedURL string) (*Feed, error) {
	feedURL = strings.TrimSpace(feedURL)
	parsed, err := url.Parse(feedURL)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return nil, errors.New("the update feed URL is not valid")
	}
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, feedURL, nil)
	if err != nil {
		return nil, fmt.Errorf("could not prepare the update check: %w", err)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the update feed returned HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return nil, err
	}
	return ParseFeed(data)
}

// ---------- semver ----------

// Version is a parsed semantic version (major.minor.patch with optional
// prerelease and build metadata).
type Version struct {
	Major      int
	Minor      int
	Patch      int
	Prerelease []string
}

// NormalizeVersion trims a version string and removes an optional leading "v".
func NormalizeVersion(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if len(raw) > 1 && (raw[0] == 'v' || raw[0] == 'V') {
		raw = raw[1:]
	}
	if _, err := ParseVersion(raw); err != nil {
		return "", err
	}
	return raw, nil
}

// ParseVersion parses a semantic version like 1.2.0 or 1.2.0-rc.1.
func ParseVersion(raw string) (Version, error) {
	raw = strings.TrimSpace(raw)
	raw = strings.TrimPrefix(raw, "v")
	raw = strings.TrimPrefix(raw, "V")
	if raw == "" {
		return Version{}, errors.New("version is empty")
	}
	var build string
	if i := strings.IndexByte(raw, '+'); i >= 0 {
		raw, build = raw[:i], raw[i+1:]
		if build == "" {
			return Version{}, errors.New("build metadata is empty")
		}
	}
	var prerelease string
	hasPrerelease := false
	if i := strings.IndexByte(raw, '-'); i >= 0 {
		raw, prerelease, hasPrerelease = raw[:i], raw[i+1:], true
		if prerelease == "" {
			return Version{}, errors.New("prerelease is empty")
		}
	}
	parts := strings.Split(raw, ".")
	if len(parts) != 3 {
		return Version{}, errors.New("use three numbers like 1.2.0")
	}
	nums := make([]int, 3)
	for i, part := range parts {
		if part == "" || (len(part) > 1 && part[0] == '0') {
			return Version{}, errors.New("version numbers must not have leading zeros")
		}
		for _, r := range part {
			if r < '0' || r > '9' {
				return Version{}, errors.New("version numbers must be numeric")
			}
		}
		n, err := strconv.Atoi(part)
		if err != nil {
			return Version{}, err
		}
		nums[i] = n
	}
	var pre []string
	if hasPrerelease {
		pre = strings.Split(prerelease, ".")
		for _, id := range pre {
			if id == "" {
				return Version{}, errors.New("prerelease identifiers must not be empty")
			}
			numeric := true
			for _, r := range id {
				if !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || r == '-') {
					return Version{}, errors.New("prerelease has an invalid character")
				}
				if r < '0' || r > '9' {
					numeric = false
				}
			}
			if numeric && len(id) > 1 && id[0] == '0' {
				return Version{}, errors.New("numeric prerelease identifiers must not have leading zeros")
			}
		}
	}
	return Version{Major: nums[0], Minor: nums[1], Patch: nums[2], Prerelease: pre}, nil
}

// CompareVersions returns -1 if a is older than b, 0 if equal, and 1 if newer.
func CompareVersions(a, b string) (int, error) {
	va, err := ParseVersion(a)
	if err != nil {
		return 0, err
	}
	vb, err := ParseVersion(b)
	if err != nil {
		return 0, err
	}
	return compareParsed(va, vb), nil
}

func compareVersionStrings(a, b string) int {
	va, erra := ParseVersion(a)
	vb, errb := ParseVersion(b)
	if erra != nil || errb != nil {
		return strings.Compare(a, b)
	}
	return compareParsed(va, vb)
}

// IsNewer reports whether candidate is newer than current. An unparsable
// current version never blocks an update.
func IsNewer(current, candidate string) bool {
	vc, err := ParseVersion(candidate)
	if err != nil {
		return false
	}
	cur, err := ParseVersion(current)
	if err != nil {
		return true
	}
	return compareParsed(vc, cur) > 0
}

func compareParsed(a, b Version) int {
	for _, pair := range [][2]int{{a.Major, b.Major}, {a.Minor, b.Minor}, {a.Patch, b.Patch}} {
		if pair[0] < pair[1] {
			return -1
		}
		if pair[0] > pair[1] {
			return 1
		}
	}
	if len(a.Prerelease) == 0 && len(b.Prerelease) == 0 {
		return 0
	}
	if len(a.Prerelease) == 0 {
		return 1
	}
	if len(b.Prerelease) == 0 {
		return -1
	}
	for i := 0; i < len(a.Prerelease) && i < len(b.Prerelease); i++ {
		ai, bi := a.Prerelease[i], b.Prerelease[i]
		if ai == bi {
			continue
		}
		an, aerr := strconv.Atoi(ai)
		bn, berr := strconv.Atoi(bi)
		switch {
		case aerr == nil && berr == nil:
			if an < bn {
				return -1
			}
			return 1
		case aerr == nil:
			return -1
		case berr == nil:
			return 1
		case ai < bi:
			return -1
		default:
			return 1
		}
	}
	if len(a.Prerelease) < len(b.Prerelease) {
		return -1
	}
	if len(a.Prerelease) > len(b.Prerelease) {
		return 1
	}
	return 0
}
