# Phase 6.1 Risk Register

| Risk | Impact | Mitigation | Owner/status |
|---|---|---|---|
| Current price or sellable stock changes after comparison load | Stale display | Hydrate on open; cart and checkout continue to revalidate | Engineering / accepted |
| Incomplete product specifications | Misleading comparison | Show “Not specified”; only configured attributes may be scored | Catalog admin / open |
| Category tree does not represent compatibility | Unrelated comparison allowed or useful comparison blocked | Central compatibility service; same root category rule; review category tree | Product owner / open |
| Invalid/stale localStorage selections | Broken tray or URL | Validate on API, remove stale IDs with user feedback | Engineering / mitigated |
| Large/hostile comparison requests | DB/API load | Four-item cap, UUID validation, parameterized SQL and existing rate limits | Engineering / mitigated |
| Migration deployment order | Admin attribute calls fail until migration | Apply additive migration before deploying API; API should return controlled unavailable response | Operations / documented |
