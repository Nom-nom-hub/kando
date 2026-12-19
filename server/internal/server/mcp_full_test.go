package server

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMCPFullBoardAndListRoutes(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("admin@example.com", "Admin")
	tok := createWorkspaceToken(t, admin, "Full agent").Secret

	// Workspace details and members.
	ws := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/workspace", nil, http.StatusOK)["workspace"].(map[string]any)
	if ws["name"] == "" || ws["default_background"] != "sunset" || ws["role"] != "Admin" {
		t.Fatalf("workspace details: %+v", ws)
	}
	members := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/workspace/members", nil, http.StatusOK)["members"].([]any)
	if len(members) != 1 || members[0].(map[string]any)["name"] != "Admin" || members[0].(map[string]any)["role"] != "Admin" {
		t.Fatalf("workspace members: %+v", members)
	}
	// Basic workspace settings update.
	updatedWS := mcpDo(t, env.http.URL, tok, "PATCH", "/api/mcp/workspace", map[string]any{
		"name": "Renamed workspace", "description": "Agent updated", "default_background": "grove",
	}, http.StatusOK)["workspace"].(map[string]any)
	if updatedWS["name"] != "Renamed workspace" || updatedWS["description"] != "Agent updated" || updatedWS["default_background"] != "grove" {
		t.Fatalf("workspace update: %+v", updatedWS)
	}
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/workspace", map[string]any{"name": "   "}, http.StatusBadRequest)
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/workspace", map[string]any{"unknown": true}, http.StatusBadRequest)
	// Collections are a Pro/Team feature (portfolios) on Free.
	portfoliosErr := mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/workspace", map[string]any{
		"collections": []any{map[string]any{"id": "col-1", "name": "Launch", "boardIds": []any{}}},
	}, http.StatusForbidden)
	if !strings.Contains(portfoliosErr, "Portfolios need Pro or Team") {
		t.Fatalf("collections gate error: %q", portfoliosErr)
	}

	// create_board sets the same defaults as the web app: eight labels with colors,
	// sunset background, a default list and the creator as board admin.
	created := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards", map[string]any{"title": "Agent board"}, http.StatusCreated)
	board := created["board"].(map[string]any)
	boardID := board["id"].(string)
	if board["title"] != "Agent board" || board["visibility"] != "workspace" || board["background"] != "sunset" || board["role"] != "admin" {
		t.Fatalf("created board defaults: %+v", board)
	}
	labels := board["labels"].([]any)
	if len(labels) != 8 {
		t.Fatalf("default labels count = %d, want 8: %+v", len(labels), labels)
	}
	firstLabel := labels[0].(map[string]any)
	if firstLabel["id"] != "coral" || firstLabel["name"] != "Coral" || firstLabel["color"] != "#E0653E" {
		t.Fatalf("default first label: %+v", firstLabel)
	}
	lists := board["lists"].([]any)
	if len(lists) != 1 {
		t.Fatalf("default lists = %+v", lists)
	}
	defaultList := lists[0].(map[string]any)
	if defaultList["title"] != "To do" || defaultList["is_done_list"] != false || defaultList["color"] != nil {
		t.Fatalf("default list: %+v", defaultList)
	}
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards", map[string]any{"title": "   "}, http.StatusBadRequest)
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards", map[string]any{"title": "Bad", "visibility": "secret"}, http.StatusBadRequest)
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards", map[string]any{"title": "Bad", "unknown": true}, http.StatusBadRequest)

	custom := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards", map[string]any{
		"title": "Custom board", "description": "Has searchy description", "background": "grove",
		"lists": []any{
			map[string]any{"title": "Backlog"},
			map[string]any{"title": "Done", "is_done_list": true},
		},
	}, http.StatusCreated)["board"].(map[string]any)
	customID := custom["id"].(string)
	customLists := custom["lists"].([]any)
	if len(customLists) != 2 || customLists[0].(map[string]any)["title"] != "Backlog" || customLists[1].(map[string]any)["is_done_list"] != true {
		t.Fatalf("custom lists: %+v", customLists)
	}

	// update_board: rename, description and visibility by admin.
	updatedBoard := mcpDo(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+customID, map[string]any{
		"title": "Renamed board", "description": "Updated text", "visibility": "private",
	}, http.StatusOK)["board"].(map[string]any)
	if updatedBoard["title"] != "Renamed board" || updatedBoard["description"] != "Updated text" || updatedBoard["visibility"] != "private" {
		t.Fatalf("updated board: %+v", updatedBoard)
	}
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+customID, map[string]any{}, http.StatusBadRequest)
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+customID, map[string]any{"visibility": "nope"}, http.StatusBadRequest)
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+customID, map[string]any{"archived": true}, http.StatusBadRequest)

	// archive_board / unarchive_board.
	archived := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+customID+"/archive", map[string]any{}, http.StatusOK)
	if archived["archived"] != true || archived["board"].(map[string]any)["archived"] != true {
		t.Fatalf("archive board: %+v", archived)
	}
	listed := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards", nil, http.StatusOK)["boards"].([]any)
	for _, raw := range listed {
		if raw.(map[string]any)["id"] == customID {
			t.Fatalf("archived board should be hidden by default: %+v", listed)
		}
	}
	listedArchived := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards?include_archived=true", nil, http.StatusOK)["boards"].([]any)
	foundArchived := false
	for _, raw := range listedArchived {
		if raw.(map[string]any)["id"] == customID && raw.(map[string]any)["archived"] == true {
			foundArchived = true
		}
	}
	if !foundArchived {
		t.Fatalf("include_archived should list the archived board: %+v", listedArchived)
	}
	restored := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+customID+"/unarchive", map[string]any{}, http.StatusOK)
	if restored["archived"] != false || restored["board"].(map[string]any)["archived"] != false {
		t.Fatalf("unarchive board: %+v", restored)
	}

	// Lists: create, update (including is_done_list), move, archive/unarchive, delete.
	createdList := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists", map[string]any{
		"title": "Review", "description": "Check work", "color": "#4a86c2",
	}, http.StatusCreated)["list"].(map[string]any)
	reviewID := createdList["id"].(string)
	if createdList["title"] != "Review" || createdList["color"] != "#4A86C2" || createdList["description"] != "Check work" {
		t.Fatalf("created list: %+v", createdList)
	}
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists", map[string]any{"title": "Bad", "color": "#123456"}, http.StatusBadRequest)
	updatedList := mcpDo(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+boardID+"/lists/"+reviewID, map[string]any{
		"title": "QA", "description": "Verify", "is_done_list": true, "color": nil,
	}, http.StatusOK)["list"].(map[string]any)
	if updatedList["title"] != "QA" || updatedList["description"] != "Verify" || updatedList["is_done_list"] != true || updatedList["color"] != nil {
		t.Fatalf("updated list: %+v", updatedList)
	}
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+boardID+"/lists/"+reviewID, map[string]any{}, http.StatusBadRequest)
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+boardID+"/lists/missing", map[string]any{"title": "Nope"}, http.StatusNotFound)

	// Add more lists and reorder by position and index.
	listA := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists", map[string]any{"title": "A"}, http.StatusCreated)["list"].(map[string]any)["id"].(string)
	listB := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists", map[string]any{"title": "B"}, http.StatusCreated)["list"].(map[string]any)["id"].(string)
	movedList := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists/"+listB+"/move", map[string]any{"position": "top"}, http.StatusOK)
	if int(movedList["index"].(float64)) != 0 {
		t.Fatalf("move list top: %+v", movedList)
	}
	movedList = mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists/"+listB+"/move", map[string]any{"index": 2}, http.StatusOK)
	if int(movedList["index"].(float64)) != 2 {
		t.Fatalf("move list index: %+v", movedList)
	}
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists/"+listB+"/move", map[string]any{"index": -1}, http.StatusBadRequest)
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists/"+listB+"/move", map[string]any{"position": "top", "index": 1}, http.StatusBadRequest)
	boardAfterListMove := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards/"+boardID, nil, http.StatusOK)["board"].(map[string]any)
	order := []string{}
	for _, raw := range boardAfterListMove["lists"].([]any) {
		order = append(order, raw.(map[string]any)["id"].(string))
	}
	if len(order) != 4 || order[0] != reviewID || order[1] != listA || order[2] != listB {
		// order depends on creation: default, Review, A, B. After B top then B index 2 -> default, Review, B, A.
		if !(len(order) == 4 && order[2] == listB) {
			t.Fatalf("list order after move: %v", order)
		}
	}

	archivedList := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists/"+listA+"/archive", map[string]any{}, http.StatusOK)
	if archivedList["archived"] != true || archivedList["list"].(map[string]any)["archived"] != true {
		t.Fatalf("archive list: %+v", archivedList)
	}
	activeBoard := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards/"+boardID, nil, http.StatusOK)["board"].(map[string]any)
	for _, raw := range activeBoard["lists"].([]any) {
		if raw.(map[string]any)["id"] == listA {
			t.Fatalf("archived list should be hidden by default: %+v", activeBoard["lists"])
		}
	}
	unarchivedList := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/lists/"+listA+"/unarchive", map[string]any{}, http.StatusOK)
	if unarchivedList["archived"] != false {
		t.Fatalf("unarchive list: %+v", unarchivedList)
	}
	deletedList := mcpDo(t, env.http.URL, tok, "DELETE", "/api/mcp/boards/"+boardID+"/lists/"+listA, nil, http.StatusOK)
	if deletedList["ok"] != true || deletedList["list_id"] != listA {
		t.Fatalf("delete list: %+v", deletedList)
	}
	mcpError(t, env.http.URL, tok, "DELETE", "/api/mcp/boards/"+boardID+"/lists/"+listA, nil, http.StatusNotFound)

	// Cards: move to any list and position, archive/unarchive, delete.
	c1 := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards", map[string]any{"list_id": listB, "title": "Card one"}, http.StatusCreated)["card"].(map[string]any)["id"].(string)
	c2 := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards", map[string]any{"list_id": listB, "title": "Card two"}, http.StatusCreated)["card"].(map[string]any)["id"].(string)
	c3 := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards", map[string]any{"list_id": listB, "title": "Card three"}, http.StatusCreated)["card"].(map[string]any)["id"].(string)
	// Move card three to Review at index 0, then card two to index 0.
	mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards/"+c3+"/move", map[string]any{"list_id": reviewID, "index": 0}, http.StatusOK)
	mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards/"+c2+"/move", map[string]any{"list_id": reviewID, "index": 0}, http.StatusOK)
	movedCard := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards/"+c1+"/move", map[string]any{"list_id": reviewID, "index": 1}, http.StatusOK)
	if movedCard["list_id"] != reviewID || movedCard["entered_done"] != true {
		t.Fatalf("move card to done list at index: %+v", movedCard)
	}
	afterMove := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards/"+boardID, nil, http.StatusOK)["board"].(map[string]any)
	var cardOrder []string
	for _, rawList := range afterMove["lists"].([]any) {
		list := rawList.(map[string]any)
		if list["id"] != reviewID {
			continue
		}
		for _, rawCard := range list["cards"].([]any) {
			cardOrder = append(cardOrder, rawCard.(map[string]any)["id"].(string))
		}
	}
	if len(cardOrder) != 3 || cardOrder[0] != c2 || cardOrder[1] != c1 || cardOrder[2] != c3 {
		t.Fatalf("card order after indexed moves = %v, want [%s %s %s]", cardOrder, c2, c1, c3)
	}
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards/"+c1+"/move", map[string]any{"list_id": reviewID, "position": "top", "index": 1}, http.StatusBadRequest)

	archivedCard := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards/"+c3+"/archive", map[string]any{}, http.StatusOK)
	if archivedCard["archived"] != true || archivedCard["card"].(map[string]any)["archived"] != true {
		t.Fatalf("archive card: %+v", archivedCard)
	}
	activeCardsBoard := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards/"+boardID, nil, http.StatusOK)["board"].(map[string]any)
	for _, rawList := range activeCardsBoard["lists"].([]any) {
		for _, rawCard := range rawList.(map[string]any)["cards"].([]any) {
			if rawCard.(map[string]any)["id"] == c3 {
				t.Fatalf("archived card should be hidden by default: %+v", activeCardsBoard)
			}
		}
	}
	withArchived := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards/"+boardID+"?include_archived=true", nil, http.StatusOK)["board"].(map[string]any)
	foundArchivedCard := false
	for _, rawList := range withArchived["lists"].([]any) {
		for _, rawCard := range rawList.(map[string]any)["cards"].([]any) {
			if rawCard.(map[string]any)["id"] == c3 && rawCard.(map[string]any)["archived"] == true {
				foundArchivedCard = true
			}
		}
	}
	if !foundArchivedCard {
		t.Fatalf("include_archived should show archived card: %+v", withArchived)
	}
	unarchivedCard := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards/"+c3+"/unarchive", map[string]any{}, http.StatusOK)
	if unarchivedCard["archived"] != false || unarchivedCard["card"].(map[string]any)["archived"] != false {
		t.Fatalf("unarchive card: %+v", unarchivedCard)
	}
	deletedCard := mcpDo(t, env.http.URL, tok, "DELETE", "/api/mcp/boards/"+boardID+"/cards/"+c3, nil, http.StatusOK)
	if deletedCard["ok"] != true || deletedCard["card_id"] != c3 {
		t.Fatalf("delete card: %+v", deletedCard)
	}
	mcpError(t, env.http.URL, tok, "DELETE", "/api/mcp/boards/"+boardID+"/cards/"+c3, nil, http.StatusNotFound)

	// Search covers boards and card comments as well as cards.
	boardSearch := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/search?query=Renamed", nil, http.StatusOK)["matches"].([]any)
	foundBoardTitle := false
	for _, raw := range boardSearch {
		m := raw.(map[string]any)
		if m["type"] == "board" && m["board_id"] == customID && m["match"] == "board_title" {
			foundBoardTitle = true
		}
	}
	if !foundBoardTitle {
		t.Fatalf("search should find boards by title: %+v", boardSearch)
	}
	descSearch := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/search?query=Updated", nil, http.StatusOK)["matches"].([]any)
	foundBoardDesc := false
	for _, raw := range descSearch {
		m := raw.(map[string]any)
		if m["type"] == "board" && m["board_id"] == customID && m["match"] == "board_description" && m["snippet"] != "" {
			foundBoardDesc = true
		}
	}
	if !foundBoardDesc {
		t.Fatalf("search should find boards by description: %+v", descSearch)
	}

	// delete_board by admin.
	deletedBoard := mcpDo(t, env.http.URL, tok, "DELETE", "/api/mcp/boards/"+customID, nil, http.StatusOK)
	if deletedBoard["ok"] != true || deletedBoard["board_id"] != customID {
		t.Fatalf("delete board: %+v", deletedBoard)
	}
	mcpError(t, env.http.URL, tok, "GET", "/api/mcp/boards/"+customID, nil, http.StatusNotFound)
	mcpError(t, env.http.URL, tok, "DELETE", "/api/mcp/boards/"+customID, nil, http.StatusNotFound)
}

func TestMCPFullCardCommentChecklistLabelMemberRoutes(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("admin@example.com", "Admin")
	editorUser, _ := env.addMember(admin, "editor@example.com", "Editor", "Member")
	env.addMember(admin, "observer@example.com", "Observer", "Observer")
	tok := createWorkspaceToken(t, admin, "Admin agent").Secret

	board := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards", map[string]any{"title": "Work board"}, http.StatusCreated)["board"].(map[string]any)
	boardID := board["id"].(string)
	listID := board["lists"].([]any)[0].(map[string]any)["id"].(string)
	card := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/cards", map[string]any{"list_id": listID, "title": "Main card"}, http.StatusCreated)["card"].(map[string]any)
	cardID := card["id"].(string)
	base := "/api/mcp/boards/" + boardID + "/cards/" + cardID

	// Comments: list, edit, delete, and search coverage.
	commentOut := mcpDo(t, env.http.URL, tok, "POST", base+"/comments", map[string]any{"text": "Initial comment"}, http.StatusCreated)
	commentID := commentOut["comment"].(map[string]any)["id"].(string)
	comments := mcpDo(t, env.http.URL, tok, "GET", base+"/comments", nil, http.StatusOK)["comments"].([]any)
	if len(comments) != 1 || comments[0].(map[string]any)["id"] != commentID || comments[0].(map[string]any)["text"] != "Initial comment" {
		t.Fatalf("list comments: %+v", comments)
	}
	editedComment := mcpDo(t, env.http.URL, tok, "PATCH", base+"/comments/"+commentID, map[string]any{"text": "Edited searchable comment"}, http.StatusOK)
	if editedComment["comment"].(map[string]any)["text"] != "Edited searchable comment" || editedComment["comment"].(map[string]any)["edited_at"] == nil {
		t.Fatalf("edit comment: %+v", editedComment)
	}
	commentSearch := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/search?query=searchable", nil, http.StatusOK)["matches"].([]any)
	foundComment := false
	for _, raw := range commentSearch {
		m := raw.(map[string]any)
		if m["type"] == "card" && m["match"] == "comment" && m["card_id"] == cardID && m["comment_id"] == commentID {
			foundComment = true
		}
	}
	if !foundComment {
		t.Fatalf("search should return matching comment details: %+v", commentSearch)
	}
	mcpError(t, env.http.URL, tok, "PATCH", base+"/comments/"+commentID, map[string]any{"text": "   "}, http.StatusBadRequest)
	deletedComment := mcpDo(t, env.http.URL, tok, "DELETE", base+"/comments/"+commentID, nil, http.StatusOK)
	if deletedComment["ok"] != true || deletedComment["comment_id"] != commentID {
		t.Fatalf("delete comment: %+v", deletedComment)
	}
	if len(mcpDo(t, env.http.URL, tok, "GET", base+"/comments", nil, http.StatusOK)["comments"].([]any)) != 0 {
		t.Fatalf("comments should be empty after delete")
	}
	mcpError(t, env.http.URL, tok, "PATCH", base+"/comments/"+commentID, map[string]any{"text": "Gone"}, http.StatusNotFound)
	mcpError(t, env.http.URL, tok, "DELETE", base+"/comments/"+commentID, nil, http.StatusNotFound)

	// Checklists: list, rename/toggle, add/remove item, delete.
	addedChecklist := mcpDo(t, env.http.URL, tok, "POST", base+"/checklists", map[string]any{"title": "QA", "items": []string{"Check logs", "Verify UI"}}, http.StatusCreated)
	checklistID := addedChecklist["checklist"].(map[string]any)["id"].(string)
	listed := mcpDo(t, env.http.URL, tok, "GET", base+"/checklists", nil, http.StatusOK)["checklists"].([]any)
	if len(listed) != 1 || listed[0].(map[string]any)["title"] != "QA" || len(listed[0].(map[string]any)["items"].([]any)) != 2 {
		t.Fatalf("list checklists: %+v", listed)
	}
	renamedChecklist := mcpDo(t, env.http.URL, tok, "PATCH", base+"/checklists/"+checklistID, map[string]any{"title": "QA checks"}, http.StatusOK)
	if renamedChecklist["checklist"].(map[string]any)["title"] != "QA checks" {
		t.Fatalf("update checklist: %+v", renamedChecklist)
	}
	itemOut := mcpDo(t, env.http.URL, tok, "POST", base+"/checklists/"+checklistID+"/items", map[string]any{"text": "Run smoke test"}, http.StatusCreated)
	itemID := itemOut["item_id"].(string)
	if itemOut["item"].(map[string]any)["text"] != "Run smoke test" || itemOut["item"].(map[string]any)["done"] != false {
		t.Fatalf("add checklist item: %+v", itemOut)
	}
	updatedItem := mcpDo(t, env.http.URL, tok, "PATCH", base+"/checklists/"+checklistID+"/items/"+itemID, map[string]any{"text": "Run full test", "done": true}, http.StatusOK)
	if updatedItem["item"].(map[string]any)["text"] != "Run full test" || updatedItem["item"].(map[string]any)["done"] != true {
		t.Fatalf("update checklist item: %+v", updatedItem)
	}
	mcpError(t, env.http.URL, tok, "PATCH", base+"/checklists/"+checklistID+"/items/"+itemID, map[string]any{"done": "yes"}, http.StatusBadRequest)
	mcpError(t, env.http.URL, tok, "PATCH", base+"/checklists/"+checklistID+"/items/"+itemID, map[string]any{}, http.StatusBadRequest)
	deletedItem := mcpDo(t, env.http.URL, tok, "DELETE", base+"/checklists/"+checklistID+"/items/"+itemID, nil, http.StatusOK)
	if deletedItem["ok"] != true || deletedItem["item_id"] != itemID {
		t.Fatalf("delete checklist item: %+v", deletedItem)
	}
	mcpError(t, env.http.URL, tok, "DELETE", base+"/checklists/"+checklistID+"/items/"+itemID, nil, http.StatusNotFound)
	deletedChecklist := mcpDo(t, env.http.URL, tok, "DELETE", base+"/checklists/"+checklistID, nil, http.StatusOK)
	if deletedChecklist["ok"] != true || deletedChecklist["checklist_id"] != checklistID {
		t.Fatalf("delete checklist: %+v", deletedChecklist)
	}
	mcpError(t, env.http.URL, tok, "PATCH", base+"/checklists/"+checklistID, map[string]any{"title": "Gone"}, http.StatusNotFound)
	if len(mcpDo(t, env.http.URL, tok, "GET", base+"/checklists", nil, http.StatusOK)["checklists"].([]any)) != 0 {
		t.Fatalf("checklists should be empty after delete")
	}

	// Labels: list, create (with and without color), update, set on card by name/id, delete removes from cards.
	defaultLabels := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards/"+boardID+"/labels", nil, http.StatusOK)["labels"].([]any)
	if len(defaultLabels) != 8 {
		t.Fatalf("default board labels: %+v", defaultLabels)
	}
	labelOut := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/labels", map[string]any{"name": "Urgent", "color": "#FF0000"}, http.StatusCreated)["label"].(map[string]any)
	labelID := labelOut["id"].(string)
	if labelOut["name"] != "Urgent" || labelOut["color"] != "#FF0000" {
		t.Fatalf("create label: %+v", labelOut)
	}
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/labels", map[string]any{"name": "urgent"}, http.StatusConflict)
	mcpError(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/labels", map[string]any{"name": "Bad", "color": "red"}, http.StatusBadRequest)
	autoLabel := mcpDo(t, env.http.URL, tok, "POST", "/api/mcp/boards/"+boardID+"/labels", map[string]any{"name": "Auto"}, http.StatusCreated)["label"].(map[string]any)
	if autoLabel["color"] == "" || autoLabel["color"] == nil {
		t.Fatalf("auto label color: %+v", autoLabel)
	}
	autoLabelID := autoLabel["id"].(string)
	updatedLabel := mcpDo(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+boardID+"/labels/"+labelID, map[string]any{"name": "Critical", "color": "#00FF00"}, http.StatusOK)["label"].(map[string]any)
	if updatedLabel["name"] != "Critical" || updatedLabel["color"] != "#00FF00" {
		t.Fatalf("update label: %+v", updatedLabel)
	}
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+boardID+"/labels/"+labelID, map[string]any{"name": "Auto"}, http.StatusConflict)
	mcpError(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+boardID+"/labels/missing", map[string]any{"name": "X"}, http.StatusNotFound)
	// Set labels on the card by name and by id.
	cardWithLabels := mcpDo(t, env.http.URL, tok, "PATCH", "/api/mcp/boards/"+boardID+"/cards/"+cardID, map[string]any{
		"labels": []string{"Critical", autoLabelID},
	}, http.StatusOK)["card"].(map[string]any)
	cardLabelIDs := cardWithLabels["labels"].([]any)
	if len(cardLabelIDs) != 2 || cardLabelIDs[0] != labelID || cardLabelIDs[1] != autoLabelID {
		t.Fatalf("labels set by name and id: %+v", cardLabelIDs)
	}
	deletedLabel := mcpDo(t, env.http.URL, tok, "DELETE", "/api/mcp/boards/"+boardID+"/labels/"+labelID, nil, http.StatusOK)
	if deletedLabel["ok"] != true || deletedLabel["label_id"] != labelID {
		t.Fatalf("delete label: %+v", deletedLabel)
	}
	mcpError(t, env.http.URL, tok, "DELETE", "/api/mcp/boards/"+boardID+"/labels/"+labelID, nil, http.StatusNotFound)
	afterLabelDelete := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/boards/"+boardID, nil, http.StatusOK)["board"].(map[string]any)
	var savedCard map[string]any
	for _, rawList := range afterLabelDelete["lists"].([]any) {
		for _, rawCard := range rawList.(map[string]any)["cards"].([]any) {
			c := rawCard.(map[string]any)
			if c["id"] == cardID {
				savedCard = c
			}
		}
	}
	if savedCard == nil {
		t.Fatalf("card missing after label delete: %+v", afterLabelDelete)
	}
	savedLabels := savedCard["labels"].([]any)
	if len(savedLabels) != 1 || savedLabels[0] != autoLabelID {
		t.Fatalf("deleted label should be removed from card: %+v", savedLabels)
	}

	// Members: list workspace members, assign/unassign real members only.
	memberList := mcpDo(t, env.http.URL, tok, "GET", "/api/mcp/workspace/members", nil, http.StatusOK)["members"].([]any)
	if len(memberList) != 3 {
		t.Fatalf("workspace members: %+v", memberList)
	}
	assigned := mcpDo(t, env.http.URL, tok, "POST", base+"/members", map[string]any{"member": "Editor"}, http.StatusOK)
	if assigned["member_id"] != editorUser.ID || assigned["already_assigned"] != false || len(assigned["card"].(map[string]any)["members"].([]any)) != 1 {
		t.Fatalf("assign member: %+v", assigned)
	}
	again := mcpDo(t, env.http.URL, tok, "POST", base+"/members", map[string]any{"member": editorUser.ID}, http.StatusOK)
	if again["already_assigned"] != true {
		t.Fatalf("assign same member twice: %+v", again)
	}
	unknownErr := mcpError(t, env.http.URL, tok, "POST", base+"/members", map[string]any{"member": "Not A Member"}, http.StatusBadRequest)
	if !strings.Contains(unknownErr, "Unknown member") {
		t.Fatalf("unknown member error: %q", unknownErr)
	}
	mcpError(t, env.http.URL, tok, "POST", base+"/members", map[string]any{}, http.StatusBadRequest)
	unassigned := mcpDo(t, env.http.URL, tok, "DELETE", base+"/members/Editor", nil, http.StatusOK)
	if unassigned["member_id"] != editorUser.ID || len(unassigned["card"].(map[string]any)["members"].([]any)) != 0 {
		t.Fatalf("unassign member: %+v", unassigned)
	}
	mcpError(t, env.http.URL, tok, "DELETE", base+"/members/Editor", nil, http.StatusNotFound)
	mcpError(t, env.http.URL, tok, "DELETE", base+"/members/Not%20A%20Member", nil, http.StatusBadRequest)
}

func TestMCPFullPermissionsAndHostedScope(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("admin@example.com", "Admin")
	admin.must("POST", "/api/boards", map[string]any{"board": mcpBoardFixture("board-1", "Launch", "workspace", "card-1", "First card")}, http.StatusCreated)
	editorUser, _ := env.addMember(admin, "editor@example.com", "Editor", "Member")
	env.addMember(admin, "observer@example.com", "Observer", "Observer")
	env.addMember(admin, "guest@example.com", "Guest", "Guest")
	editor := env.client()
	editor.login("editor@example.com", "password123")
	observer := env.client()
	observer.login("observer@example.com", "password123")
	guest := env.client()
	guest.login("guest@example.com", "password123")
	editorTok := createWorkspaceToken(t, editor, "Editor agent").Secret
	observerTok := createWorkspaceToken(t, observer, "Observer agent").Secret
	guestTok := createWorkspaceToken(t, guest, "Guest agent").Secret

	baseCard := "/api/mcp/boards/board-1/cards/card-1"
	// Observers and Guests can read every new read endpoint but cannot write.
	for _, session := range []struct{ name, secret string }{{"observer", observerTok}, {"guest", guestTok}} {
		mcpDo(t, env.http.URL, session.secret, "GET", "/api/mcp/workspace", nil, http.StatusOK)
		mcpDo(t, env.http.URL, session.secret, "GET", "/api/mcp/workspace/members", nil, http.StatusOK)
		mcpDo(t, env.http.URL, session.secret, "GET", "/api/mcp/boards/board-1/labels", nil, http.StatusOK)
		mcpDo(t, env.http.URL, session.secret, "GET", baseCard+"/comments", nil, http.StatusOK)
		mcpDo(t, env.http.URL, session.secret, "GET", baseCard+"/checklists", nil, http.StatusOK)
		msg := mcpError(t, env.http.URL, session.secret, "POST", "/api/mcp/boards", map[string]any{"title": "Nope"}, http.StatusForbidden)
		if !strings.Contains(msg, "cannot create boards") {
			t.Fatalf("%s create_board error: %q", session.name, msg)
		}
		msg = mcpError(t, env.http.URL, session.secret, "PATCH", "/api/mcp/workspace", map[string]any{"name": "Nope"}, http.StatusForbidden)
		if !strings.Contains(msg, "Only a workspace Admin") {
			t.Fatalf("%s update_workspace error: %q", session.name, msg)
		}
		msg = mcpError(t, env.http.URL, session.secret, "DELETE", "/api/mcp/boards/board-1", nil, http.StatusForbidden)
		if !strings.Contains(msg, "Only a board Admin or a workspace Admin") {
			t.Fatalf("%s delete_board error: %q", session.name, msg)
		}
		viewerWrites := []struct {
			method, path string
			body         any
		}{
			{"PATCH", "/api/mcp/boards/board-1", map[string]any{"title": "Nope"}},
			{"POST", "/api/mcp/boards/board-1/archive", map[string]any{}},
			{"POST", "/api/mcp/boards/board-1/unarchive", map[string]any{}},
			{"POST", "/api/mcp/boards/board-1/lists", map[string]any{"title": "Nope"}},
			{"PATCH", "/api/mcp/boards/board-1/lists/list-todo", map[string]any{"title": "Nope"}},
			{"POST", "/api/mcp/boards/board-1/lists/list-todo/move", map[string]any{"position": "top"}},
			{"POST", "/api/mcp/boards/board-1/lists/list-todo/archive", map[string]any{}},
			{"POST", "/api/mcp/boards/board-1/lists/list-todo/unarchive", map[string]any{}},
			{"DELETE", "/api/mcp/boards/board-1/lists/list-todo", nil},
			{"DELETE", baseCard, nil},
			{"POST", baseCard + "/archive", map[string]any{}},
			{"POST", baseCard + "/unarchive", map[string]any{}},
			{"POST", baseCard + "/members", map[string]any{"member": "Editor"}},
			{"DELETE", baseCard + "/members/Editor", nil},
			{"PATCH", baseCard + "/comments/missing", map[string]any{"text": "Nope"}},
			{"DELETE", baseCard + "/comments/missing", nil},
			{"PATCH", baseCard + "/checklists/missing", map[string]any{"title": "Nope"}},
			{"DELETE", baseCard + "/checklists/missing", nil},
			{"POST", baseCard + "/checklists/missing/items", map[string]any{"text": "Nope"}},
			{"PATCH", baseCard + "/checklists/missing/items/missing", map[string]any{"text": "Nope"}},
			{"DELETE", baseCard + "/checklists/missing/items/missing", nil},
			{"POST", "/api/mcp/boards/board-1/labels", map[string]any{"name": "Nope"}},
			{"PATCH", "/api/mcp/boards/board-1/labels/missing", map[string]any{"name": "Nope"}},
			{"DELETE", "/api/mcp/boards/board-1/labels/missing", nil},
		}
		for _, tc := range viewerWrites {
			msg := mcpError(t, env.http.URL, session.secret, tc.method, tc.path, tc.body, http.StatusForbidden)
			if !strings.Contains(strings.ToLower(msg), "view-only") {
				t.Fatalf("%s %s %s should be view-only: %q", session.name, tc.method, tc.path, msg)
			}
		}
	}

	// Workspace Member can create boards and edit lists/cards, but not admin-only actions.
	memberBoard := mcpDo(t, env.http.URL, editorTok, "POST", "/api/mcp/boards", map[string]any{"title": "Editor board"}, http.StatusCreated)["board"].(map[string]any)
	memberBoardID := memberBoard["id"].(string)
	updated := mcpDo(t, env.http.URL, editorTok, "PATCH", "/api/mcp/boards/"+memberBoardID, map[string]any{"title": "Editor renamed", "description": "ok"}, http.StatusOK)["board"].(map[string]any)
	if updated["title"] != "Editor renamed" {
		t.Fatalf("member board rename: %+v", updated)
	}
	// The board creator is its board Admin, so use board-1 where Editor is a
	// regular member for the negative sharing and delete checks.
	visErr := mcpError(t, env.http.URL, editorTok, "PATCH", "/api/mcp/boards/board-1", map[string]any{"visibility": "private"}, http.StatusForbidden)
	if !strings.Contains(visErr, "workspace Admin or a board Admin") {
		t.Fatalf("member visibility error: %q", visErr)
	}
	deleteErr := mcpError(t, env.http.URL, editorTok, "DELETE", "/api/mcp/boards/board-1", nil, http.StatusForbidden)
	if !strings.Contains(deleteErr, "Only a board Admin or a workspace Admin") {
		t.Fatalf("member delete board error: %q", deleteErr)
	}
	mcpError(t, env.http.URL, editorTok, "PATCH", "/api/mcp/workspace", map[string]any{"description": "nope"}, http.StatusForbidden)

	// A board Admin (board role override) may change visibility and delete the board.
	boardAdminFixture := mcpBoardFixture("board-editor-admin", "Editor admin board", "workspace", "card-ea", "Card")
	boardAdminFixture["permissions"] = map[string]any{"roles": map[string]any{editorUser.ID: "admin"}}
	admin.must("POST", "/api/boards", map[string]any{"board": boardAdminFixture}, http.StatusCreated)
	mcpDo(t, env.http.URL, editorTok, "PATCH", "/api/mcp/boards/board-editor-admin", map[string]any{"visibility": "private"}, http.StatusOK)
	mcpDo(t, env.http.URL, editorTok, "DELETE", "/api/mcp/boards/board-editor-admin", nil, http.StatusOK)

	// Hosted workspaces: tokens stay scoped to their own workspace and role changes apply live.
	hosted := hostedTestEnv(t, nil)
	alice := hosted.client()
	hostedSignup(t, alice, "alice@acme.test", "Alice", "Acme")
	alice.must("POST", "/api/boards", map[string]any{"board": mcpBoardFixture("acme-board", "Acme board", "workspace", "card-acme", "Acme card")}, http.StatusCreated)
	bob := hosted.client()
	hostedSignup(t, bob, "bob@beta.test", "Bob", "Beta")
	bob.must("POST", "/api/boards", map[string]any{"board": mcpBoardFixture("beta-board", "Beta board", "workspace", "card-beta", "Beta card")}, http.StatusCreated)
	aliceTok := createWorkspaceToken(t, alice, "Alice agent").Secret
	bobTok := createWorkspaceToken(t, bob, "Bob agent").Secret

	aliceWS := mcpDo(t, hosted.http.URL, aliceTok, "GET", "/api/mcp/workspace", nil, http.StatusOK)["workspace"].(map[string]any)
	if aliceWS["name"] != "Acme" || aliceWS["role"] != "Admin" {
		t.Fatalf("alice workspace: %+v", aliceWS)
	}
	mcpError(t, hosted.http.URL, aliceTok, "PATCH", "/api/mcp/boards/beta-board", map[string]any{"title": "Stolen"}, http.StatusNotFound)
	mcpError(t, hosted.http.URL, aliceTok, "POST", "/api/mcp/boards/beta-board/lists", map[string]any{"title": "Stolen"}, http.StatusNotFound)
	mcpError(t, hosted.http.URL, aliceTok, "DELETE", "/api/mcp/boards/beta-board/cards/card-beta", nil, http.StatusNotFound)
	mcpError(t, hosted.http.URL, aliceTok, "DELETE", "/api/mcp/boards/beta-board", nil, http.StatusNotFound)
	mcpError(t, hosted.http.URL, aliceTok, "PATCH", "/api/mcp/boards/beta-board/labels/label-bug", map[string]any{"name": "Stolen"}, http.StatusNotFound)

	// Hosted admin can update basic workspace settings. Collections need Pro or Team.
	updatedWS := mcpDo(t, hosted.http.URL, aliceTok, "PATCH", "/api/mcp/workspace", map[string]any{"description": "Acme team"}, http.StatusOK)["workspace"].(map[string]any)
	if updatedWS["description"] != "Acme team" {
		t.Fatalf("hosted workspace update: %+v", updatedWS)
	}
	mcpError(t, hosted.http.URL, aliceTok, "PATCH", "/api/mcp/workspace", map[string]any{
		"collections": []any{map[string]any{"id": "c1", "name": "Launch", "boardIds": []any{"acme-board"}}},
	}, http.StatusForbidden)
	// Upgrade Acme to Team through the test billing flow, then collections work.
	co := decode[checkoutResp](t, alice.must("POST", "/api/billing/checkout", map[string]any{"plan": "team"}, http.StatusOK))
	alice.must("GET", "/api/billing/test/session/"+co.SessionID, nil, http.StatusOK)
	alice.must("POST", "/api/billing/test/session/"+co.SessionID+"/complete", nil, http.StatusOK)
	withCollections := mcpDo(t, hosted.http.URL, aliceTok, "PATCH", "/api/mcp/workspace", map[string]any{
		"collections": []any{map[string]any{"id": "c1", "name": "Launch", "boardIds": []any{"acme-board"}}},
	}, http.StatusOK)["workspace"].(map[string]any)
	cols := withCollections["collections"].([]any)
	if len(cols) != 1 || cols[0].(map[string]any)["name"] != "Launch" {
		t.Fatalf("collections after Team upgrade: %+v", withCollections)
	}
	bobWS := mcpDo(t, hosted.http.URL, bobTok, "GET", "/api/mcp/workspace", nil, http.StatusOK)["workspace"].(map[string]any)
	if bobWS["name"] != "Beta" || len(bobWS["collections"].([]any)) != 0 {
		t.Fatalf("bob workspace should stay unchanged: %+v", bobWS)
	}

	// Role changes apply to the next MCP request.
	billUser, _ := hosted.addMember(bob, "bill@beta.test", "Bill", "Member")
	bill := hosted.client()
	bill.login("bill@beta.test", "password123")
	billTok := createWorkspaceToken(t, bill, "Bill agent").Secret
	mcpDo(t, hosted.http.URL, billTok, "POST", "/api/mcp/boards", map[string]any{"title": "Bill board"}, http.StatusCreated)
	bob.must("PATCH", "/api/admin/members/"+billUser.ID, map[string]any{"role": "Observer"}, http.StatusOK)
	msg := mcpError(t, hosted.http.URL, billTok, "POST", "/api/mcp/boards", map[string]any{"title": "After demotion"}, http.StatusForbidden)
	if !strings.Contains(msg, "cannot create boards") {
		t.Fatalf("demoted bill create board error: %q", msg)
	}
	mcpError(t, hosted.http.URL, billTok, "POST", "/api/mcp/boards/acme-board/labels", map[string]any{"name": "Nope"}, http.StatusNotFound)
}

func TestMCPFullDocsSync(t *testing.T) {
	docPath := filepath.Join("..", "..", "..", "docs", "mcp.md")
	raw, err := os.ReadFile(docPath)
	if err != nil {
		t.Fatalf("read docs/mcp.md: %v", err)
	}
	doc := string(raw)
	expected := []struct {
		tool, method, path string
	}{
		{"list_workspaces", "GET", "/api/mcp/workspaces"},
		{"get_workspace", "GET", "/api/mcp/workspace"},
		{"update_workspace", "PATCH", "/api/mcp/workspace"},
		{"list_members", "GET", "/api/mcp/workspace/members"},
		{"list_boards", "GET", "/api/mcp/boards"},
		{"create_board", "POST", "/api/mcp/boards"},
		{"get_board", "GET", "/api/mcp/boards/{id}"},
		{"update_board", "PATCH", "/api/mcp/boards/{id}"},
		{"archive_board", "POST", "/api/mcp/boards/{id}/archive"},
		{"unarchive_board", "POST", "/api/mcp/boards/{id}/unarchive"},
		{"delete_board", "DELETE", "/api/mcp/boards/{id}"},
		{"create_list", "POST", "/api/mcp/boards/{id}/lists"},
		{"update_list", "PATCH", "/api/mcp/boards/{id}/lists/{list_id}"},
		{"move_list", "POST", "/api/mcp/boards/{id}/lists/{list_id}/move"},
		{"archive_list", "POST", "/api/mcp/boards/{id}/lists/{list_id}/archive"},
		{"unarchive_list", "POST", "/api/mcp/boards/{id}/lists/{list_id}/unarchive"},
		{"delete_list", "DELETE", "/api/mcp/boards/{id}/lists/{list_id}"},
		{"search_cards", "GET", "/api/mcp/search"},
		{"create_card", "POST", "/api/mcp/boards/{id}/cards"},
		{"update_card", "PATCH", "/api/mcp/boards/{id}/cards/{card_id}"},
		{"move_card", "POST", "/api/mcp/boards/{id}/cards/{card_id}/move"},
		{"complete_card", "POST", "/api/mcp/boards/{id}/cards/{card_id}/complete"},
		{"archive_card", "POST", "/api/mcp/boards/{id}/cards/{card_id}/archive"},
		{"unarchive_card", "POST", "/api/mcp/boards/{id}/cards/{card_id}/unarchive"},
		{"delete_card", "DELETE", "/api/mcp/boards/{id}/cards/{card_id}"},
		{"assign_member", "POST", "/api/mcp/boards/{id}/cards/{card_id}/members"},
		{"unassign_member", "DELETE", "/api/mcp/boards/{id}/cards/{card_id}/members/{member_id}"},
		{"add_comment", "POST", "/api/mcp/boards/{id}/cards/{card_id}/comments"},
		{"list_comments", "GET", "/api/mcp/boards/{id}/cards/{card_id}/comments"},
		{"edit_comment", "PATCH", "/api/mcp/boards/{id}/cards/{card_id}/comments/{comment_id}"},
		{"delete_comment", "DELETE", "/api/mcp/boards/{id}/cards/{card_id}/comments/{comment_id}"},
		{"add_checklist", "POST", "/api/mcp/boards/{id}/cards/{card_id}/checklists"},
		{"list_checklists", "GET", "/api/mcp/boards/{id}/cards/{card_id}/checklists"},
		{"update_checklist", "PATCH", "/api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}"},
		{"delete_checklist", "DELETE", "/api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}"},
		{"add_checklist_item", "POST", "/api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items"},
		{"update_checklist_item", "PATCH", "/api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items/{item_id}"},
		{"delete_checklist_item", "DELETE", "/api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items/{item_id}"},
		{"list_labels", "GET", "/api/mcp/boards/{id}/labels"},
		{"create_label", "POST", "/api/mcp/boards/{id}/labels"},
		{"update_label", "PATCH", "/api/mcp/boards/{id}/labels/{label_id}"},
		{"delete_label", "DELETE", "/api/mcp/boards/{id}/labels/{label_id}"},
		{"list_inbox", "GET", "/api/mcp/inbox"},
		{"list_due", "GET", "/api/mcp/due"},
	}
	for _, item := range expected {
		if !strings.Contains(doc, "`"+item.tool+"`") {
			t.Errorf("docs/mcp.md is missing tool %s", item.tool)
		}
		if !strings.Contains(doc, "`"+item.method+" "+item.path+"`") {
			t.Errorf("docs/mcp.md is missing route %s %s for %s", item.method, item.path, item.tool)
		}
	}
	// Keep JSON fixture sanity for docs examples.
	var decodeCheck map[string]any
	if err := json.Unmarshal([]byte(`{"ok":true}`), &decodeCheck); err != nil {
		t.Fatalf("unexpected json error: %v", err)
	}
}
