// Command kando-keygen creates offline license keys for Kando team servers.
//
// Example:
//
//	KANDO_LICENSE_SEED=... go run ./cmd/kando-keygen -customer "Acme Ltd" -seats 25 -expires 2027-12-31
//
// Paste the printed key into Admin → Server → License key. The server checks
// the key offline; no network call is made. The signing seed comes from
// KANDO_LICENSE_SEED. Without it the development seed is used, except when
// KANDO_PRODUCTION=1, which refuses to sign with the development seed.
package main

import (
	"flag"
	"fmt"
	"os"
	"strings"

	"kando/internal/licensing"
)

func envTrue(key string) bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	return v == "1" || v == "true" || v == "yes" || v == "on"
}

func main() {
	customer := flag.String("customer", "", "customer or company name shown in Admin")
	seats := flag.Int("seats", 25, "number of active user seats")
	expires := flag.String("expires", "", "last valid day in YYYY-MM-DD (leave empty for no expiry)")
	flag.Usage = func() {
		fmt.Fprintln(os.Stderr, `Usage: kando-keygen -customer "Name" -seats 25 [-expires 2027-12-31]

Prints a signed KANDO1 license key. The server verifies it offline.
The signing seed is read from KANDO_LICENSE_SEED.`)
		flag.PrintDefaults()
	}
	flag.Parse()
	if strings.TrimSpace(*customer) == "" {
		flag.Usage()
		os.Exit(2)
	}
	seed := strings.TrimSpace(os.Getenv("KANDO_LICENSE_SEED"))
	if seed == "" {
		if envTrue("KANDO_PRODUCTION") {
			fmt.Fprintln(os.Stderr, "KANDO_LICENSE_SEED is required when KANDO_PRODUCTION=1. Generate one with: kando seed")
			os.Exit(1)
		}
		fmt.Fprintln(os.Stderr, "Warning: KANDO_LICENSE_SEED is not set. Using the development seed; these keys are for testing only.")
	} else if err := licensing.ValidateSeed(seed); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	licensing.Configure(seed)
	key, err := licensing.Sign(licensing.Claims{
		V:        1,
		Customer: strings.TrimSpace(*customer),
		Seats:    *seats,
		Expires:  strings.TrimSpace(*expires),
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not create the license key:", err)
		os.Exit(1)
	}
	fmt.Println(key)
}
