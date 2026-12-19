package server

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"kando/internal/store"
)

// Web Push (RFC 8030) with VAPID (RFC 8292) and aes128gcm content encoding
// (RFC 8188 + RFC 8291), implemented with the standard library only.
//
// Configuration comes from the environment:
//
//	KANDO_VAPID_PUBLIC_KEY   base64url uncompressed P-256 public key (65 bytes)
//	KANDO_VAPID_PRIVATE_KEY  base64url P-256 private scalar (32 bytes)
//	KANDO_VAPID_SUBJECT      mailto: or https: contact for VAPID (optional)
//
// Without both keys push is disabled and the API reports enabled:false, so a
// local single-user install is untouched.

var errPushDisabled = errors.New("web push is not configured")

type vapidConfig struct {
	PublicKey  string
	PrivateKey string
	Subject    string
	priv       *ecdsa.PrivateKey
}

func decodeBase64URL(raw string) ([]byte, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("empty value")
	}
	if out, err := base64.RawURLEncoding.DecodeString(raw); err == nil {
		return out, nil
	}
	return base64.URLEncoding.DecodeString(raw)
}

// loadVAPID reads and validates the VAPID keys from the environment.
func loadVAPID() (*vapidConfig, error) {
	pubRaw := strings.TrimSpace(os.Getenv("KANDO_VAPID_PUBLIC_KEY"))
	privRaw := strings.TrimSpace(os.Getenv("KANDO_VAPID_PRIVATE_KEY"))
	if pubRaw == "" || privRaw == "" {
		return nil, errPushDisabled
	}
	pubBytes, err := decodeBase64URL(pubRaw)
	if err != nil || len(pubBytes) != 65 || pubBytes[0] != 0x04 {
		return nil, fmt.Errorf("KANDO_VAPID_PUBLIC_KEY is not a 65-byte uncompressed P-256 key")
	}
	privBytes, err := decodeBase64URL(privRaw)
	if err != nil || len(privBytes) != 32 {
		return nil, fmt.Errorf("KANDO_VAPID_PRIVATE_KEY is not a 32-byte P-256 scalar")
	}
	curve := elliptic.P256()
	x, y := elliptic.Unmarshal(curve, pubBytes)
	if x == nil || y == nil {
		return nil, fmt.Errorf("KANDO_VAPID_PUBLIC_KEY is not a valid P-256 point")
	}
	priv := &ecdsa.PrivateKey{
		PublicKey: ecdsa.PublicKey{Curve: curve, X: x, Y: y},
		D:         new(big.Int).SetBytes(privBytes),
	}
	// Check the private key matches the public key.
	checkX, checkY := curve.ScalarBaseMult(privBytes)
	if checkX.Cmp(x) != 0 || checkY.Cmp(y) != 0 {
		return nil, fmt.Errorf("KANDO_VAPID_PRIVATE_KEY does not match KANDO_VAPID_PUBLIC_KEY")
	}
	subject := strings.TrimSpace(os.Getenv("KANDO_VAPID_SUBJECT"))
	if subject == "" {
		subject = "mailto:admin@localhost"
	}
	return &vapidConfig{
		PublicKey:  base64.RawURLEncoding.EncodeToString(pubBytes),
		PrivateKey: base64.RawURLEncoding.EncodeToString(privBytes),
		Subject:    subject,
		priv:       priv,
	}, nil
}

// generateVAPIDKeys creates a new P-256 key pair as base64url strings. It is
// used by tests and documented for operators who want to set the env vars.
func generateVAPIDKeys() (publicKey, privateKey string, err error) {
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return "", "", err
	}
	pub := elliptic.Marshal(elliptic.P256(), priv.X, priv.Y)
	privBytes := priv.D.FillBytes(make([]byte, 32))
	return base64.RawURLEncoding.EncodeToString(pub), base64.RawURLEncoding.EncodeToString(privBytes), nil
}

// vapidAuthorization builds the Authorization header value for one push
// endpoint: "vapid t=<ES256 JWT>, k=<public key>".
func vapidAuthorization(keys *vapidConfig, endpoint string, now time.Time) (string, error) {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return "", errors.New("invalid push endpoint")
	}
	aud := u.Scheme + "://" + u.Host
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"ES256","typ":"JWT"}`))
	claims := map[string]any{
		"aud": aud,
		"exp": now.Add(12 * time.Hour).Unix(),
		"sub": keys.Subject,
	}
	claimsRaw, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	payload := base64.RawURLEncoding.EncodeToString(claimsRaw)
	signingInput := header + "." + payload
	digest := sha256.Sum256([]byte(signingInput))
	r, s, err := ecdsa.Sign(rand.Reader, keys.priv, digest[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	jwt := signingInput + "." + base64.RawURLEncoding.EncodeToString(sig)
	return "vapid t=" + jwt + ", k=" + keys.PublicKey, nil
}

func hkdfExtract(salt, ikm []byte) []byte {
	mac := hmac.New(sha256.New, salt)
	mac.Write(ikm)
	return mac.Sum(nil)
}

func hkdfExpand(prk, info []byte, length int) []byte {
	out := []byte{}
	var block []byte
	for counter := byte(1); len(out) < length; counter++ {
		mac := hmac.New(sha256.New, prk)
		mac.Write(block)
		mac.Write(info)
		mac.Write([]byte{counter})
		block = mac.Sum(nil)
		out = append(out, block...)
	}
	return out[:length]
}

// encryptWebPush encrypts a payload for one subscription using aes128gcm
// (RFC 8291). uaPublic and auth come from the browser's PushSubscription.
func encryptWebPush(uaPublic, auth string, payload []byte) ([]byte, error) {
	uaPubBytes, err := decodeBase64URL(uaPublic)
	if err != nil || len(uaPubBytes) != 65 || uaPubBytes[0] != 0x04 {
		return nil, errors.New("invalid subscription public key")
	}
	authSecret, err := decodeBase64URL(auth)
	if err != nil || len(authSecret) != 16 {
		return nil, errors.New("invalid subscription auth secret")
	}
	uaKey, err := ecdh.P256().NewPublicKey(uaPubBytes)
	if err != nil {
		return nil, errors.New("invalid subscription public key")
	}
	eph, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	ephPriv, err := eph.ECDH()
	if err != nil {
		return nil, err
	}
	shared, err := ephPriv.ECDH(uaKey)
	if err != nil {
		return nil, err
	}
	asPub := elliptic.Marshal(elliptic.P256(), eph.X, eph.Y)

	prkKey := hkdfExtract(authSecret, shared)
	info := append([]byte("WebPush: info\x00"), uaPubBytes...)
	info = append(info, asPub...)
	ikm := hkdfExpand(prkKey, info, 32)

	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	prk := hkdfExtract(salt, ikm)
	cek := hkdfExpand(prk, []byte("Content-Encoding: aes128gcm\x00"), 16)
	nonce := hkdfExpand(prk, []byte("Content-Encoding: nonce\x00"), 12)

	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	record := append(append([]byte{}, payload...), 0x02)
	sealed := gcm.Seal(nil, nonce, record, nil)

	const rs = 4096
	body := make([]byte, 0, 16+4+1+len(asPub)+len(sealed))
	body = append(body, salt...)
	rsBytes := make([]byte, 4)
	binary.BigEndian.PutUint32(rsBytes, rs)
	body = append(body, rsBytes...)
	body = append(body, byte(len(asPub)))
	body = append(body, asPub...)
	body = append(body, sealed...)
	return body, nil
}

type pushSendResult struct {
	Status  int
	Expired bool
	Err     error
}

// sendWebPush encrypts payload for one subscription and posts it to the push
// service. A 404 or 410 means the browser unsubscribed or expired the
// endpoint; the caller removes the subscription.
func (s *Server) sendWebPush(ctx context.Context, sub store.PushSubscription, payload []byte) pushSendResult {
	keys, err := loadVAPID()
	if err != nil {
		return pushSendResult{Err: err}
	}
	if _, err := validateOutboundURL(sub.Endpoint, s.webhookAllowPrivate); err != nil {
		return pushSendResult{Err: err}
	}
	authHeader, err := vapidAuthorization(keys, sub.Endpoint, s.now())
	if err != nil {
		return pushSendResult{Err: err}
	}
	body, err := encryptWebPush(sub.P256dh, sub.Auth, payload)
	if err != nil {
		return pushSendResult{Err: err}
	}
	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, sub.Endpoint, bytes.NewReader(body))
	if err != nil {
		return pushSendResult{Err: err}
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("TTL", "86400")
	req.Header.Set("Urgency", "normal")
	req.Header.Set("Authorization", authHeader)
	req.Header.Set("User-Agent", "Kando-Push/1.0")
	resp, err := s.webhookClient().Do(req)
	if err != nil {
		return pushSendResult{Err: err}
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		return pushSendResult{Status: resp.StatusCode, Expired: true}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return pushSendResult{Status: resp.StatusCode, Err: fmt.Errorf("push service answered HTTP %d", resp.StatusCode)}
	}
	return pushSendResult{Status: resp.StatusCode}
}
