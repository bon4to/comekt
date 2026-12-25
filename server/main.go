// Command connect relays commands between a web remote and the iPhone app
// that drives the Music app, and serves the web remote itself.
package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/coder/websocket"
	"github.com/skip2/go-qrcode"
)

// web holds the web remote, built from ../web into one index.html. "all:" keeps the folder's committed
// .gitignore, so a fresh clone builds without Node and serves notBuilt instead.
//
//go:embed all:web
var webFS embed.FS

const notBuilt = `<!doctype html><title>Comekt</title><p>The web remote isn't built. Run <code>npm ci &amp;&amp; npm run build</code> in <code>web/</code>, then rebuild the server.`

func main() {
	addr := os.Getenv("COMEKT_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	country := os.Getenv("COMEKT_COUNTRY")
	if country == "" {
		country = "us"
	}
	token := os.Getenv("COMEKT_TOKEN")
	if token == "" {
		dir, err := os.UserConfigDir()
		if err != nil {
			log.Fatalf("no config directory for the token (%v); set COMEKT_TOKEN", err)
		}
		path := filepath.Join(dir, "comekt", "token")
		if token, err = loadToken(path); err != nil {
			log.Fatal(err)
		}
		printPairing(addr, token, path)
	}
	log.Printf("listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, newServer(token, country)))
}

// loadToken returns the token saved by an earlier run, or creates and saves one.
func loadToken(path string) (string, error) {
	b, err := os.ReadFile(path)
	if t := strings.TrimSpace(string(b)); t != "" {
		return t, nil
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	token := rand.Text()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return "", err
	}
	return token, os.WriteFile(path, []byte(token+"\n"), 0o600)
}

// printPairing shows how to open the remote here and pair the iPhone by QR code.
func printPairing(addr, token, path string) {
	_, port, _ := net.SplitHostPort(addr)
	lan := pairLink("http://"+net.JoinHostPort(lanIP(), port), token)
	fmt.Printf("\nOpen the remote on this computer:\n  %s\n\n", pairLink("http://localhost:"+port, token))
	fmt.Printf("Pair your iPhone: in the Comekt app, tap Scan QR code.\n")
	if qr, err := qrcode.New(lan, qrcode.Low); err == nil {
		fmt.Print(qr.ToSmallString(false))
	}
	fmt.Printf("  %s\n\nThe token is saved in %s. Delete that file to unpair every device.\n\n", lan, path)
}

// pairLink puts the token in the fragment, which browsers never send to a server.
func pairLink(origin, token string) string {
	return origin + "/#" + url.Values{"token": {token}}.Encode()
}

// lanIP returns this machine's address on the default route. Dialing UDP sends nothing.
func lanIP() string {
	c, err := net.Dial("udp", "192.0.2.1:9")
	if err != nil {
		return "localhost"
	}
	defer c.Close()
	return c.LocalAddr().(*net.UDPAddr).IP.String()
}

func newServer(token, country string) http.Handler {
	h := &hub{remotes: map[*websocket.Conn]bool{}, last: map[string][]byte{}}
	auth := func(r *http.Request) bool {
		got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if got == "" {
			got = r.URL.Query().Get("token") // browsers can't set headers on WebSockets
		}
		return subtle.ConstantTimeCompare([]byte(got), []byte(token)) == 1
	}

	page, err := webFS.ReadFile("web/index.html")
	if err != nil {
		page = []byte(notBuilt)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(page)
	})
	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		h.serve(w, r)
	})
	mux.HandleFunc("/api/search", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		search(w, r, country)
	})
	mux.HandleFunc("/api/lookup", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		lookup(w, r, country)
	})
	mux.HandleFunc("/api/pair", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		pair(w, r, token)
	})
	return mux
}

// pair returns the pairing link for the remote's origin, and a QR code of it.
func pair(w http.ResponseWriter, r *http.Request, token string) {
	u, err := url.Parse(r.URL.Query().Get("origin"))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		http.Error(w, "origin must be an http(s) origin", http.StatusBadRequest)
		return
	}
	// a phone can't reach this machine as localhost
	if h := u.Hostname(); h == "localhost" || net.ParseIP(h).IsLoopback() {
		host := lanIP()
		if p := u.Port(); p != "" {
			host = net.JoinHostPort(host, p)
		}
		u.Host = host
	}
	link := pairLink(u.Scheme+"://"+u.Host, token)
	png, err := qrcode.Encode(link, qrcode.Medium, 320)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store") // the body holds the token
	if err := json.NewEncoder(w).Encode(map[string]string{
		"link": link,
		"qr":   "data:image/png;base64," + base64.StdEncoding.EncodeToString(png),
	}); err != nil {
		log.Printf("pair: write response: %v", err)
	}
}

// itunes is the iTunes Search API, whose IDs are Apple Music store IDs. Tests point it at a stub.
var itunes = "https://itunes.apple.com"

// result is one item of an iTunes answer: an artist, an album ("collection") or a song ("track").
type result struct {
	Wrapper      string `json:"wrapperType"`
	ArtistID     int64  `json:"artistId"`
	CollectionID int64  `json:"collectionId"`
	TrackID      int64  `json:"trackId"`
	Artist       string `json:"artistName"`
	Collection   string `json:"collectionName"`
	Track        string `json:"trackName"`
	Artwork      string `json:"artworkUrl100"`
	Genre        string `json:"primaryGenreName"`
	Released     string `json:"releaseDate"`
	Millis       int64  `json:"trackTimeMillis"`
	Number       int    `json:"trackNumber"`
}

// A catalog song. albumId and artistId are store IDs too: they open the album's and artist's catalog pages.
type song struct {
	ID       string  `json:"id"`
	Title    string  `json:"title"`
	Artist   string  `json:"artist"`
	Album    string  `json:"album"`
	Artwork  string  `json:"artwork"`
	AlbumID  string  `json:"albumId,omitempty"`
	ArtistID string  `json:"artistId,omitempty"`
	Duration float64 `json:"duration,omitempty"`
	Track    int     `json:"track,omitempty"`
}

type album struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Artist   string `json:"artist"`
	ArtistID string `json:"artistId,omitempty"`
	Artwork  string `json:"artwork"`
}

// An artist. iTunes has no artist pictures: artwork is the cover of one of its albums in the same answer, else of
// one of its songs, else empty.
type artist struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Genre   string `json:"genre"`
	Artwork string `json:"artwork"`
}

type found struct {
	Songs   []song   `json:"songs"`
	Artists []artist `json:"artists"`
	Albums  []album  `json:"albums"`
}

// page is a catalog album or artist and its songs, as /api/lookup answers.
type page struct {
	Name     string `json:"name"`
	Artist   string `json:"artist,omitempty"`
	ArtistID string `json:"artistId,omitempty"`
	Artwork  string `json:"artwork,omitempty"`
	Genre    string `json:"genre,omitempty"`
	Year     int    `json:"year,omitempty"`
	Songs    []song `json:"songs"`
}

// id is a store ID as the browser takes it: a string, empty for none.
func id(n int64) string {
	if n == 0 {
		return ""
	}
	return strconv.FormatInt(n, 10)
}

func songOf(r result) song {
	return song{
		ID:       id(r.TrackID),
		Title:    r.Track,
		Artist:   r.Artist,
		Album:    r.Collection,
		Artwork:  r.Artwork,
		AlbumID:  id(r.CollectionID),
		ArtistID: id(r.ArtistID),
		Duration: float64(r.Millis) / 1000,
		Track:    r.Number,
	}
}

// sortResults splits one search answer into its songs, artists and albums.
func sortResults(results []result) found {
	out := found{Songs: []song{}, Artists: []artist{}, Albums: []album{}}
	// an artist's first album cover and first song cover, by artist ID
	albumCovers, songCovers := map[string]string{}, map[string]string{}
	first := func(m map[string]string, artist, art string) {
		if _, ok := m[artist]; !ok && art != "" {
			m[artist] = art
		}
	}
	for _, r := range results {
		switch r.Wrapper {
		case "track":
			s := songOf(r)
			out.Songs = append(out.Songs, s)
			first(songCovers, s.ArtistID, s.Artwork)
		case "collection":
			a := album{ID: id(r.CollectionID), Title: r.Collection, Artist: r.Artist, ArtistID: id(r.ArtistID), Artwork: r.Artwork}
			out.Albums = append(out.Albums, a)
			first(albumCovers, a.ArtistID, a.Artwork)
		case "artist":
			out.Artists = append(out.Artists, artist{ID: id(r.ArtistID), Name: r.Artist, Genre: r.Genre})
		}
	}
	for i, a := range out.Artists {
		out.Artists[i].Artwork = albumCovers[a.ID]
		if out.Artists[i].Artwork == "" {
			out.Artists[i].Artwork = songCovers[a.ID]
		}
	}
	return out
}

// pageOf reads a lookup answer: the album or artist first, then its songs. false when iTunes knows no such ID.
func pageOf(results []result) (page, bool) {
	if len(results) == 0 || results[0].Wrapper == "track" {
		return page{}, false
	}
	head := results[0]
	p := page{Name: head.Artist, Genre: head.Genre, Songs: []song{}}
	if head.Wrapper == "collection" {
		p.Name, p.Artist, p.ArtistID, p.Artwork = head.Collection, head.Artist, id(head.ArtistID), head.Artwork
		if len(head.Released) >= 4 {
			p.Year, _ = strconv.Atoi(head.Released[:4])
		}
	}
	for _, r := range results[1:] {
		if r.Wrapper == "track" {
			p.Songs = append(p.Songs, songOf(r))
		}
	}
	return p, true
}

// ask calls the iTunes Search API ("search" or "lookup") and returns its results.
func ask(ctx context.Context, path string, q url.Values) ([]result, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, itunes+"/"+path+"?"+q.Encode(), nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("iTunes answered %s", res.Status)
	}
	var body struct {
		Results []result `json:"results"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		return nil, errors.New("bad response from iTunes")
	}
	return body.Results, nil
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("write response: %v", err)
	}
}

// search finds songs, artists and albums in the catalog. One iTunes call answers all three: iTunes allows about
// 20 calls a minute, and the remote searches as the user types. When iTunes seems to have missed an artist's songs
// (missedArtist), one more lookup adds them, and the remote's ranking hides those that don't match.
func search(w http.ResponseWriter, r *http.Request, country string) {
	q := r.URL.Query().Get("q")
	results, err := ask(r.Context(), "search", url.Values{
		"term":    {q},
		"media":   {"music"},
		"entity":  {"musicArtist,album,song"},
		"limit":   {"25"}, // songs; iTunes adds a few artists and albums
		"country": {country},
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	f := sortResults(results)
	// shortcut: nothing is cached, so typing on repeats these calls; cache lookups by artist if the rate limit bites.
	if a := missedArtist(r.Context(), country, q, results); a != 0 {
		more, err := ask(r.Context(), "lookup", url.Values{"id": {id(a)}, "entity": {"song"}, "limit": {"200"}, "country": {country}})
		if err == nil {
			// first: among equal matches, the artist's own song comes before the covers iTunes listed in its place
			f.Songs = append(songsBy(more, a, 200), f.Songs...)
		}
	}
	reply(w, f)
}

// missedArtist returns an artist whose songs the search may have missed, or 0. iTunes' search leaves out some songs
// that an artist lookup lists (#1): "gdzie jest bialy wegorz" lists Cypis but only covers of his song, and
// "cypis wegorz" finds nothing at all. It picks one only in those two cases; picking costs no call in the first, one
// artist search in the second.
func missedArtist(ctx context.Context, country, q string, results []result) int64 {
	terms := words(q)
	if len(results) == 0 {
		if len(terms) < 2 {
			return 0
		}
		// an artist and a title word, maybe: find the artist by the first word, preferring one the query starts with
		found, err := ask(ctx, "search", url.Values{"term": {terms[0]}, "entity": {"musicArtist"}, "limit": {"5"}, "country": {country}})
		if err != nil || len(found) == 0 {
			return 0
		}
		for _, a := range found {
			if strings.HasPrefix(strings.Join(terms, " ")+" ", strings.Join(words(a.Artist), " ")+" ") {
				return a.ArtistID
			}
		}
		return found[0].ArtistID
	}
	// an artist listed with none of its songs or albums, under a name unlike the query: iTunes matched it by a song it
	// left out. One named like the query is listed for its name, and its songs would all rank as songs by it.
	listed := map[int64]bool{}
	for _, r := range results {
		if r.Wrapper != "artist" {
			listed[r.ArtistID] = true
		}
	}
	for _, r := range results {
		if r.Wrapper == "artist" && !listed[r.ArtistID] && !named(r.Artist, terms) {
			return r.ArtistID
		}
	}
	return 0
}

// words splits s into lowercase words of letters and digits.
func words(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
}

// named reports whether a word of the query starts a word of the name, as the remote's ranking matches names.
// shortcut: "é" and "e" differ here, unlike in the remote; a miss costs a lookup, whose songs then show as songs by
// the artist searched for. Fold accents here too if that shows up.
func named(name string, terms []string) bool {
	for _, w := range words(name) {
		for _, t := range terms {
			if strings.HasPrefix(w, t) {
				return true
			}
		}
	}
	return false
}

// lookup returns a catalog album or artist, by store ID, with its songs.
func lookup(w http.ResponseWriter, r *http.Request, country string) {
	q := r.URL.Query().Get("id")
	if _, err := strconv.ParseUint(q, 10, 64); err != nil {
		http.Error(w, "id must be a store ID", http.StatusBadRequest)
		return
	}
	// shortcut: an album of more than 50 songs shows its first 50; raise the limit (200 at most) if one bites.
	results, err := ask(r.Context(), "lookup", url.Values{"id": {q}, "entity": {"song"}, "limit": {"50"}, "country": {country}})
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	p, ok := pageOf(results)
	if !ok {
		http.Error(w, "not in the catalog", http.StatusNotFound)
		return
	}
	// An artist's lookup lists its songs in no useful order (live cuts and remixes first); search ranks them by
	// popularity, so its top songs come from a search for its name, kept to its own. The lookup's stay if that fails.
	if head := results[0]; head.Wrapper == "artist" {
		pic := make(chan string, 1)
		go func() { pic <- picture(r.Context(), country, q) }()
		found, err := ask(r.Context(), "search", url.Values{"term": {head.Artist}, "entity": {"song"}, "attribute": {"artistTerm"}, "limit": {"100"}, "country": {country}})
		if top := songsBy(found, head.ArtistID, 50); err == nil && len(top) > 0 {
			p.Songs = top
		}
		p.Artwork = <-pic
	}
	reply(w, p)
}

// appleMusic is the public Apple Music site; tests point it at a stub.
var appleMusic = "https://music.apple.com"

// ogImage finds the picture an Apple Music page shares, on Apple's image CDN, without its size suffix.
var ogImage = regexp.MustCompile(`<meta property="og:image" content="(https://is[1-5]-ssl\.mzstatic\.com/image/thumb/[^"]+)/\d+x\d+[a-z]*\.(?:png|jpe?g)"`)

// pictures caches each artist's picture by country and ID, "" for one with none.
var pictures sync.Map

// picture returns an artist's picture as Apple Music shows it, square, or "" for none. The iTunes API has none; the
// artist's public Apple Music page names it in an og:image tag near its top, so only the first 64 KB are read.
// shortcut: this reads a public web page, not an API, and may break if Apple changes it; the page then falls back to
// the artist's top album cover.
func picture(ctx context.Context, country, artist string) string {
	key := country + "/" + artist
	if v, ok := pictures.Load(key); ok {
		return v.(string)
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, appleMusic+"/"+url.PathEscape(country)+"/artist/"+artist, nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "" // not cached: the next visit tries again
	}
	defer res.Body.Close()
	found := ""
	if res.StatusCode == http.StatusOK {
		head, _ := io.ReadAll(io.LimitReader(res.Body, 64<<10))
		if m := ogImage.FindSubmatch(head); m != nil {
			found = string(m[1]) + "/1000x1000cc.jpg"
		}
	}
	pictures.Store(key, found)
	return found
}

// songsBy keeps up to n of one artist's own songs, in the order given.
func songsBy(results []result, artist int64, n int) []song {
	out := []song{}
	for _, r := range results {
		if r.Wrapper == "track" && r.ArtistID == artist && len(out) < n {
			out = append(out, songOf(r))
		}
	}
	return out
}

// replayed lists the phone messages a remote that connects later still needs: they describe the phone as it is
// now. Answers to one remote's request (a page of a list, an artwork) and errors are relayed but not kept, so a
// late remote never receives half a list or an answer it didn't ask for.
var replayed = map[string]bool{"state": true, "playlists": true, "cover": true}

// The phone sends the song's cover whole, once per song, which can take several megabytes; it sends long lists in
// pages far below this. A remote sends only commands.
const phoneReadLimit, remoteReadLimit = 16 << 20, 1 << 20

// hub links one phone to any number of web remotes.
type hub struct {
	mu      sync.Mutex
	phone   *websocket.Conn
	remotes map[*websocket.Conn]bool
	last    map[string][]byte // latest phone message per type, replayed to new remotes
}

func (h *hub) serve(w http.ResponseWriter, r *http.Request) {
	c, err := websocket.Accept(w, r, nil) // default Accept rejects cross-origin browsers
	if err != nil {
		return
	}
	ctx := r.Context()

	isPhone := r.URL.Query().Get("role") == "phone"
	c.SetReadLimit(remoteReadLimit)
	if isPhone {
		c.SetReadLimit(phoneReadLimit)
	}
	h.mu.Lock()
	if isPhone {
		if h.phone != nil {
			h.phone.Close(websocket.StatusPolicyViolation, "replaced by a newer phone connection")
		}
		h.phone = c
	} else {
		h.remotes[c] = true
	}
	replay := [][]byte{}
	if !isPhone {
		for _, m := range h.last {
			replay = append(replay, m)
		}
	}
	h.mu.Unlock()

	if isPhone {
		h.broadcast([]byte(`{"type":"phone","online":true}`))
		go keepAlive(ctx, c)
	} else {
		online := `{"type":"phone","online":false}`
		if h.phoneConn() != nil {
			online = `{"type":"phone","online":true}`
		}
		write(ctx, c, []byte(online))
		for _, m := range replay {
			write(ctx, c, m)
		}
	}

	for {
		_, msg, err := c.Read(ctx)
		if err != nil {
			break
		}
		if isPhone {
			var m struct{ Type string }
			if json.Unmarshal(msg, &m) != nil || m.Type == "" {
				continue
			}
			if replayed[m.Type] {
				h.mu.Lock()
				h.last[m.Type] = msg
				h.mu.Unlock()
			}
			h.broadcast(msg)
		} else if p := h.phoneConn(); p != nil {
			write(ctx, p, msg)
		} else {
			write(ctx, c, []byte(`{"type":"error","message":"phone is offline"}`))
		}
	}

	h.mu.Lock()
	wasPhone := h.phone == c
	if wasPhone {
		h.phone = nil
	}
	delete(h.remotes, c)
	h.mu.Unlock()
	c.CloseNow()
	if wasPhone {
		h.broadcast([]byte(`{"type":"phone","online":false}`))
	}
}

func (h *hub) phoneConn() *websocket.Conn {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.phone
}

func (h *hub) broadcast(msg []byte) {
	h.mu.Lock()
	conns := make([]*websocket.Conn, 0, len(h.remotes))
	for c := range h.remotes {
		conns = append(conns, c)
	}
	h.mu.Unlock()
	for _, c := range conns {
		write(context.Background(), c, msg)
	}
}

func write(ctx context.Context, c *websocket.Conn, msg []byte) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	// a failed write means a dead client; its read loop notices and cleans up
	_ = c.Write(ctx, websocket.MessageText, msg)
}

// keepAlive drops a phone whose connection died silently, so remotes see it offline.
func keepAlive(ctx context.Context, c *websocket.Conn) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			pctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := c.Ping(pctx)
			cancel()
			if err != nil {
				c.Close(websocket.StatusGoingAway, "ping timeout")
				return
			}
		}
	}
}
