package httpapi

import (
	"log/slog"
	"net/http"
	"strconv"

	"github.com/davinakmalyasha/4ceria/internal/jsonwire"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MeCountsHandler serves `GET /api/me/counts`.
//
// The dashboard shell needs three badge numbers on every tab; deriving them
// used to mean shipping the whole project/feed/bid lists to count rows in
// the browser. This endpoint answers with three COUNT queries in the exact
// same scopes the lists use (projectListScopeWhere + the my-bids profile
// scope), so a badge costs a count, not a payload.
//
//	active_projects  projects in the caller's own/hired scope whose status
//	                 is neither completed nor cancelled (the previous
//	                 client-side filter over ?all=true, now uncapped)
//	feed_count       projects in the bidding-board feed scope, capped at
//	                 the feed's 50-row page — the badge counts what the
//	                 board can show, exactly as feed.length did before
//	my_bids_pending  the caller's bids awaiting action (pending/invited)
func MeCountsHandler(pool *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		caller, ok := CallerFrom(r.Context())
		if !ok {
			message(w, http.StatusUnauthorized, "Unauthenticated.")
			return
		}
		ctx := r.Context()

		viewer, err := loadViewer(ctx, pool, caller)
		if err != nil {
			slog.Error("me.counts: viewer", "error", err)
			gateError(w, err)
			return
		}

		count := func(where string, args []any) (int64, error) {
			var total int64
			err := pool.QueryRow(ctx, `SELECT count(*) FROM projects p`+where, args...).Scan(&total)
			return total, err
		}

		// Active projects in the caller's own/hired scope.
		activeWhere, activeArgs := projectListScopeWhere(viewer, false)
		activeArgs = append(activeArgs, "completed", "cancelled")
		activeCond := "p.status::text NOT IN ($" + strconv.Itoa(len(activeArgs)-1) + ", $" + strconv.Itoa(len(activeArgs)) + ")"
		if activeWhere == "" {
			activeWhere = " WHERE " + activeCond
		} else {
			activeWhere += " AND " + activeCond
		}
		activeProjects, err := count(activeWhere, activeArgs)
		if err != nil {
			slog.Error("me.counts: active projects", "error", err)
			serverError(w)
			return
		}

		// Feed scope, capped at the board's page size.
		feedWhereStr, feedArgs := projectListScopeWhere(viewer, true)
		feedTotal, err := count(feedWhereStr, feedArgs)
		if err != nil {
			slog.Error("me.counts: feed", "error", err)
			serverError(w)
			return
		}
		if feedTotal > 50 {
			feedTotal = 50
		}

		// Pending bids in the caller's professional scope (0 without one).
		var myBidsPending int64
		if role, known := myBidRoles[caller.RoleType()]; known {
			var profileID int64
			perr := pool.QueryRow(ctx, `SELECT id FROM `+role.profileTable+` WHERE user_id = $1 LIMIT 1`,
				caller.UserID()).Scan(&profileID)
			if perr == nil {
				err = pool.QueryRow(ctx, `SELECT count(*) FROM bids
					WHERE role::text = $1 AND `+role.profileID+` = $2
					  AND status::text IN ('pending', 'invited')`,
					caller.RoleType(), profileID).Scan(&myBidsPending)
				if err != nil {
					slog.Error("me.counts: my bids", "error", err)
					serverError(w)
					return
				}
			} else if !isNoRows(perr) {
				slog.Error("me.counts: bid profile", "error", perr)
				serverError(w)
				return
			}
		}

		payload := jsonwire.NewObject()
		payload.Set("active_projects", activeProjects)
		payload.Set("feed_count", feedTotal)
		payload.Set("my_bids_pending", myBidsPending)
		writeJSON(w, http.StatusOK, payload)
	}
}
