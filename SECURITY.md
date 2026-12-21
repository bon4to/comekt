# Security

## Reporting a vulnerability

Report it privately through [GitHub's vulnerability reporting](https://github.com/bon4to/comekt/security/advisories/new). Please do not open a public issue.

You should get a reply within a week. Fixes land in the latest release; older releases are not patched.

## What to know when running Comekt

- The shared token (`COMEKT_TOKEN`) is the only protection. Anyone who has it can control playback and read what is playing.
- The server speaks plain HTTP. On a network you do not fully trust, or over the internet, put it behind HTTPS or a private network such as Tailscale instead of opening a port.
