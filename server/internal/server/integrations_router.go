package server

import "net/http"

// integrationRouteRegistrar lets each integration register its own routes
// from its own file, so new integrations stay additive.
type integrationRouteRegistrar func(s *Server, mux *http.ServeMux)

var integrationRouteRegistrars []integrationRouteRegistrar

func registerIntegrationRoutes(fn integrationRouteRegistrar) {
	integrationRouteRegistrars = append(integrationRouteRegistrars, fn)
}

// integrationRoutes builds the per-server mux with every registered
// integration route. It is created once on first use.
func (s *Server) integrationRoutes() *http.ServeMux {
	s.integrationMuxOnce.Do(func() {
		// Remember the active server for hooks that run without a receiver,
		// such as the web-push mention mirror.
		mentionPushServer = s
		mux := http.NewServeMux()
		for _, fn := range integrationRouteRegistrars {
			fn(s, mux)
		}
		s.integrationMux = mux
	})
	return s.integrationMux
}
