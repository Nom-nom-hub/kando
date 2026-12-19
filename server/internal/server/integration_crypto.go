package server

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// loadIntegrationKey loads the AES key used to encrypt integration secrets
// (webhook signing secrets, Slack and GitHub tokens) at rest. KANDO_SECRET_KEY
// wins when set; otherwise a random key is created once in
// DATA_DIR/integration.key with owner-only permissions.
func (s *Server) loadIntegrationKey() error {
	if s.integrationKey != nil {
		return nil
	}
	raw := strings.TrimSpace(os.Getenv("KANDO_SECRET_KEY"))
	if s.secretKey != "" {
		raw = strings.TrimSpace(s.secretKey)
	}
	var key []byte
	if raw != "" {
		sum := sha256.Sum256([]byte(raw))
		key = sum[:]
	} else {
		path := filepath.Join(s.dataDir, "integration.key")
		if data, err := os.ReadFile(path); err == nil {
			decoded, decErr := base64.RawURLEncoding.DecodeString(strings.TrimSpace(string(data)))
			if decErr != nil {
				return fmt.Errorf("read integration key: %w", decErr)
			}
			if len(decoded) != 32 {
				return errors.New("integration key has the wrong length")
			}
			key = decoded
		} else if os.IsNotExist(err) {
			key = make([]byte, 32)
			if _, err := rand.Read(key); err != nil {
				return err
			}
			if err := os.WriteFile(path, []byte(base64.RawURLEncoding.EncodeToString(key)), 0o600); err != nil {
				return fmt.Errorf("write integration key: %w", err)
			}
		} else {
			return fmt.Errorf("read integration key: %w", err)
		}
	}
	s.integrationKey = key
	return nil
}

func (s *Server) encryptSecret(plain string) (string, error) {
	if err := s.loadIntegrationKey(); err != nil {
		return "", err
	}
	block, err := aes.NewCipher(s.integrationKey)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plain), nil)
	return base64.RawURLEncoding.EncodeToString(sealed), nil
}

func (s *Server) decryptSecret(encoded string) (string, error) {
	if err := s.loadIntegrationKey(); err != nil {
		return "", err
	}
	raw, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(s.integrationKey)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(raw) < gcm.NonceSize() {
		return "", errors.New("encrypted secret is damaged")
	}
	nonce, data := raw[:gcm.NonceSize()], raw[gcm.NonceSize():]
	plain, err := gcm.Open(nil, nonce, data, nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}
