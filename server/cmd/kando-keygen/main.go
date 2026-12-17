// Command kando-keygen creates offline license keys for Kando team servers.
//
// Example:
//
//	go run ./cmd/kando-keygen -customer "Acme Ltd" -seats 25 -expires 2027-12-31
//
// Paste the printed key into Admin → Server → License key. The server checks
// the key offline; no network call is made.
package main

import (
	"flag"
	"fmt"
	"os"
	"strings"

	"kando/internal/licensing"
)

func main() {
	customer := flag.String("customer", "", "customer or company name shown in Admin")
	seats := flag.Int("seats", 25, "number of active user seats")
	expires := flag.String("expires", "", "last valid day in YYYY-MM-DD (leave empty for no expiry)")
	flag.Usage = func() {
		fmt.Fprintln(os.Stderr, `Usage: kando-keygen -customer "Name" -seats 25 [-expires 2027-12-31]

Prints a signed KANDO1 license key. The server verifies it offline.`)
		flag.PrintDefaults()
	}
	flag.Parse()
	if strings.TrimSpace(*customer) == "" {
		flag.Usage()
		os.Exit(2)
	}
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
