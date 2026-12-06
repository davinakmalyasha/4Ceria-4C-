package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// TestMeCountsScopes pins GET /api/me/counts against the list scopes it
// replaces: active_projects counts the caller's own-scope projects minus
// terminal states, feed_count counts the bidding-board scope (seeded
// projects of other owners make the exact total environment-specific, so
// it is asserted as a floor), and a plain user has no pending-bid scope.
func TestMeCountsScopes(t *testing.T) {
	pool := testPool(t)
	// Registered first so it runs LAST (cleanups are LIFO): the per-user
	// cleanups below delete rows while the pool is still open.
	t.Cleanup(pool.Close)
	ctx := t.Context()

	insertUser := func(name, username, email, code string) int64 {
		t.Helper()
		var id int64
		err := pool.QueryRow(ctx, `INSERT INTO users (name, username, email, password, role_type, unique_code, created_at, updated_at)
			VALUES ($1, $2, $3, 'x', 'user', $4, NOW(), NOW()) RETURNING id`, name, username, email, code).Scan(&id)
		if err != nil {
			t.Fatalf("seed user %s: %v", email, err)
		}
		t.Cleanup(func() {
			// Registered after the pool's own cleanup (cleanups run LIFO, so
			// this runs while the pool is still open) — deleting projects
			// first, then the user they reference. A fresh background context:
			// t.Context() is already cancelled when cleanups run.
			cleanupCtx := context.Background()
			_, _ = pool.Exec(cleanupCtx, `DELETE FROM projects WHERE user_id = $1`, id)
			_, _ = pool.Exec(cleanupCtx, `DELETE FROM users WHERE id = $1`, id)
		})
		return id
	}

	ownerID := insertUser("Counts Owner", "countsownt1", "countsowner@example.test", "CNTOW1")
	otherID := insertUser("Counts Other", "countsoth1", "countsother@example.test", "CNTOT1")

	insertProject := func(userID int64, title, status string) {
		t.Helper()
		if _, err := pool.Exec(ctx, `INSERT INTO projects (user_id, title, status) VALUES ($1, $2, $3)`, userID, title, status); err != nil {
			t.Fatalf("seed project %q: %v", title, err)
		}
	}
	insertProject(ownerID, "Counts Open", "open")
	insertProject(ownerID, "Counts Done", "completed")
	insertProject(otherID, "Counts Theirs", "open")

	req := httptest.NewRequest(http.MethodGet, "/api/me/counts", nil)
	req = req.WithContext(withCaller(req.Context(), &roadmapCaller{id: ownerID, role: "user"}))
	rec := httptest.NewRecorder()
	MeCountsHandler(pool)(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("counts = %d %s", rec.Code, rec.Body.String())
	}

	var body struct {
		ActiveProjects int64 `json:"active_projects"`
		FeedCount      int64 `json:"feed_count"`
		MyBidsPending  int64 `json:"my_bids_pending"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode counts: %v (%s)", err, rec.Body.String())
	}
	if body.ActiveProjects != 1 {
		t.Errorf("active_projects = %d, want 1 (open own project only)", body.ActiveProjects)
	}
	if body.FeedCount < 1 {
		t.Errorf("feed_count = %d, want >= 1 (the other owner's open project is in the feed scope)", body.FeedCount)
	}
	if body.MyBidsPending != 0 {
		t.Errorf("my_bids_pending = %d, want 0 for a plain user", body.MyBidsPending)
	}
}
