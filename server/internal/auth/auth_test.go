package auth

import (
	"strings"
	"testing"
)

func TestPasswordHashing(t *testing.T) {
	hash, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if hash == "correct horse battery" || !strings.HasPrefix(hash, "$2") {
		t.Fatalf("hash is not bcrypt: %q", hash)
	}
	if !CheckPassword(hash, "correct horse battery") {
		t.Errorf("correct password rejected")
	}
	if CheckPassword(hash, "wrong password") {
		t.Errorf("wrong password accepted")
	}
	if CheckPassword("", "anything") || CheckPassword(hash, "") {
		t.Errorf("empty password or hash accepted")
	}
	// Same password gets a different salt each time.
	hash2, _ := HashPassword("correct horse battery")
	if hash == hash2 {
		t.Errorf("password hashes should be salted")
	}
	if !CheckPassword(hash2, "correct horse battery") {
		t.Errorf("second hash did not verify")
	}
}

func TestValidatePassword(t *testing.T) {
	if err := ValidatePassword("12345678"); err != nil {
		t.Errorf("8 characters should pass: %v", err)
	}
	if err := ValidatePassword("1234567"); err != ErrPasswordTooShort {
		t.Errorf("7 characters: got %v, want ErrPasswordTooShort", err)
	}
	if err := ValidatePassword(strings.Repeat("a", 201)); err != ErrPasswordTooLong {
		t.Errorf("201 characters: got %v, want ErrPasswordTooLong", err)
	}
}

func TestTokensAndIDs(t *testing.T) {
	a, err := NewToken()
	if err != nil {
		t.Fatalf("NewToken: %v", err)
	}
	b, _ := NewToken()
	if a == b || len(a) < 40 {
		t.Errorf("tokens should be long and unique: %q %q", a, b)
	}
	if HashToken(a) == a || HashToken(a) != HashToken(a) || len(HashToken(a)) != 64 {
		t.Errorf("HashToken should be a stable sha256 hex digest")
	}
	id1, _ := NewID("usr")
	id2, _ := NewID("usr")
	if !strings.HasPrefix(id1, "usr_") || len(id1) != 28 || id1 == id2 {
		t.Errorf("NewID: %q %q", id1, id2)
	}
}

func TestEmailHelpers(t *testing.T) {
	if got := NormalizeEmail("  Alice@Example.COM "); got != "alice@example.com" {
		t.Errorf("NormalizeEmail: %q", got)
	}
	valid := []string{"a@b.co", "alice@example.com", "first.last+tag@sub.example.org"}
	for _, e := range valid {
		if !ValidEmail(e) {
			t.Errorf("ValidEmail(%q) = false, want true", e)
		}
	}
	invalid := []string{"", "alice", "@example.com", "alice@", "alice@localhost", "al ice@example.com", "alice@.com", "alice@example.", "a@b"}
	for _, e := range invalid {
		if ValidEmail(e) {
			t.Errorf("ValidEmail(%q) = true, want false", e)
		}
	}
}
