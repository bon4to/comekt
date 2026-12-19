# Build from the repository root: docker build -f server/Dockerfile .
# Both build stages run on the runner's own architecture: the web remote is plain HTML and Go
# cross-compiles, so arm64 images need no emulation.
FROM --platform=$BUILDPLATFORM node:26-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# the version the remote shows; the build has no .git to read it from
ARG VITE_VERSION
# writes /src/server/web/index.html
RUN npm run build

FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
COPY --from=web /src/server/web/index.html web/
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /comekt .

FROM gcr.io/distroless/static:nonroot
COPY --from=build /comekt /comekt
EXPOSE 8080
ENTRYPOINT ["/comekt"]
