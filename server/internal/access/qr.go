package access

import (
	"encoding/base64"
	"errors"
	"strings"

	qrcode "github.com/skip2/go-qrcode"
)

// QRSize is the pixel width and height of a generated QR code.
const QRSize = 240

// QRDataURL returns a PNG QR code as a data URL. It runs fully inside the
// server and never calls an external image service.
func QRDataURL(text string) (string, error) {
	if strings.TrimSpace(text) == "" {
		return "", errors.New("QR content is empty")
	}
	pngBytes, err := qrcode.Encode(text, qrcode.Medium, QRSize)
	if err != nil {
		return "", err
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBytes), nil
}
