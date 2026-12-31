# Changelog

## 0.4.0 · Unreleased

- Show reconnecting until three consecutive SSH failures. Reuse SSH connections, back off offline probes and exclude cached readings from live GPU estimates and resource alerts.
- Isolate log and parser errors by source. An unreadable directory no longer hides unrelated deletions. Interrupted transfers during log rotation keep the previous curve until the new file arrives.
- Choose a transparent header, expanding tabs, right rail or title rail in Appearance. The original sidebar remains the default. Added comparison and daily report shortcuts.
- Detail and comparison charts retry failed reads when the underlying data version is unchanged. Earlier samples remain visible with an error until recovery. Superseded requests are cancelled.
- Added the standard-library `MetricWriter`, explicit plugin API version 1, and per-run main metric and direction settings. Existing saved choices take precedence.
- Added bilingual integration tutorials, isolated browser checks, Apache-2.0 license files, packaged third-party notices and release checksums.

Existing configurations continue to work. Startup adds two columns to the local SQLite server table automatically.
