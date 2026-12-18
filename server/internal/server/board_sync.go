package server

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"kando/internal/store"
)

// boardChanges is the incremental per-card / per-list update payload. Each
// card or list change carries the updatedAt version it was based on, so the
// server can reject a stale write to an entity someone else changed while
// still applying unrelated changes to other cards and lists.
type boardChanges struct {
	Board map[string]any    `json:"board,omitempty"`
	Cards []boardCardChange `json:"cards,omitempty"`
	Lists []boardListChange `json:"lists,omitempty"`
}

type boardCardChange struct {
	ID            string         `json:"id"`
	Op            string         `json:"op"`
	Card          map[string]any `json:"card,omitempty"`
	ListID        string         `json:"listId,omitempty"`
	Index         *int           `json:"index,omitempty"`
	BaseUpdatedAt string         `json:"baseUpdatedAt,omitempty"`
}

type boardListChange struct {
	ID            string         `json:"id"`
	Op            string         `json:"op"`
	List          map[string]any `json:"list,omitempty"`
	Order         []string       `json:"order,omitempty"`
	Index         *int           `json:"index,omitempty"`
	BaseUpdatedAt string         `json:"baseUpdatedAt,omitempty"`
}

type boardConflict struct {
	Kind    string `json:"kind"`
	ID      string `json:"id"`
	Title   string `json:"title,omitempty"`
	Message string `json:"message"`
}

func jsonEqual(a, b any) bool {
	rawA, errA := json.Marshal(a)
	rawB, errB := json.Marshal(b)
	if errA != nil || errB != nil {
		return false
	}
	return string(rawA) == string(rawB)
}

func deepCopyMap(m map[string]any) map[string]any {
	if m == nil {
		return nil
	}
	raw, err := json.Marshal(m)
	if err != nil {
		return nil
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil
	}
	return out
}

func boardLists(board map[string]any) []any {
	lists, ok := board["lists"].([]any)
	if !ok || lists == nil {
		lists = []any{}
		board["lists"] = lists
	}
	return lists
}

func listCards(list map[string]any) []any {
	cards, ok := list["cards"].([]any)
	if !ok || cards == nil {
		cards = []any{}
		list["cards"] = cards
	}
	return cards
}

func mapString(m map[string]any, key string) string {
	v, _ := m[key].(string)
	return v
}

func cardUpdatedAt(card map[string]any) string {
	return mapString(card, "updatedAt")
}

func listUpdatedAt(list map[string]any) string {
	return mapString(list, "updatedAt")
}

func cardTitle(card map[string]any) string {
	title := strings.TrimSpace(mapString(card, "title"))
	if title == "" {
		return "Untitled card"
	}
	return title
}

func listTitle(list map[string]any) string {
	title := strings.TrimSpace(mapString(list, "title"))
	if title == "" {
		return "Untitled list"
	}
	return title
}

// nextBoardVersion returns a version strictly newer than existing so two
// quick writes never share the same updatedAt even when the clock is fixed.
func nextBoardVersion(existing, nowStr string) string {
	if existing == "" || nowStr > existing {
		return nowStr
	}
	parsed, err := time.Parse(time.RFC3339Nano, existing)
	if err != nil {
		parsed, err = time.Parse(store.TimeLayout, existing)
	}
	if err != nil {
		return nowStr
	}
	return parsed.Add(time.Millisecond).UTC().Format(store.TimeLayout)
}

type boardCardLocation struct {
	ListID    string
	ListIndex int
	CardIndex int
	Card      map[string]any
}

func collectCardLocations(board map[string]any) map[string]boardCardLocation {
	out := map[string]boardCardLocation{}
	for li, rawList := range boardLists(board) {
		list, ok := rawList.(map[string]any)
		if !ok {
			continue
		}
		listID := mapString(list, "id")
		for ci, rawCard := range listCards(list) {
			card, ok := rawCard.(map[string]any)
			if !ok {
				continue
			}
			id := mapString(card, "id")
			if id == "" {
				continue
			}
			out[id] = boardCardLocation{ListID: listID, ListIndex: li, CardIndex: ci, Card: card}
		}
	}
	return out
}

func findBoardList(board map[string]any, id string) (map[string]any, int, bool) {
	if id == "" {
		return nil, -1, false
	}
	for i, raw := range boardLists(board) {
		list, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		if mapString(list, "id") == id {
			return list, i, true
		}
	}
	return nil, -1, false
}

func removeCardFromLists(board map[string]any, cardID string) bool {
	for _, rawList := range boardLists(board) {
		list, ok := rawList.(map[string]any)
		if !ok {
			continue
		}
		cards := listCards(list)
		for i, rawCard := range cards {
			card, ok := rawCard.(map[string]any)
			if !ok || mapString(card, "id") != cardID {
				continue
			}
			next := make([]any, 0, len(cards)-1)
			next = append(next, cards[:i]...)
			next = append(next, cards[i+1:]...)
			list["cards"] = next
			return true
		}
	}
	return false
}

func insertCardIntoList(list map[string]any, card map[string]any, index int) {
	cards := listCards(list)
	if index < 0 {
		index = 0
	}
	if index > len(cards) {
		index = len(cards)
	}
	next := make([]any, 0, len(cards)+1)
	next = append(next, cards[:index]...)
	next = append(next, card)
	next = append(next, cards[index:]...)
	list["cards"] = next
}

func clampIndex(index, length int) int {
	if index < 0 {
		return 0
	}
	if index > length {
		return length
	}
	return index
}

func insertListAt(board map[string]any, list map[string]any, index *int) {
	lists := boardLists(board)
	pos := len(lists)
	if index != nil {
		pos = clampIndex(*index, len(lists))
	}
	next := make([]any, 0, len(lists)+1)
	next = append(next, lists[:pos]...)
	next = append(next, list)
	next = append(next, lists[pos:]...)
	board["lists"] = next
}

func moveListToIndex(board map[string]any, listID string, index *int) bool {
	if index == nil {
		return false
	}
	lists := boardLists(board)
	from := -1
	var list map[string]any
	for i, raw := range lists {
		m, ok := raw.(map[string]any)
		if ok && mapString(m, "id") == listID {
			from = i
			list = m
			break
		}
	}
	if from < 0 || list == nil {
		return false
	}
	to := clampIndex(*index, len(lists)-1)
	if from == to {
		return false
	}
	rest := make([]any, 0, len(lists)-1)
	rest = append(rest, lists[:from]...)
	rest = append(rest, lists[from+1:]...)
	next := make([]any, 0, len(lists))
	next = append(next, rest[:to]...)
	next = append(next, list)
	next = append(next, rest[to:]...)
	board["lists"] = next
	return true
}

func listShellForSync(list map[string]any) map[string]any {
	shell := map[string]any{}
	for k, v := range list {
		if k == "cards" || k == "updatedAt" {
			continue
		}
		shell[k] = v
	}
	return shell
}

func applyListShell(target, source map[string]any) bool {
	if target == nil || source == nil {
		return false
	}
	changed := false
	for k, v := range source {
		if k == "cards" || k == "updatedAt" || k == "id" {
			continue
		}
		if !jsonEqual(target[k], v) {
			target[k] = v
			changed = true
		}
	}
	return changed
}

func listShellEqual(a, b map[string]any) bool {
	return jsonEqual(listShellForSync(a), listShellForSync(b))
}

func cardContentEqualIgnoringUpdatedAt(a, b map[string]any) bool {
	if a == nil || b == nil {
		return false
	}
	ca := map[string]any{}
	for k, v := range a {
		if k != "updatedAt" {
			ca[k] = v
		}
	}
	cb := map[string]any{}
	for k, v := range b {
		if k != "updatedAt" {
			cb[k] = v
		}
	}
	return jsonEqual(ca, cb)
}

func cardOrderIDs(cards []any) []string {
	out := make([]string, 0, len(cards))
	for _, raw := range cards {
		if card, ok := raw.(map[string]any); ok {
			out = append(out, mapString(card, "id"))
		}
	}
	return out
}

func orderedListCards(current []any, order []string) []any {
	byID := map[string]map[string]any{}
	for _, raw := range current {
		if card, ok := raw.(map[string]any); ok {
			if id := mapString(card, "id"); id != "" {
				byID[id] = card
			}
		}
	}
	used := map[string]bool{}
	next := make([]any, 0, len(current))
	for _, id := range order {
		if used[id] {
			continue
		}
		if card, ok := byID[id]; ok {
			next = append(next, card)
			used[id] = true
		}
	}
	for _, raw := range current {
		card, ok := raw.(map[string]any)
		if !ok {
			next = append(next, raw)
			continue
		}
		id := mapString(card, "id")
		if used[id] {
			continue
		}
		used[id] = true
		next = append(next, card)
	}
	return next
}

func sameStringSlice(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func cardConflict(title, id string) boardConflict {
	return boardConflict{
		Kind:    "card",
		ID:      id,
		Title:   title,
		Message: fmt.Sprintf("“%s” was changed by someone else. The latest version was reloaded.", title),
	}
}

func listConflict(title, id string) boardConflict {
	return boardConflict{
		Kind:    "list",
		ID:      id,
		Title:   title,
		Message: fmt.Sprintf("List “%s” was changed by someone else and was reloaded.", title),
	}
}

// applyBoardChanges merges only the cards, lists and board fields named in
// changes onto board (which is already a copy of the latest stored board).
// Stale changes to the same card/list are skipped and reported as conflicts.
func applyBoardChanges(board map[string]any, changes *boardChanges, nowStr string) (bool, []boardConflict) {
	if changes == nil {
		return false, nil
	}
	changed := false
	var conflicts []boardConflict

	// 1. Create new lists first so card inserts can target them.
	createdLists := map[string]bool{}
	for _, ch := range changes.Lists {
		if ch.Op != "upsert" {
			continue
		}
		id := strings.TrimSpace(ch.ID)
		if id == "" && ch.List != nil {
			id = strings.TrimSpace(mapString(ch.List, "id"))
		}
		if id == "" || ch.List == nil {
			continue
		}
		if _, _, exists := findBoardList(board, id); exists {
			continue
		}
		newList := deepCopyMap(ch.List)
		if newList == nil {
			continue
		}
		newList["id"] = id
		newList["cards"] = []any{}
		newList["updatedAt"] = nowStr
		insertListAt(board, newList, ch.Index)
		createdLists[id] = true
		changed = true
	}

	// 2. Card deletes.
	for _, ch := range changes.Cards {
		if ch.Op != "delete" {
			continue
		}
		id := strings.TrimSpace(ch.ID)
		if id == "" {
			continue
		}
		loc, exists := collectCardLocations(board)[id]
		if !exists {
			continue
		}
		if cardUpdatedAt(loc.Card) != ch.BaseUpdatedAt {
			conflicts = append(conflicts, cardConflict(cardTitle(loc.Card), id))
			continue
		}
		removeCardFromLists(board, id)
		changed = true
	}

	// 3. Card upserts/moves. Applying them in ascending target index order
	// keeps multi-card inserts and sorts in the intended order.
	upserts := make([]boardCardChange, 0, len(changes.Cards))
	for _, ch := range changes.Cards {
		if ch.Op == "upsert" {
			upserts = append(upserts, ch)
		}
	}
	sort.SliceStable(upserts, func(i, j int) bool {
		ii, jj := int(^uint(0)>>1), int(^uint(0)>>1)
		if upserts[i].Index != nil {
			ii = *upserts[i].Index
		}
		if upserts[j].Index != nil {
			jj = *upserts[j].Index
		}
		if ii != jj {
			return ii < jj
		}
		return upserts[i].ID < upserts[j].ID
	})
	for _, ch := range upserts {
		id := strings.TrimSpace(ch.ID)
		if id == "" && ch.Card != nil {
			id = strings.TrimSpace(mapString(ch.Card, "id"))
		}
		if id == "" || ch.Card == nil {
			continue
		}
		incoming := deepCopyMap(ch.Card)
		if incoming == nil {
			continue
		}
		incoming["id"] = id
		locations := collectCardLocations(board)
		loc, exists := locations[id]
		title := cardTitle(incoming)
		if exists {
			title = cardTitle(loc.Card)
			currentVersion := cardUpdatedAt(loc.Card)
			if ch.BaseUpdatedAt == "" {
				if cardContentEqualIgnoringUpdatedAt(loc.Card, incoming) {
					continue
				}
				conflicts = append(conflicts, cardConflict(title, id))
				continue
			}
			if currentVersion != ch.BaseUpdatedAt {
				if cardContentEqualIgnoringUpdatedAt(loc.Card, incoming) {
					// Retry of a write that already succeeded.
					continue
				}
				conflicts = append(conflicts, cardConflict(title, id))
				continue
			}
		} else if ch.BaseUpdatedAt != "" {
			conflicts = append(conflicts, cardConflict(title, id))
			continue
		}

		targetListID := strings.TrimSpace(ch.ListID)
		if targetListID == "" {
			if exists {
				targetListID = loc.ListID
			} else {
				lists := boardLists(board)
				if len(lists) > 0 {
					if first, ok := lists[0].(map[string]any); ok {
						targetListID = mapString(first, "id")
					}
				}
			}
		}
		targetList, _, ok := findBoardList(board, targetListID)
		if !ok {
			conflicts = append(conflicts, cardConflict(title, id))
			continue
		}
		oldIndex := -1
		if exists {
			oldIndex = loc.CardIndex
			removeCardFromLists(board, id)
		}
		fromVersion := ""
		if exists {
			fromVersion = cardUpdatedAt(loc.Card)
		}
		incoming["updatedAt"] = nextBoardVersion(fromVersion, nowStr)
		insertIdx := len(listCards(targetList))
		if ch.Index != nil {
			insertIdx = clampIndex(*ch.Index, len(listCards(targetList)))
		} else if exists && loc.ListID == targetListID && oldIndex >= 0 {
			insertIdx = clampIndex(oldIndex, len(listCards(targetList)))
		}
		insertCardIntoList(targetList, incoming, insertIdx)
		changed = true
	}

	// 4. Update existing lists: shell fields, list order, and optional card order.
	for _, ch := range changes.Lists {
		id := strings.TrimSpace(ch.ID)
		if id == "" && ch.List != nil {
			id = strings.TrimSpace(mapString(ch.List, "id"))
		}
		if id == "" || ch.Op != "upsert" || createdLists[id] {
			continue
		}
		list, currentIdx, exists := findBoardList(board, id)
		if !exists {
			// This list was deleted by someone else; report a conflict.
			title := id
			if ch.List != nil {
				title = listTitle(ch.List)
			}
			conflicts = append(conflicts, listConflict(title, id))
			continue
		}
		currentVersion := listUpdatedAt(list)
		if currentVersion != ch.BaseUpdatedAt {
			if listShellEqual(list, ch.List) && (ch.Order == nil || sameStringSlice(cardOrderIDs(listCards(list)), func() []string {
				sim := orderedListCards(listCards(list), ch.Order)
				return cardOrderIDs(sim)
			}())) {
				// Retry already applied; fall through to index check only when needed.
				if ch.Index == nil || clampIndex(*ch.Index, len(boardLists(board))-1) == currentIdx {
					continue
				}
			} else {
				conflicts = append(conflicts, listConflict(listTitle(list), id))
				continue
			}
		}
		anyChange := false
		if applyListShell(list, ch.List) {
			anyChange = true
		}
		if ch.Order != nil {
			before := cardOrderIDs(listCards(list))
			nextCards := orderedListCards(listCards(list), ch.Order)
			if !sameStringSlice(before, cardOrderIDs(nextCards)) {
				list["cards"] = nextCards
				anyChange = true
			}
		}
		if ch.Index != nil {
			targetIdx := clampIndex(*ch.Index, len(boardLists(board))-1)
			if targetIdx != currentIdx && moveListToIndex(board, id, &targetIdx) {
				anyChange = true
			}
		}
		if anyChange {
			list["updatedAt"] = nextBoardVersion(currentVersion, nowStr)
			changed = true
		}
	}

	// 5. Pure card order changes.
	for _, ch := range changes.Lists {
		if ch.Op != "reorder" {
			continue
		}
		list, _, exists := findBoardList(board, ch.ID)
		if !exists {
			conflicts = append(conflicts, listConflict(ch.ID, ch.ID))
			continue
		}
		currentVersion := listUpdatedAt(list)
		before := cardOrderIDs(listCards(list))
		nextCards := orderedListCards(listCards(list), ch.Order)
		orderChanged := !sameStringSlice(before, cardOrderIDs(nextCards))
		if currentVersion != ch.BaseUpdatedAt {
			if !orderChanged {
				continue
			}
			conflicts = append(conflicts, listConflict(listTitle(list), ch.ID))
			continue
		}
		if orderChanged {
			list["cards"] = nextCards
			list["updatedAt"] = nextBoardVersion(currentVersion, nowStr)
			changed = true
		}
	}

	// 6. List deletes after cards and updates.
	for _, ch := range changes.Lists {
		if ch.Op != "delete" {
			continue
		}
		list, _, exists := findBoardList(board, ch.ID)
		if !exists {
			continue
		}
		if listUpdatedAt(list) != ch.BaseUpdatedAt {
			conflicts = append(conflicts, listConflict(listTitle(list), ch.ID))
			continue
		}
		lists := boardLists(board)
		next := make([]any, 0, len(lists)-1)
		for _, raw := range lists {
			if m, ok := raw.(map[string]any); ok && mapString(m, "id") == ch.ID {
				continue
			}
			next = append(next, raw)
		}
		board["lists"] = next
		changed = true
	}

	// 7. Board-level fields (title, labels, members, sharing, automation, ...).
	for key, value := range changes.Board {
		switch key {
		case "id", "workspaceId", "lists", "updatedAt":
			continue
		case "activity":
			incoming, ok := value.([]any)
			if !ok {
				if !jsonEqual(board[key], value) {
					board[key] = value
					changed = true
				}
				continue
			}
			current, _ := board["activity"].([]any)
			seen := map[string]bool{}
			for _, raw := range current {
				if entry, ok := raw.(map[string]any); ok {
					if id := mapString(entry, "id"); id != "" {
						seen[id] = true
					}
				}
			}
			added := false
			for _, raw := range incoming {
				if entry, ok := raw.(map[string]any); ok {
					if id := mapString(entry, "id"); id != "" {
						if seen[id] {
							continue
						}
						seen[id] = true
					}
				}
				current = append(current, raw)
				added = true
			}
			if added {
				board["activity"] = current
				changed = true
			}
		default:
			if !jsonEqual(board[key], value) {
				board[key] = value
				changed = true
			}
		}
	}

	// Keep cards/lists as arrays even if a malformed request removed them.
	boardLists(board)
	return changed, conflicts
}

// computeBoardChanges derives an incremental patch between two complete board
// snapshots. It lets a stale full-board PUT (or a legacy client) merge per
// card/list instead of overwriting newer edits on other cards.
func computeBoardChanges(base, incoming map[string]any) *boardChanges {
	changes := &boardChanges{}
	boardPatch := map[string]any{}
	seenKeys := map[string]bool{}
	for k := range base {
		seenKeys[k] = true
	}
	for k := range incoming {
		seenKeys[k] = true
	}
	for k := range seenKeys {
		switch k {
		case "id", "workspaceId", "lists", "updatedAt":
			continue
		}
		if !jsonEqual(base[k], incoming[k]) {
			boardPatch[k] = incoming[k]
		}
	}
	if len(boardPatch) > 0 {
		changes.Board = boardPatch
	}

	baseLists := boardLists(base)
	incLists := boardLists(incoming)
	baseListMap := map[string]map[string]any{}
	baseListIndex := map[string]int{}
	for i, raw := range baseLists {
		if list, ok := raw.(map[string]any); ok {
			id := mapString(list, "id")
			if id != "" {
				baseListMap[id] = list
				baseListIndex[id] = i
			}
		}
	}
	incListMap := map[string]map[string]any{}
	incListIndex := map[string]int{}
	for i, raw := range incLists {
		if list, ok := raw.(map[string]any); ok {
			id := mapString(list, "id")
			if id != "" {
				incListMap[id] = list
				incListIndex[id] = i
			}
		}
	}

	// Build list changes to target indexes with an order field.
	type pendingList struct {
		change boardListChange
		order  bool
		shell  bool
	}
	pending := map[string]*pendingList{}
	getPending := func(id string) *pendingList {
		if p, ok := pending[id]; ok {
			return p
		}
		p := &pendingList{}
		pending[id] = p
		return p
	}
	for id, baseList := range baseListMap {
		if _, ok := incListMap[id]; !ok {
			changes.Lists = append(changes.Lists, boardListChange{
				ID: id, Op: "delete", BaseUpdatedAt: listUpdatedAt(baseList),
			})
		}
	}
	for id, incList := range incListMap {
		incIdx := incListIndex[id]
		baseList, existed := baseListMap[id]
		if !existed {
			shell := deepCopyMap(incList)
			if shell == nil {
				continue
			}
			shell["cards"] = []any{}
			idx := incIdx
			changes.Lists = append(changes.Lists, boardListChange{
				ID: id, Op: "upsert", List: shell, Index: &idx,
			})
			continue
		}
		p := getPending(id)
		if !listShellEqual(baseList, incList) || baseListIndex[id] != incIdx {
			shell := deepCopyMap(incList)
			if shell != nil {
				shell["cards"] = []any{}
				delete(shell, "updatedAt")
				p.change.List = shell
				idx := incIdx
				p.change.Index = &idx
				p.shell = true
			}
		}
		// Compare only cards that stay in this list in both snapshots.
		incCardSet := map[string]bool{}
		for _, raw := range listCards(incList) {
			if c, ok := raw.(map[string]any); ok {
				incCardSet[mapString(c, "id")] = true
			}
		}
		baseCardSet := map[string]bool{}
		for _, raw := range listCards(baseList) {
			if c, ok := raw.(map[string]any); ok {
				baseCardSet[mapString(c, "id")] = true
			}
		}
		var baseCommon, incCommon []string
		for _, raw := range listCards(baseList) {
			if c, ok := raw.(map[string]any); ok {
				if id := mapString(c, "id"); id != "" && incCardSet[id] {
					baseCommon = append(baseCommon, id)
				}
			}
		}
		for _, raw := range listCards(incList) {
			if c, ok := raw.(map[string]any); ok {
				if id := mapString(c, "id"); id != "" && baseCardSet[id] {
					incCommon = append(incCommon, id)
				}
			}
		}
		if !sameStringSlice(baseCommon, incCommon) {
			p.order = true
			p.change.Order = cardOrderIDs(listCards(incList))
		}
		if p.shell || p.order {
			p.change.ID = id
			p.change.Op = "upsert"
			p.change.BaseUpdatedAt = listUpdatedAt(baseList)
		}
	}
	for _, p := range pending {
		if p.shell || p.order {
			changes.Lists = append(changes.Lists, p.change)
		}
	}
	// Insert new lists in their target order.
	sort.SliceStable(changes.Lists, func(i, j int) bool {
		if changes.Lists[i].Op == "delete" {
			return false
		}
		if changes.Lists[j].Op == "delete" {
			return true
		}
		ii, jj := int(^uint(0)>>1), int(^uint(0)>>1)
		if changes.Lists[i].Index != nil {
			ii = *changes.Lists[i].Index
		}
		if changes.Lists[j].Index != nil {
			jj = *changes.Lists[j].Index
		}
		if ii != jj {
			return ii < jj
		}
		return changes.Lists[i].ID < changes.Lists[j].ID
	})

	baseCards := collectCardLocations(base)
	incCards := collectCardLocations(incoming)
	for id, loc := range baseCards {
		if _, ok := incCards[id]; ok {
			continue
		}
		changes.Cards = append(changes.Cards, boardCardChange{
			ID: id, Op: "delete", BaseUpdatedAt: cardUpdatedAt(loc.Card),
		})
	}
	for id, loc := range incCards {
		baseLoc, existed := baseCards[id]
		if !existed {
			idx := loc.CardIndex
			changes.Cards = append(changes.Cards, boardCardChange{
				ID: id, Op: "upsert", Card: loc.Card, ListID: loc.ListID, Index: &idx,
			})
			continue
		}
		if jsonEqual(baseLoc.Card, loc.Card) && baseLoc.ListID == loc.ListID {
			continue
		}
		idx := loc.CardIndex
		changes.Cards = append(changes.Cards, boardCardChange{
			ID: id, Op: "upsert", Card: loc.Card, ListID: loc.ListID, Index: &idx,
			BaseUpdatedAt: cardUpdatedAt(baseLoc.Card),
		})
	}
	sort.SliceStable(changes.Cards, func(i, j int) bool {
		if changes.Cards[i].Op == "delete" && changes.Cards[j].Op != "delete" {
			return true
		}
		if changes.Cards[j].Op == "delete" && changes.Cards[i].Op != "delete" {
			return false
		}
		ii, jj := int(^uint(0)>>1), int(^uint(0)>>1)
		if changes.Cards[i].Index != nil {
			ii = *changes.Cards[i].Index
		}
		if changes.Cards[j].Index != nil {
			jj = *changes.Cards[j].Index
		}
		if ii != jj {
			return ii < jj
		}
		return changes.Cards[i].ID < changes.Cards[j].ID
	})
	if len(changes.Cards) == 0 && len(changes.Lists) == 0 && len(changes.Board) == 0 {
		return &boardChanges{}
	}
	return changes
}

func boardChangesEmpty(changes *boardChanges) bool {
	return changes == nil || (len(changes.Board) == 0 && len(changes.Cards) == 0 && len(changes.Lists) == 0)
}
