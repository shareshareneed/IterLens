# Security and private reporting

Keep the dashboard on a trusted machine. It can read logs, cached history and configuration snapshots. Plugins execute code with the monitor process permissions. Review modules before enabling them. Use a separate account with limited read access when collecting from another host.

To report a suspected vulnerability, use the repository’s private vulnerability reporting channel if enabled or contact a maintainer privately. If no private channel is listed, request one in a public issue without including sensitive details. Share the affected version, impact, prerequisites and a minimal reproduction using synthetic data. Never send credentials, live training paths, unredacted logs or a copy of the database.

Maintainers should acknowledge privately, reproduce in an isolated workspace, prepare a regression test and coordinate a fix and disclosure with the reporter. Document affected and fixed versions in the release notes. Browser masking affects presentation. Review files and downloads separately before sharing.
