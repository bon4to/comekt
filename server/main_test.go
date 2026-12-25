package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestRelay(t *testing.T) {
	srv := httptest.NewServer(newServer("secret", "us"))
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws"

	if _, res, err := websocket.Dial(ctx, ws+"?token=wrong", nil); err == nil || res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("wrong token: want 401, got %v", err)
	}

	phone, _, err := websocket.Dial(ctx, ws+"?role=phone", &websocket.DialOptions{
		HTTPHeader: http.Header{"Authorization": {"Bearer secret"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	write := func(c *websocket.Conn, msg string) {
		if err := c.Write(ctx, websocket.MessageText, []byte(msg)); err != nil {
			t.Fatal(err)
		}
	}
	write(phone, `{"type":"state","title":"A"}`)
	time.Sleep(50 * time.Millisecond) // let the hub store it before the remote joins

	remote, _, err := websocket.Dial(ctx, ws+"?token=secret", nil)
	if err != nil {
		t.Fatal(err)
	}
	read := func(c *websocket.Conn) string {
		_, b, err := c.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	if got := read(remote); got != `{"type":"phone","online":true}` {
		t.Fatalf("remote first message: %s", got)
	}
	if got := read(remote); got != `{"type":"state","title":"A"}` {
		t.Fatalf("remote replay: %s", got)
	}

	write(remote, `{"cmd":"next"}`)
	if got := read(phone); got != `{"cmd":"next"}` {
		t.Fatalf("phone got: %s", got)
	}

	phone.Close(websocket.StatusNormalClosure, "")
	if got := read(remote); got != `{"type":"phone","online":false}` {
		t.Fatalf("remote after phone left: %s", got)
	}
}

func TestPair(t *testing.T) {
	srv := httptest.NewServer(newServer("se cret+", "us"))
	defer srv.Close()
	get := func(origin, token string) (*http.Response, map[string]string) {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/pair?origin="+url.QueryEscape(origin), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var body map[string]string
		_ = json.NewDecoder(res.Body).Decode(&body)
		return res, body
	}

	if res, _ := get("http://192.168.1.5:8080", "wrong"); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("wrong token: want 401, got %d", res.StatusCode)
	}
	if res, _ := get("javascript:alert(1)", "se cret+"); res.StatusCode != http.StatusBadRequest {
		t.Fatalf("bad origin: want 400, got %d", res.StatusCode)
	}
	for origin, want := range map[string]string{
		"https://comekt.example.com": "https://comekt.example.com/#token=se+cret%2B",
		"http://localhost:8080":      "http://" + lanIP() + ":8080/#token=se+cret%2B",
		"http://[::1]:9000":          "http://" + lanIP() + ":9000/#token=se+cret%2B",
	} {
		res, body := get(origin, "se cret+")
		if res.StatusCode != http.StatusOK || body["link"] != want {
			t.Errorf("origin %s: got %d %q, want %q", origin, res.StatusCode, body["link"], want)
		}
		if !strings.HasPrefix(body["qr"], "data:image/png;base64,") {
			t.Errorf("origin %s: qr is not a PNG data URL", origin)
		}
	}
}

func TestLoadToken(t *testing.T) {
	path := filepath.Join(t.TempDir(), "comekt", "token")
	first, err := loadToken(path)
	if err != nil || len(first) < 26 {
		t.Fatalf("new token: %q, %v", first, err)
	}
	if again, _ := loadToken(path); again != first {
		t.Fatalf("token changed between runs: %q then %q", first, again)
	}
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Fatalf("token file mode %v, want 0600", info.Mode().Perm())
	}
	if err := os.WriteFile(path, []byte("\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if blank, _ := loadToken(path); blank == "" {
		t.Fatal("an empty token file must not give an empty token") // an empty token would open every route
	}
}

func TestIndex(t *testing.T) {
	srv := httptest.NewServer(newServer("secret", "us"))
	defer srv.Close()
	res, err := http.Get(srv.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	// the page itself is public; it asks for the token
	if res.StatusCode != http.StatusOK || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/html") {
		t.Fatalf("GET /: %d %s", res.StatusCode, res.Header.Get("Content-Type"))
	}
	if res, err = http.Get(srv.URL + "/.gitignore"); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("GET /.gitignore: want 404, got %d", res.StatusCode)
	}
}

// A remote that joins late gets the phone's state and playlists, never a page of a list or an artwork that
// answered another remote's request.
func TestReplayOnlyState(t *testing.T) {
	srv := httptest.NewServer(newServer("secret", "us"))
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?token=secret"

	phone, _, err := websocket.Dial(ctx, ws+"&role=phone", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer phone.CloseNow()
	// a cover past the old 1 MiB limit, which made the server drop the phone
	cover := `{"type":"cover","id":"1","artwork":"data:image/jpeg;base64,` + strings.Repeat("A", 2<<20) + `"}`
	for _, m := range []string{
		`{"type":"state","title":"A"}`,
		cover,
		`{"type":"playlists","items":[]}`,
		`{"type":"songs","kind":"album","id":"1","items":[],"offset":250,"total":300}`,
		`{"type":"albums","items":[],"offset":0,"total":0}`,
		`{"type":"artwork","id":"1","artwork":""}`,
		`{"type":"error","message":"x"}`,
	} {
		if err := phone.Write(ctx, websocket.MessageText, []byte(m)); err != nil {
			t.Fatal(err)
		}
	}
	time.Sleep(300 * time.Millisecond) // let the hub store them, the 2 MiB cover too, before the remote joins

	remote, _, err := websocket.Dial(ctx, ws, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer remote.CloseNow()
	remote.SetReadLimit(4 << 20)
	got := map[string]bool{}
	for range 4 { // phone online, then the replay in any order
		_, b, err := remote.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		got[string(b)] = true
	}
	for _, want := range []string{`{"type":"phone","online":true}`, `{"type":"state","title":"A"}`, `{"type":"playlists","items":[]}`, cover} {
		if !got[want] {
			t.Errorf("missing %s; got %v", want, got)
		}
	}
	// nothing else was replayed: the next message is the next one the phone sends
	if err := phone.Write(ctx, websocket.MessageText, []byte(`{"type":"state","title":"B"}`)); err != nil {
		t.Fatal(err)
	}
	if _, b, err := remote.Read(ctx); err != nil || string(b) != `{"type":"state","title":"B"}` {
		t.Fatalf("after the replay: %s, %v", b, err)
	}
}

// TestCatalog checks that one search splits into songs, artists and albums with string IDs, and that a lookup
// takes a numeric ID only and returns the album's header and songs.
func TestCatalog(t *testing.T) {
	var mu sync.Mutex
	var calls []string
	called := func() []string {
		mu.Lock()
		defer mu.Unlock()
		return calls
	}
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		calls = append(calls, r.URL.Path+"?"+r.URL.RawQuery)
		mu.Unlock()
		switch {
		case r.URL.Path == "/search":
			_, _ = w.Write([]byte(`{"results":[
				{"wrapperType":"artist","artistId":1293307196,"artistName":"Cypis","primaryGenreName":"Hip-Hop/Rap"},
				{"wrapperType":"artist","artistId":3296287,"artistName":"Queen","primaryGenreName":"Rock"},
				{"wrapperType":"track","kind":"song","artistId":1293307196,"collectionId":6807348525,"trackId":6807348526,
				 "artistName":"Cypis","collectionName":"Studentka - Single","trackName":"Studentka","trackTimeMillis":181500,"trackNumber":1,
				 "artworkUrl100":"https://is1-ssl.mzstatic.com/image/thumb/s.jpg/100x100bb.jpg"},
				{"wrapperType":"track","kind":"song","artistId":3296287,"collectionId":1440650428,"trackId":1440650711,
				 "artistName":"Queen","collectionName":"The Platinum Collection","trackName":"Bohemian Rhapsody",
				 "artworkUrl100":"https://is1-ssl.mzstatic.com/image/thumb/q.jpg/100x100bb.jpg"},
				{"wrapperType":"collection","collectionType":"Album","artistId":1293307196,"collectionId":6807348525,
				 "artistName":"Cypis","collectionName":"Studentka - Single","artworkUrl100":"https://is1-ssl.mzstatic.com/image/thumb/a.jpg/100x100bb.jpg"},
				{"wrapperType":"collection","collectionType":"Album","collectionId":5,"artistName":"Various Artists","collectionName":"Hits"}]}`))
		case r.URL.Query().Get("id") == "1440857781":
			_, _ = w.Write([]byte(`{"results":[
				{"wrapperType":"collection","artistId":909253,"collectionId":1440857781,"artistName":"Jack Johnson",
				 "collectionName":"In Between Dreams","primaryGenreName":"Rock","releaseDate":"2005-03-01T08:00:00Z",
				 "artworkUrl100":"https://is1-ssl.mzstatic.com/image/thumb/b.jpg/100x100bb.jpg"},
				{"wrapperType":"track","artistId":909253,"collectionId":1440857781,"trackId":1440857786,"artistName":"Jack Johnson",
				 "collectionName":"In Between Dreams","trackName":"Better Together","trackNumber":1,"trackTimeMillis":207679}]}`))
		case r.URL.Query().Get("id") == "3296287" || r.URL.Query().Get("id") == "909253":
			// an artist: its header, then a song in the lookup's own order
			_, _ = w.Write([]byte(`{"results":[
				{"wrapperType":"artist","artistId":` + r.URL.Query().Get("id") + `,"artistName":"` + map[string]string{"3296287": "Queen", "909253": "Jack Johnson"}[r.URL.Query().Get("id")] + `","primaryGenreName":"Rock"},
				{"wrapperType":"track","artistId":` + r.URL.Query().Get("id") + `,"collectionId":7,"trackId":8,"artistName":"Live","collectionName":"Live","trackName":"A Live Cut"}]}`))
		default:
			_, _ = w.Write([]byte(`{"resultCount":0,"results":[]}`))
		}
	}))
	defer stub.Close()
	defer func(was string) { itunes = was }(itunes)
	itunes = stub.URL
	// Apple Music's public artist pages: Queen's shares a picture, Jack Johnson's none
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/us/artist/3296287" {
			_, _ = w.Write([]byte(`<html><head><meta property="og:image" content="https://is1-ssl.mzstatic.com/image/thumb/AMCArtistImages/q.png/1200x630cw.png"></head></html>`))
		}
	}))
	defer site.Close()
	defer func(was string) { appleMusic = was }(appleMusic)
	appleMusic = site.URL

	srv := httptest.NewServer(newServer("secret", "us"))
	defer srv.Close()
	get := func(path string, token string, into any) int {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+path, nil)
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode == http.StatusOK {
			if err := json.NewDecoder(res.Body).Decode(into); err != nil {
				t.Fatal(err)
			}
		}
		return res.StatusCode
	}

	if code := get("/api/search?q=cypis", "wrong", nil); code != http.StatusUnauthorized {
		t.Fatalf("search with a wrong token: %d", code)
	}
	if code := get("/api/lookup?id=1440857781", "wrong", nil); code != http.StatusUnauthorized {
		t.Fatalf("lookup with a wrong token: %d", code)
	}

	var f found
	if code := get("/api/search?q=cypis", "secret", &f); code != http.StatusOK {
		t.Fatalf("search: %d", code)
	}
	if c := called(); len(c) != 1 || !strings.Contains(c[0], "entity=musicArtist%2Calbum%2Csong") {
		t.Fatalf("search should make one iTunes call for all three kinds, made %v", c)
	}
	want := found{
		Songs: []song{
			{ID: "6807348526", Title: "Studentka", Artist: "Cypis", Album: "Studentka - Single",
				Artwork: "https://is1-ssl.mzstatic.com/image/thumb/s.jpg/100x100bb.jpg", AlbumID: "6807348525", ArtistID: "1293307196", Duration: 181.5, Track: 1},
			{ID: "1440650711", Title: "Bohemian Rhapsody", Artist: "Queen", Album: "The Platinum Collection",
				Artwork: "https://is1-ssl.mzstatic.com/image/thumb/q.jpg/100x100bb.jpg", AlbumID: "1440650428", ArtistID: "3296287"},
		},
		Artists: []artist{
			// an album's cover before a song's
			{ID: "1293307196", Name: "Cypis", Genre: "Hip-Hop/Rap", Artwork: "https://is1-ssl.mzstatic.com/image/thumb/a.jpg/100x100bb.jpg"},
			// no Queen album in the answer: one of its songs' covers
			{ID: "3296287", Name: "Queen", Genre: "Rock", Artwork: "https://is1-ssl.mzstatic.com/image/thumb/q.jpg/100x100bb.jpg"},
		},
		Albums: []album{
			{ID: "6807348525", Title: "Studentka - Single", Artist: "Cypis", ArtistID: "1293307196", Artwork: "https://is1-ssl.mzstatic.com/image/thumb/a.jpg/100x100bb.jpg"},
			{ID: "5", Title: "Hits", Artist: "Various Artists"},
		},
	}
	if !reflect.DeepEqual(f, want) {
		t.Fatalf("search:\n got %+v\nwant %+v", f, want)
	}

	for _, bad := range []string{"", "abc", "-1", "1%2C2", "1%26entity%3Dalbum", "99999999999999999999999"} {
		if code := get("/api/lookup?id="+bad, "secret", nil); code != http.StatusBadRequest {
			t.Fatalf("lookup id %q: want 400, got %d", bad, code)
		}
	}
	if c := called(); len(c) != 1 {
		t.Fatalf("a rejected lookup reached iTunes: %v", c)
	}

	var p page
	if code := get("/api/lookup?id=1440857781", "secret", &p); code != http.StatusOK {
		t.Fatalf("lookup: %d", code)
	}
	if p.Name != "In Between Dreams" || p.Artist != "Jack Johnson" || p.ArtistID != "909253" || p.Year != 2005 || p.Genre != "Rock" ||
		len(p.Songs) != 1 || p.Songs[0].ID != "1440857786" || p.Songs[0].Track != 1 || p.Songs[0].Duration != 207.679 {
		t.Fatalf("lookup: %+v", p)
	}
	// an artist's songs come from search, in its order, kept to the artist's own
	var queen page
	if code := get("/api/lookup?id=3296287", "secret", &queen); code != http.StatusOK {
		t.Fatalf("artist lookup: %d", code)
	}
	if c := called(); !strings.Contains(c[len(c)-1], "attribute=artistTerm") || !strings.Contains(c[len(c)-1], "term=Queen") {
		t.Fatalf("artist lookup should search the artist's songs, made %v", c)
	}
	if queen.Name != "Queen" || len(queen.Songs) != 1 || queen.Songs[0].Title != "Bohemian Rhapsody" ||
		queen.Artwork != "https://is1-ssl.mzstatic.com/image/thumb/AMCArtistImages/q.png/1000x1000cc.jpg" {
		t.Fatalf("artist lookup: %+v", queen)
	}
	// none of its songs in the search: the lookup's stay
	var jack page
	if code := get("/api/lookup?id=909253", "secret", &jack); code != http.StatusOK || len(jack.Songs) != 1 || jack.Songs[0].Title != "A Live Cut" || jack.Artwork != "" {
		t.Fatalf("artist lookup without search hits: %d %+v", code, jack)
	}
	if code := get("/api/lookup?id=42", "secret", nil); code != http.StatusNotFound {
		t.Fatalf("lookup of an unknown ID: want 404, got %d", code)
	}
}

// TestSearchMissedSongs checks that a search adds the songs of an artist iTunes listed without them, or of the artist a
// query that finds nothing starts with, and that other searches make one call (#1).
func TestSearchMissedSongs(t *testing.T) {
	var mu sync.Mutex
	var calls []string
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		calls = append(calls, r.URL.Path+"?"+r.URL.RawQuery)
		mu.Unlock()
		q := r.URL.Query()
		switch {
		case q.Get("term") == "gdzie jest bialy wegorz":
			// a cover, and Cypis listed with none of his songs
			_, _ = w.Write([]byte(`{"results":[
				{"wrapperType":"track","artistId":1578855465,"trackId":1,"artistName":"maromaro1337","trackName":"Gdzie Jest Biały Węgorz? (Zejście)"},
				{"wrapperType":"artist","artistId":1578855465,"artistName":"maromaro1337"},
				{"wrapperType":"artist","artistId":1293307196,"artistName":"Cypis"}]}`))
		case q.Get("term") == "queen":
			// an artist named like the query, without songs: listed for its name, not looked up
			_, _ = w.Write([]byte(`{"results":[
				{"wrapperType":"track","artistId":3296287,"trackId":2,"artistName":"Queen","trackName":"Bohemian Rhapsody"},
				{"wrapperType":"artist","artistId":3296287,"artistName":"Queen"},
				{"wrapperType":"artist","artistId":4,"artistName":"Queen Latifah"}]}`))
		case q.Get("term") == "cypis" && q.Get("entity") == "musicArtist":
			// the artist the query starts with wins over iTunes' first
			_, _ = w.Write([]byte(`{"results":[
				{"wrapperType":"artist","artistId":5,"artistName":"Cypisek"},
				{"wrapperType":"artist","artistId":1293307196,"artistName":"Cypis"}]}`))
		case q.Get("id") == "1293307196":
			// the lookup: the artist, its songs, and a song credited to another artist
			_, _ = w.Write([]byte(`{"results":[
				{"wrapperType":"artist","artistId":1293307196,"artistName":"Cypis"},
				{"wrapperType":"track","artistId":1293307196,"trackId":1887537751,"artistName":"Cypis","trackName":"Gdzie Jest Biały Węgorz (Zejście)"},
				{"wrapperType":"track","artistId":1293307196,"trackId":3,"artistName":"Cypis","trackName":"Jeszcze Nie Idziemy Spać"},
				{"wrapperType":"track","artistId":6,"trackId":7,"artistName":"Kubix","trackName":"Nocy Król (feat. Cypis)"}]}`))
		default:
			_, _ = w.Write([]byte(`{"resultCount":0,"results":[]}`))
		}
	}))
	defer stub.Close()
	defer func(was string) { itunes = was }(itunes)
	itunes = stub.URL
	srv := httptest.NewServer(newServer("secret", "pl"))
	defer srv.Close()

	search := func(q string) ([]string, []string) {
		mu.Lock()
		calls = nil
		mu.Unlock()
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/search?q="+url.QueryEscape(q), nil)
		req.Header.Set("Authorization", "Bearer secret")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var f found
		if err := json.NewDecoder(res.Body).Decode(&f); err != nil {
			t.Fatal(err)
		}
		ids := []string{}
		for _, s := range f.Songs {
			ids = append(ids, s.ID)
		}
		mu.Lock()
		defer mu.Unlock()
		return ids, calls
	}

	ids, c := search("gdzie jest bialy wegorz")
	if want := []string{"1887537751", "3", "1"}; !reflect.DeepEqual(ids, want) {
		t.Fatalf("title search: songs %v, want %v (Cypis' own first, then the cover)", ids, want)
	}
	if len(c) != 2 || !strings.Contains(c[1], "id=1293307196") || !strings.Contains(c[1], "country=pl") {
		t.Fatalf("title search should look Cypis up once, made %v", c)
	}

	ids, c = search("Cypis Węgorz")
	if want := []string{"1887537751", "3"}; !reflect.DeepEqual(ids, want) {
		t.Fatalf("artist and title word: songs %v, want %v", ids, want)
	}
	if len(c) != 3 || !strings.Contains(c[1], "entity=musicArtist") || !strings.Contains(c[1]+"&", "term=cypis&") || !strings.Contains(c[2], "id=1293307196") {
		t.Fatalf("artist and title word should search the artist by its first word, then look it up, made %v", c)
	}

	for _, q := range []string{"queen", "nothing"} {
		if _, c := search(q); len(c) != 1 {
			t.Fatalf("%q should make one call, made %v", q, c)
		}
	}
}
