# Contributing

## Layout

| Path | What |
|---|---|
| `server/` | Go relay. Serves the web remote and proxies search. |
| `web/` | Web remote: React, Glisse and shadcn/ui, built by Vite into one `server/web/index.html` that the server embeds. |
| `ios/` | iPhone app (SwiftUI) that drives the Music app. |

## Run it

```sh
cd web && npm ci && npm run build            # the web remote, into server/web/ (Node 20.19+ or 22.12+)
cd server && COMEKT_TOKEN=dev go run .      # http://localhost:8080, token "dev"
```

While working on the web remote, keep the server running and use `cd web && npm run dev`: http://localhost:5173 reloads on save and proxies the API and WebSocket to the server. Open it once as `http://localhost:5173/#token=dev`.

Without a web build the server still compiles and runs; its page then says how to build the remote.

iPhone app: `brew install xcodegen`, then `cd ios && xcodegen generate && open Comekt.xcodeproj`, set your own team and bundle ID, run on a real iPhone. With a free Apple ID it stops opening after 7 days; run it again to renew it. The Xcode project is generated from `ios/project.yml`, so change settings there.

## Checks

CI runs these on every pull request. Run the ones for the part you touched before pushing.

```sh
# server
cd server && gofmt -l . && golangci-lint run ./... && go test -race ./...

# web remote
cd web && npm ci && npm run lint && npm run typecheck && npm test && npm run build

# iPhone app (builds the unsigned ios/build/Comekt.ipa; behaviour needs a real device)
ios/ipa.sh

# workflows
actionlint
```

## Branches

- `develop` is the default branch. All work lands here first.
- `main` holds released code only. It changes only by merging `develop` into it.
- Work on a short-lived branch off `develop`, named `type/short-description`, e.g. `fix/search-ranking`.

Both branches are protected: changes arrive by pull request, and the `required` and `PR title` checks must pass. The rules are kept in `.github/rulesets/`.

## Commits and pull requests

Pull requests into `develop` are squash-merged, so **the PR title becomes the commit message**. It must be a [Conventional Commit](https://www.conventionalcommits.org):

```
type(optional-scope): lowercase summary, no trailing period
```

Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Add `!` after the type for a breaking change (`feat!: ...`).

Keep a pull request to one change, link the issue it closes, and say how you tested it. Add or update a test when you change server logic.

## Releases

Every merge of `develop` into `main` is a release. Nobody tags by hand.

1. Open a pull request from `develop` into `main` titled `chore: release`.
2. Merge it with a merge commit, the only method `main` allows.
3. The Release workflow takes over: it computes the version from the commits since the last tag, tags `vX.Y.Z`, writes the release notes, attaches the server binaries and the unsigned iPhone app (`Comekt.ipa`), and pushes the image to `ghcr.io/bon4to/comekt`.

Versions follow [Semantic Versioning](https://semver.org): `fix` bumps the patch, `feat` the minor. While the version is 0.x a breaking change also bumps the minor. Release notes are built from commit messages (`cliff.toml`), so a clear PR title is the changelog entry.

## Scope

Comekt is small on purpose: the server depends on the Go standard library plus one WebSocket package, and the web remote on React, Glisse and a few shadcn/ui pieces, built by Vite. A new dependency needs a reason in the pull request.

It works without the paid Apple Developer Program, so features that need the Apple Music API are out of scope for now.
