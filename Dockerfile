# Build the web app
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json web/.npmrc ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Build the backend
FROM --platform=$BUILDPLATFORM golang:1.27-bookworm AS backend
WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
COPY schemas ./schemas
ARG TARGETOS=linux
ARG TARGETARCH=amd64
ARG VERSION=0.21.0-ui.4
ARG KSERVE_VERSION=v0.21.0
RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -trimpath \
    -ldflags "-X github.com/hossamelshamyy/KServeUI/internal/version.Version=${VERSION} -X github.com/hossamelshamyy/KServeUI/internal/version.KServeVersion=${KSERVE_VERSION}" \
    -o /out/kserve-ui ./cmd/kserve-ui

# Runtime image
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=backend /out/kserve-ui /app/kserve-ui
COPY --from=web /src/web/dist /app/web/dist
ENV KSERVE_UI_PORT=8080 \
    KSERVE_UI_WEB_DIR=/app/web/dist
EXPOSE 8080
USER 65532:65532
ENTRYPOINT ["/app/kserve-ui"]
