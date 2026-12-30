# Security and remote access

## SSH forwarding

The default bind is localhost. Do not expose an unauthenticated service directly to the Internet.

```bash
ssh -L 8765:localhost:8765 user@monitor-host
```

Open local port 8765. SSH account permissions remain important: read-only monitor operations do not make the account itself read-only.

## Optional token

```yaml
auth_token: "replace-with-a-long-random-token"
```

When enabled, the UI, APIs and guide require authentication. Browser login sets an HttpOnly, SameSite=Strict cookie; API clients may use Bearer authorization. Never put tokens in URLs. Public access still needs TLS or an SSH tunnel.

## Plugins and metadata

Plugins are trusted Python code, not a sandbox. Common credential keys are redacted, but not every possible secret name can be recognized. Keep secrets out of training metadata. Exclude private config, caches, credentials and weights when sharing source.

## Privacy mode

The header toggle redacts overview, Run, comparison, curriculum, guide, tooltips, copied code and frontend exports. Paths retain the final two components, IPs the first two octets, and servers get stable anonymous names. Preferences persist in localStorage. Set the default for a new browser with:

```yaml
privacy_default: true
```

This is presentation privacy, not access control: raw data, API responses, browser developer tools and local caches remain unchanged. External guide links are disabled while private; copied examples need real addresses restored before use. Check custom experiment names for unrecognized personal information before sharing screenshots. Continue using token authentication and SSH forwarding for remote access.
