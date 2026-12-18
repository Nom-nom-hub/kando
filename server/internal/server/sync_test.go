package server

import (
	"net/http"
	"testing"
	"time"
)

type syncBoardResponse struct {
	Board             map[string]any `json:"board"`
	Revision          int            `json:"revision"`
	Stale             bool           `json:"stale"`
	UpdatedBy         string         `json:"updatedBy"`
	PreviousUpdatedBy string         `json:"previousUpdatedBy"`
	Conflicts         []struct {
		Kind    string `json:"kind"`
		ID      string `json:"id"`
		Title   string `json:"title"`
		Message string `json:"message"`
	} `json:"conflicts"`
}

func syncTestBoard(id string) map[string]any {
	fixture := boardFixture(id, "Sync board", "workspace")
	list := fixture["lists"].([]any)[0].(map[string]any)
	card1 := list["cards"].([]any)[0].(map[string]any)
	card2 := map[string]any{
		"id": "card-2", "title": "Second card", "comments": []any{}, "activity": []any{},
		"updatedAt": "2026-12-16T00:00:00.000Z",
	}
	list["cards"] = []any{card1, card2}
	list["updatedAt"] = "2026-12-16T00:00:00.000Z"
	list2 := map[string]any{
		"id": "list-2", "title": "Doing", "cards": []any{},
		"updatedAt": "2026-12-16T00:00:00.000Z",
	}
	fixture["lists"] = []any{list, list2}
	return fixture
}

func syncBoardCard(t *testing.T, board map[string]any, cardID string) map[string]any {
	t.Helper()
	for _, rawList := range board["lists"].([]any) {
		list := rawList.(map[string]any)
		for _, rawCard := range list["cards"].([]any) {
			card := rawCard.(map[string]any)
			if card["id"] == cardID {
				return card
			}
		}
	}
	t.Fatalf("card %s not found in board", cardID)
	return nil
}

func syncBoardList(t *testing.T, board map[string]any, listID string) map[string]any {
	t.Helper()
	for _, rawList := range board["lists"].([]any) {
		list := rawList.(map[string]any)
		if list["id"] == listID {
			return list
		}
	}
	t.Fatalf("list %s not found in board", listID)
	return nil
}

func syncCardUpsert(card map[string]any, listID string, index int) map[string]any {
	return map[string]any{
		"id":            card["id"],
		"op":            "upsert",
		"card":          card,
		"listId":        listID,
		"index":         index,
		"baseUpdatedAt": card["updatedAt"],
	}
}

func TestPerCardSyncMergesDifferentCardsAndMoves(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	bob := env.client()
	bob.login("bob@example.com", "password123")
	admin.must("POST", "/api/boards", map[string]any{"board": syncTestBoard("board-sync")}, http.StatusCreated)
	base := boardFromRaw(t, admin.sync().State.Boards[0])
	card1Version := syncBoardCard(t, base, "card-1")["updatedAt"]
	card2Version := syncBoardCard(t, base, "card-2")["updatedAt"]
	env.clock.Advance(time.Minute)

	// Alice edits card-1 and Bob concurrently edits card-2 from the same base.
	aliceCard := cloneMap(t, syncBoardCard(t, base, "card-1"))
	aliceCard["title"] = "Alice title"
	aliceResp := decode[syncBoardResponse](t, admin.must("PUT", "/api/boards/board-sync", map[string]any{
		"changes":      map[string]any{"cards": []any{syncCardUpsert(aliceCard, "list-1", 0)}},
		"baseRevision": 1,
	}, http.StatusOK))
	if aliceResp.Revision != 2 || aliceResp.Stale || len(aliceResp.Conflicts) != 0 {
		t.Fatalf("alice update response: %+v", aliceResp)
	}
	if got := syncBoardCard(t, aliceResp.Board, "card-1")["title"]; got != "Alice title" {
		t.Fatalf("alice card title = %v", got)
	}
	aliceCardVersion := syncBoardCard(t, aliceResp.Board, "card-1")["updatedAt"]
	if aliceCardVersion == card1Version {
		t.Fatalf("server did not bump card-1 version: %v", aliceCardVersion)
	}

	bobCard := cloneMap(t, syncBoardCard(t, base, "card-2"))
	bobCard["title"] = "Bob title"
	bobResp := decode[syncBoardResponse](t, bob.must("PUT", "/api/boards/board-sync", map[string]any{
		"changes":      map[string]any{"cards": []any{syncCardUpsert(bobCard, "list-1", 1)}},
		"baseRevision": 1,
	}, http.StatusOK))
	if bobResp.Revision != 3 || bobResp.Stale || len(bobResp.Conflicts) != 0 {
		t.Fatalf("bob update response: %+v", bobResp)
	}
	if got := syncBoardCard(t, bobResp.Board, "card-1")["title"]; got != "Alice title" {
		t.Fatalf("bob stale write erased Alice's card edit: %v", got)
	}
	if got := syncBoardCard(t, bobResp.Board, "card-2")["title"]; got != "Bob title" {
		t.Fatalf("bob card title = %v", got)
	}
	if got := syncBoardCard(t, bobResp.Board, "card-1")["updatedAt"]; got != aliceCardVersion {
		t.Fatalf("unchanged card-1 version moved from %v to %v", aliceCardVersion, got)
	}
	if got := syncBoardCard(t, bobResp.Board, "card-2")["updatedAt"]; got == card2Version {
		t.Fatalf("server did not bump card-2 version: %v", got)
	}

	// Both clients now move a different card to list-2 from the same base.
	baseMove := boardFromRaw(t, bob.sync().State.Boards[0])
	aliceMoveCard := cloneMap(t, syncBoardCard(t, baseMove, "card-1"))
	aliceMoveResp := decode[syncBoardResponse](t, admin.must("PUT", "/api/boards/board-sync", map[string]any{
		"changes":      map[string]any{"cards": []any{syncCardUpsert(aliceMoveCard, "list-2", 0)}},
		"baseRevision": 3,
	}, http.StatusOK))
	if aliceMoveResp.Revision != 4 || len(aliceMoveResp.Conflicts) != 0 {
		t.Fatalf("alice move response: %+v", aliceMoveResp)
	}
	bobMoveCard := cloneMap(t, syncBoardCard(t, baseMove, "card-2"))
	bobMoveResp := decode[syncBoardResponse](t, bob.must("PUT", "/api/boards/board-sync", map[string]any{
		"changes":      map[string]any{"cards": []any{syncCardUpsert(bobMoveCard, "list-2", 0)}},
		"baseRevision": 3,
	}, http.StatusOK))
	if bobMoveResp.Revision != 5 || bobMoveResp.Stale || len(bobMoveResp.Conflicts) != 0 {
		t.Fatalf("bob move response: %+v", bobMoveResp)
	}
	list2 := syncBoardList(t, bobMoveResp.Board, "list-2")
	moved := map[string]bool{}
	for _, rawCard := range list2["cards"].([]any) {
		moved[rawCard.(map[string]any)["id"].(string)] = true
	}
	if !moved["card-1"] || !moved["card-2"] {
		t.Fatalf("list-2 cards after concurrent moves: %v", list2["cards"])
	}
	if cards := syncBoardList(t, bobMoveResp.Board, "list-1")["cards"].([]any); len(cards) != 0 {
		t.Fatalf("list-1 cards after moves: %v", cards)
	}
}

func TestPerCardSyncSameCardConflictKeepsOtherCardChange(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	bob := env.client()
	bob.login("bob@example.com", "password123")
	admin.must("POST", "/api/boards", map[string]any{"board": syncTestBoard("board-conflict")}, http.StatusCreated)
	base := boardFromRaw(t, admin.sync().State.Boards[0])
	env.clock.Advance(time.Minute)

	aliceCard := cloneMap(t, syncBoardCard(t, base, "card-1"))
	aliceCard["title"] = "Alice edit"
	admin.must("PUT", "/api/boards/board-conflict", map[string]any{
		"changes":      map[string]any{"cards": []any{syncCardUpsert(aliceCard, "list-1", 0)}},
		"baseRevision": 1,
	}, http.StatusOK)

	bobStale := cloneMap(t, syncBoardCard(t, base, "card-1"))
	bobStale["title"] = "Bob stale overwrite"
	bobOther := cloneMap(t, syncBoardCard(t, base, "card-2"))
	bobOther["title"] = "Bob second card"
	resp := decode[syncBoardResponse](t, bob.must("PUT", "/api/boards/board-conflict", map[string]any{
		"changes": map[string]any{"cards": []any{
			syncCardUpsert(bobStale, "list-1", 0),
			syncCardUpsert(bobOther, "list-1", 1),
		}},
		"baseRevision": 1,
	}, http.StatusOK))
	if resp.Revision != 3 || !resp.Stale || resp.PreviousUpdatedBy != "Alice Admin" {
		t.Fatalf("conflict response: %+v", resp)
	}
	if len(resp.Conflicts) != 1 || resp.Conflicts[0].Kind != "card" || resp.Conflicts[0].ID != "card-1" {
		t.Fatalf("conflicts = %+v, want one card conflict for card-1", resp.Conflicts)
	}
	if resp.Conflicts[0].Message != "“Alice edit” was changed by someone else. The latest version was reloaded." {
		t.Fatalf("conflict message = %q", resp.Conflicts[0].Message)
	}
	if got := syncBoardCard(t, resp.Board, "card-1")["title"]; got != "Alice edit" {
		t.Fatalf("conflicting card title = %v, want Alice edit", got)
	}
	if got := syncBoardCard(t, resp.Board, "card-2")["title"]; got != "Bob second card" {
		t.Fatalf("non-conflicting card title = %v, want Bob second card", got)
	}

	// Retrying with the reloaded card version succeeds.
	retry := cloneMap(t, syncBoardCard(t, resp.Board, "card-1"))
	retry["title"] = "Bob based on latest"
	retried := decode[syncBoardResponse](t, bob.must("PUT", "/api/boards/board-conflict", map[string]any{
		"changes":      map[string]any{"cards": []any{syncCardUpsert(retry, "list-1", 0)}},
		"baseRevision": resp.Revision,
	}, http.StatusOK))
	if retried.Revision != 4 || len(retried.Conflicts) != 0 || syncBoardCard(t, retried.Board, "card-1")["title"] != "Bob based on latest" {
		t.Fatalf("retry response: %+v", retried)
	}
}

func TestPerListSyncMergesDifferentListsAndReportsListConflict(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	bob := env.client()
	bob.login("bob@example.com", "password123")
	admin.must("POST", "/api/boards", map[string]any{"board": syncTestBoard("board-lists")}, http.StatusCreated)
	base := boardFromRaw(t, admin.sync().State.Boards[0])
	list1 := syncBoardList(t, base, "list-1")
	list2 := syncBoardList(t, base, "list-2")
	env.clock.Advance(time.Minute)

	aliceResp := decode[syncBoardResponse](t, admin.must("PUT", "/api/boards/board-lists", map[string]any{
		"changes": map[string]any{"lists": []any{map[string]any{
			"id": "list-1", "op": "upsert", "list": map[string]any{"id": "list-1", "title": "In progress"},
			"baseUpdatedAt": list1["updatedAt"],
		}}},
		"baseRevision": 1,
	}, http.StatusOK))
	if aliceResp.Revision != 2 || len(aliceResp.Conflicts) != 0 {
		t.Fatalf("alice list rename: %+v", aliceResp)
	}
	aliceListVersion := syncBoardList(t, aliceResp.Board, "list-1")["updatedAt"]
	if aliceListVersion == list1["updatedAt"] {
		t.Fatalf("list-1 version was not bumped: %v", aliceListVersion)
	}
	if got := syncBoardList(t, aliceResp.Board, "list-2")["updatedAt"]; got != list2["updatedAt"] {
		t.Fatalf("unchanged list-2 version moved from %v to %v", list2["updatedAt"], got)
	}

	bobResp := decode[syncBoardResponse](t, bob.must("PUT", "/api/boards/board-lists", map[string]any{
		"changes": map[string]any{"lists": []any{map[string]any{
			"id": "list-2", "op": "upsert", "list": map[string]any{"id": "list-2", "title": "Done"},
			"baseUpdatedAt": list2["updatedAt"],
		}}},
		"baseRevision": 1,
	}, http.StatusOK))
	if bobResp.Revision != 3 || bobResp.Stale || len(bobResp.Conflicts) != 0 {
		t.Fatalf("bob list rename: %+v", bobResp)
	}
	if got := syncBoardList(t, bobResp.Board, "list-1")["title"]; got != "In progress" {
		t.Fatalf("list-1 title after concurrent list rename = %v", got)
	}
	if got := syncBoardList(t, bobResp.Board, "list-2")["title"]; got != "Done" {
		t.Fatalf("list-2 title = %v", got)
	}

	staleResp := decode[syncBoardResponse](t, bob.must("PUT", "/api/boards/board-lists", map[string]any{
		"changes": map[string]any{"lists": []any{map[string]any{
			"id": "list-1", "op": "upsert", "list": map[string]any{"id": "list-1", "title": "Bob title"},
			"baseUpdatedAt": list1["updatedAt"],
		}}},
		"baseRevision": 1,
	}, http.StatusOK))
	if staleResp.Revision != 3 || !staleResp.Stale || len(staleResp.Conflicts) != 1 {
		t.Fatalf("stale list rename response: %+v", staleResp)
	}
	conflict := staleResp.Conflicts[0]
	if conflict.Kind != "list" || conflict.ID != "list-1" || conflict.Message != "List “In progress” was changed by someone else and was reloaded." {
		t.Fatalf("list conflict = %+v", conflict)
	}
	if got := syncBoardList(t, staleResp.Board, "list-1")["title"]; got != "In progress" {
		t.Fatalf("conflicting list title = %v", got)
	}
}

func TestLegacyStaleFullBoardMergesPerCardAndConflictsSameCard(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	bob := env.client()
	bob.login("bob@example.com", "password123")
	admin.must("POST", "/api/boards", map[string]any{"board": syncTestBoard("board-legacy")}, http.StatusCreated)
	base := boardFromRaw(t, admin.sync().State.Boards[0])
	env.clock.Advance(time.Minute)

	bobBoard := cloneMap(t, base)
	syncBoardCard(t, bobBoard, "card-1")["title"] = "Bob legacy"
	bobResp := decode[syncBoardResponse](t, bob.must("PUT", "/api/boards/board-legacy", map[string]any{
		"board": bobBoard, "baseRevision": 1,
	}, http.StatusOK))
	if bobResp.Revision != 2 || len(bobResp.Conflicts) != 0 {
		t.Fatalf("bob legacy full write: %+v", bobResp)
	}

	aliceBoard := cloneMap(t, base)
	syncBoardCard(t, aliceBoard, "card-2")["title"] = "Alice legacy"
	aliceResp := decode[syncBoardResponse](t, admin.must("PUT", "/api/boards/board-legacy", map[string]any{
		"board": aliceBoard, "baseRevision": 1,
	}, http.StatusOK))
	if aliceResp.Revision != 3 || aliceResp.Stale || len(aliceResp.Conflicts) != 0 {
		t.Fatalf("alice legacy stale full write: %+v", aliceResp)
	}
	if got := syncBoardCard(t, aliceResp.Board, "card-1")["title"]; got != "Bob legacy" {
		t.Fatalf("legacy stale write erased card-1 edit: %v", got)
	}
	if got := syncBoardCard(t, aliceResp.Board, "card-2")["title"]; got != "Alice legacy" {
		t.Fatalf("legacy stale write lost card-2 edit: %v", got)
	}

	// A stale legacy full write that edits the same card is rejected.
	bobStale := cloneMap(t, base)
	syncBoardCard(t, bobStale, "card-1")["title"] = "Bob legacy overwrite"
	conflictResp := decode[syncBoardResponse](t, bob.must("PUT", "/api/boards/board-legacy", map[string]any{
		"board": bobStale, "baseRevision": 1,
	}, http.StatusOK))
	if conflictResp.Revision != 3 || !conflictResp.Stale || len(conflictResp.Conflicts) != 1 {
		t.Fatalf("legacy same-card conflict response: %+v", conflictResp)
	}
	if conflictResp.Conflicts[0].Kind != "card" || conflictResp.Conflicts[0].ID != "card-1" {
		t.Fatalf("legacy conflict = %+v", conflictResp.Conflicts[0])
	}
	if got := syncBoardCard(t, conflictResp.Board, "card-1")["title"]; got != "Bob legacy" {
		t.Fatalf("legacy conflict overwrote card-1: %v", got)
	}
}
